// Server-side route: POST /backend/v1/documents/analyze
// Análise IA de documento (PDF/PNG/JPG) via Gemini para pré-preencher compromissos.
//
// LIÇÃO 2026-10-23: a versão anterior usava new Response(...) (padrão web) em todos
// os caminhos — a JSVM do PocketBase não serializa esse retorno e TODA resposta saía
// como HTTP 200 com corpo VAZIO (provado E2E). Aqui TODA resposta usa e.json.
//
// Padrões provados da casa (f360_nfe_pull.js):
// - $http.send síncrono com timeout (não fetch/await).
// - $secrets.get(KEY) com fallback $os.getenv(KEY).
// - Mensagens de erro em PT-BR, sem stack trace vazado.
//
// Contrato com o frontend (src/services/compromissos.ts analyzeDocument):
// - 200 → corpo JSON com os campos extraídos (documento_tipo, documento_numero,
//   documento_emissor, documento_data_emissao, data_vencimento, titulo_sugerido,
//   tipo_sugerido, descricao_sugerida).
// - 4xx/5xx → corpo JSON { message } (o frontend lê .message).

routerAdd(
  'POST',
  '/backend/v1/documents/analyze',
  (e) => {
    const MAX_B64 = 14000000 // ~10.5 MB binário (frontend já limita a 10 MB)

    function out(status, obj) {
      return e.json(status, obj)
    }

    // Re-decodifica texto que veio como bytes UTF-8 interpretados como Latin-1
    // (mojibake: "Licença" virou "LicenÃ§a"). Retorna null se não for o caso.
    function utf8FromLatin1(s) {
      const bytes = []
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i)
        if (c > 255) return null // já é texto decodificado de verdade
        bytes.push(c)
      }
      let outStr = ''
      let i = 0
      while (i < bytes.length) {
        const b = bytes[i]
        if (b < 0x80) {
          outStr += String.fromCharCode(b)
          i++
        } else if ((b & 0xe0) === 0xc0) {
          if (i + 1 >= bytes.length || (bytes[i + 1] & 0xc0) !== 0x80) return null
          outStr += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f))
          i += 2
        } else if ((b & 0xf0) === 0xe0) {
          if (
            i + 2 >= bytes.length ||
            (bytes[i + 1] & 0xc0) !== 0x80 ||
            (bytes[i + 2] & 0xc0) !== 0x80
          )
            return null
          outStr += String.fromCharCode(
            ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f),
          )
          i += 3
        } else if ((b & 0xf8) === 0xf0) {
          if (
            i + 3 >= bytes.length ||
            (bytes[i + 1] & 0xc0) !== 0x80 ||
            (bytes[i + 2] & 0xc0) !== 0x80 ||
            (bytes[i + 3] & 0xc0) !== 0x80
          )
            return null
          const cp =
            ((b & 0x07) << 18) |
            ((bytes[i + 1] & 0x3f) << 12) |
            ((bytes[i + 2] & 0x3f) << 6) |
            (bytes[i + 3] & 0x3f)
          const v = cp - 0x10000
          outStr += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff))
          i += 4
        } else {
          return null
        }
      }
      return outStr
    }

    try {
      // ---- 1. Parse do body ----
      let body = null
      try {
        body = e.requestInfo().body || null
      } catch (_) {
        body = null
      }

      if (!body || typeof body !== 'object') {
        return out(400, { message: 'Dados invalidos. Envie um arquivo valido.' })
      }

      const mimeType = typeof body.mimeType === 'string' ? body.mimeType : ''
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data : ''

      const allowed = { 'application/pdf': true, 'image/png': true, 'image/jpeg': true }
      if (!allowed[mimeType]) {
        return out(400, { message: 'Formato nao suportado. Use PDF, PNG ou JPG.' })
      }
      if (!base64Data) {
        return out(400, { message: 'Arquivo nao fornecido ou formato invalido.' })
      }
      if (base64Data.length > MAX_B64) {
        return out(413, { message: 'Arquivo muito grande. Maximo 10 MB.' })
      }

      // PDF cifrado: o marcador /Encrypt NÃO basta para rejeitar — PDFs com senha
      // de DONO (restrições de permissão, comuns em contratos) abrem sem senha e a
      // Gemini os lê normalmente (caso real: "Acordo para o Contrato 00185387.pdf",
      // 422 indevido em 02:16). Deixar a Gemini julgar: se ela não conseguir ler por
      // senha de USUÁRIO, responde INVALID_ARGUMENT e o erro 500 abaixo informa o
      // usuário com a mensagem adequada.
      // ---- 2. Chave da API: secret com fallback env (padrão da casa) ----
      let apiKey = ''
      try {
        apiKey = $secrets.get('GEMINI_API_KEY_AGENDADORSKIP') || ''
      } catch (_) {
        apiKey = ''
      }
      if (!apiKey) {
        try {
          apiKey = $os.getenv('GEMINI_API_KEY_AGENDADORSKIP') || ''
        } catch (_) {
          apiKey = ''
        }
      }
      if (!apiKey) {
        console.error('[documents_analyze] GEMINI_API_KEY_AGENDADORSKIP ausente')
        return out(500, {
          message: 'Erro de configuracao da API de IA. Contate o administrador.',
        })
      }

      // ---- 3. Chamada à Gemini ($http.send síncrono) ----
      const promptText =
        'Voce e um analista de documentos especializado em documentos empresariais brasileiros. Analise este documento e extraia as seguintes informacoes, retornando APENAS um objeto JSON valido, sem texto adicional antes ou depois: documento_tipo (o tipo do documento, exemplo: CLCB, Alvara de Funcionamento, Licenca Sanitaria, Certificado ISO), documento_numero (o numero do documento, ou null se nao encontrado), documento_emissor (o orgao emissor, exemplo: Corpo de Bombeiros, Prefeitura Municipal, ou null se nao encontrado), documento_data_emissao (data de emissao no formato YYYY-MM-DD, ou null se nao encontrada), data_vencimento (data de validade ou vencimento no formato YYYY-MM-DD, ou null se nao encontrada), titulo_sugerido (um titulo curto e descritivo para este compromisso em portugues), tipo_sugerido (exatamente um destes valores: Licenca, Certificado, Contrato, Seguro, Alvara, Outro), descricao_sugerida (uma breve descricao do documento em portugues, ou null se nao aplicavel).'

      const geminiBody = JSON.stringify({
        contents: [
          {
            parts: [
              { text: promptText },
              { inline_data: { mime_type: mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json' },
      })

      let res = null
      try {
        res = $http.send({
          url:
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=' +
            encodeURIComponent(apiKey),
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: geminiBody,
          timeout: 25,
        })
      } catch (errNet) {
        console.error('[documents_analyze] Falha de rede na Gemini: ' + String(errNet))
        return out(502, {
          message: 'Nao foi possivel conectar a API de IA. Tente novamente.',
        })
      }

      const status = res && res.statusCode ? Number(res.statusCode) : 0
      let rawBody = res && res.body ? String(res.body) : ''

      // Corpo pode vir como string de charcodes ("123,34,...") — decodifica se for o caso
      if (rawBody && /^[\d,\s]+$/.test(rawBody.substring(0, 40))) {
        try {
          const parts = rawBody.split(',')
          let dec = ''
          for (let i = 0; i < parts.length; i++) {
            if (parts[i] !== '') dec += String.fromCharCode(parseInt(parts[i], 10))
          }
          if (dec.charCodeAt(0) === 0xfeff) dec = dec.substring(1)
          rawBody = dec
        } catch (_) {}
      }

      // ---- 4. Erros da Gemini com mensagem útil ----
      if (status !== 200) {
        let gMsg = ''
        try {
          const gj = JSON.parse(rawBody)
          gMsg = gj && gj.error && gj.error.message ? String(gj.error.message) : ''
        } catch (_) {
          gMsg = ''
        }
        console.error(
          '[documents_analyze] Gemini HTTP ' + status + ': ' + rawBody.substring(0, 300),
        )

        if (status === 400 && /encrypt|password|senha/i.test(gMsg)) {
          return out(422, {
            message:
              'O PDF parece estar protegido por senha. Remova a protecao do arquivo e tente novamente, ou preencha os campos manualmente.',
          })
        }
        if (status === 400 || status === 401 || status === 403 || status === 404) {
          return out(500, {
            message: 'Erro de configuracao da API de IA. Contate o administrador.',
          })
        }
        if (status === 429) {
          return out(502, {
            message:
              'Servico de IA temporariamente sobrecarregado. Tente novamente em alguns minutos.',
          })
        }
        if (status === 503 || status === 504) {
          return out(502, {
            message:
              'Servico de IA temporariamente indisponivel. Tente novamente em alguns minutos.',
          })
        }
        return out(502, {
          message: 'Nao foi possivel analisar o documento. Tente novamente.',
        })
      }

      // ---- 5. Parse da resposta da Gemini ----
      let resJson = null
      try {
        resJson = JSON.parse(rawBody)
      } catch (_) {
        resJson = null
      }

      const cand =
        resJson && Array.isArray(resJson.candidates) && resJson.candidates.length > 0
          ? resJson.candidates[0]
          : null

      if (!cand) {
        const blockReason =
          resJson && resJson.promptFeedback && resJson.promptFeedback.blockReason
            ? String(resJson.promptFeedback.blockReason)
            : ''
        console.error('[documents_analyze] Sem candidates. blockReason=' + blockReason)
        return out(502, {
          message:
            'Nao foi possivel analisar o documento. Tente novamente ou preencha manualmente.',
        })
      }

      let rawText = ''
      try {
        const partsArr = cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : []
        for (let p = 0; p < partsArr.length; p++) {
          if (partsArr[p] && typeof partsArr[p].text === 'string') {
            rawText += partsArr[p].text
          }
        }
      } catch (_) {
        rawText = ''
      }

      if (!rawText) {
        return out(502, {
          message: 'Resposta invalida da API de IA. Tente novamente ou preencha manualmente.',
        })
      }

      // Modelos às vezes cercam o JSON de fences — remove antes do parse
      let jsonText = String(rawText).trim()
      if (jsonText.indexOf('```') === 0) {
        jsonText = jsonText
          .replace(/^```(?:json)?\s*/, '')
          .replace(/\s*```\s*$/, '')
          .trim()
      }

      let parsed = null
      try {
        parsed = JSON.parse(jsonText)
      } catch (_) {
        parsed = null
      }

      if (!parsed || typeof parsed !== 'object') {
        return out(502, {
          message: 'Resposta invalida da API de IA. Tente novamente ou preencha manualmente.',
        })
      }

      // Normaliza mojibake UTF-8→Latin-1 nos campos de texto (a resposta da Gemini
      // às vezes chega como bytes UTF-8 remontados como Latin-1: "LicenÃ§a").
      const TEXT_FIELDS = [
        'documento_tipo',
        'documento_numero',
        'documento_emissor',
        'titulo_sugerido',
        'tipo_sugerido',
        'descricao_sugerida',
      ]
      for (let t = 0; t < TEXT_FIELDS.length; t++) {
        const key = TEXT_FIELDS[t]
        const val = parsed[key]
        if (typeof val === 'string' && val) {
          const fixed = utf8FromLatin1(val)
          if (fixed) {
            parsed[key] = fixed
          }
        }
      }

      console.log('[documents_analyze] OK — tipo=' + String(parsed.documento_tipo || ''))
      return out(200, parsed)
    } catch (errGeral) {
      console.error('[documents_analyze] Erro inesperado: ' + String(errGeral))
      return out(500, { message: 'Erro interno ao analisar documento. Tente novamente.' })
    }
  },
  $apis.requireAuth(),
)
