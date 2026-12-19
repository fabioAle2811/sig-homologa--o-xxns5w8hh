// Hook: Processamento de jobs de importação de PDF de DANFE e contas de consumo
// Suporta execução agendada (cron) e acionamento via endpoint interno/trigger.
// PocketBase JSVM: Não utilize funções top-level referenciadas dentro de callbacks (VM pool scoping).
// Todas as lógicas devem ficar inline dentro de cada callback.

// 1. Cron regular (roda a cada minuto para drenar jobs pendentes e limpar antigos)
cronAdd('pdf_import_worker', '* * * * *', async () => {
  try {
    let jobRecord = null

    try {
      $app.runInTransaction((txApp) => {
        const pendingJobs = txApp.findRecordsByFilter(
          'pdf_import_jobs',
          "status = 'pending'",
          'created',
          1,
          0,
        )
        if (!pendingJobs || pendingJobs.length === 0) {
          return
        }
        const candidate = pendingJobs[0]
        candidate.set('status', 'processing')
        txApp.save(candidate)
        jobRecord = candidate
      })
    } catch (errLock) {
      console.error('[nfe-pdf-import] Erro ao obter lock do job pendente no cron:', errLock)
      return
    }

    // Limpeza de jobs antigos (> 1 hora)
    try {
      const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000)
        .toISOString()
        .replace('T', ' ')
        .slice(0, 19)
      const oldJobs = $app.findRecordsByFilter(
        'pdf_import_jobs',
        "created < '" + oneHourAgoIso + "'",
        'created',
        50,
        0,
      )
      for (let i = 0; i < oldJobs.length; i++) {
        try {
          $app.delete(oldJobs[i])
        } catch (_) {}
      }
    } catch (errCleanup) {
      console.warn('[nfe-pdf-import] Aviso na limpeza de jobs antigos:', errCleanup)
    }

    if (!jobRecord) {
      return
    }

    const jobId = jobRecord.id
    console.log('[nfe-pdf-import] [cron] Iniciando processamento do job:', jobId)

    const rawBase64 = String(jobRecord.getString('pdf_base64') || '').trim()
    if (!rawBase64) {
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', 'O arquivo PDF selecionado esta vazio.')
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    // Camada 2: Cache lookup determinístico por hash SHA-256
    function computeDeterministicSha256(input) {
      const str = String(input || '').trim()
      if (typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
        return $security.sha256(str)
      }
      // Implementação pura de SHA-256 (FIPS 180-4) para fallback determinístico
      function rotr(n, x) {
        return (x >>> n) | (x << (32 - n))
      }
      function sigma0(x) {
        return rotr(7, x) ^ rotr(18, x) ^ (x >>> 3)
      }
      function sigma1(x) {
        return rotr(17, x) ^ rotr(19, x) ^ (x >>> 10)
      }
      function ch(x, y, z) {
        return (x & y) ^ (~x & z)
      }
      function maj(x, y, z) {
        return (x & y) ^ (x & z) ^ (y & z)
      }
      function Sigma0(x) {
        return rotr(2, x) ^ rotr(13, x) ^ rotr(22, x)
      }
      function Sigma1(x) {
        return rotr(6, x) ^ rotr(11, x) ^ rotr(25, x)
      }

      const K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
      ]

      // UTF-8 encode
      const bytes = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 128) {
          bytes.push(c)
        } else if (c < 2048) {
          bytes.push(192 | (c >> 6), 128 | (c & 63))
        } else if (c < 55296 || c >= 57344) {
          bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63))
        } else {
          i++
          c = 65536 + (((c & 1023) << 10) | (str.charCodeAt(i) & 1023))
          bytes.push(240 | (c >> 18), 128 | ((c >> 12) & 63), 128 | ((c >> 6) & 63), 128 | (c & 63))
        }
      }

      const bitLength = bytes.length * 8
      bytes.push(0x80)
      while ((bytes.length + 8) % 64 !== 0) {
        bytes.push(0)
      }
      // bitLength como 64-bit big endian
      for (let i = 7; i >= 0; i--) {
        bytes.push(Math.floor(bitLength / Math.pow(2, i * 8)) & 0xff)
      }

      let H0 = 0x6a09e667
      let H1 = 0xbb67ae85
      let H2 = 0x3c6ef372
      let H3 = 0xa54ff53a
      let H4 = 0x510e527f
      let H5 = 0x9b05688c
      let H6 = 0x1f83d9ab
      let H7 = 0x5be0cd19

      const W = new Array(64)
      for (let chunk = 0; chunk < bytes.length; chunk += 64) {
        for (let t = 0; t < 16; t++) {
          const idx = chunk + t * 4
          W[t] =
            ((bytes[idx] << 24) |
              (bytes[idx + 1] << 16) |
              (bytes[idx + 2] << 8) |
              bytes[idx + 3]) >>>
            0
        }
        for (let t = 16; t < 64; t++) {
          W[t] = (sigma1(W[t - 2]) + W[t - 7] + sigma0(W[t - 15]) + W[t - 16]) >>> 0
        }

        let a = H0
        let b = H1
        let c = H2
        let d = H3
        let e = H4
        let f = H5
        let g = H6
        let h = H7

        for (let t = 0; t < 64; t++) {
          const T1 = (h + Sigma1(e) + ch(e, f, g) + K[t] + W[t]) >>> 0
          const T2 = (Sigma0(a) + maj(a, b, c)) >>> 0
          h = g
          g = f
          f = e
          e = (d + T1) >>> 0
          d = c
          c = b
          b = a
          a = (T1 + T2) >>> 0
        }

        H0 = (H0 + a) >>> 0
        H1 = (H1 + b) >>> 0
        H2 = (H2 + c) >>> 0
        H3 = (H3 + d) >>> 0
        H4 = (H4 + e) >>> 0
        H5 = (H5 + f) >>> 0
        H6 = (H6 + g) >>> 0
        H7 = (H7 + h) >>> 0
      }

      function toHex(n) {
        let s = (n >>> 0).toString(16)
        while (s.length < 8) s = '0' + s
        return s
      }

      return (
        toHex(H0) +
        toHex(H1) +
        toHex(H2) +
        toHex(H3) +
        toHex(H4) +
        toHex(H5) +
        toHex(H6) +
        toHex(H7)
      )
    }

    const docHash = computeDeterministicSha256(rawBase64)

    let previousValidEnvelope = null
    try {
      const cachedRecord = $app.findFirstRecordByFilter(
        'modelos_importacao',
        "hash_documento = '" + docHash.replace(/'/g, "\\'") + "' && validado = true",
      )
      if (cachedRecord) {
        const rawEnvelope = cachedRecord.get('envelope_json')
        let parsedEnvelope = null

        if (Array.isArray(rawEnvelope)) {
          try {
            let str = ''
            for (let i = 0; i < rawEnvelope.length; i++) {
              str += String.fromCharCode(rawEnvelope[i])
            }
            parsedEnvelope = JSON.parse(str)
          } catch (_) {
            parsedEnvelope = null
          }
        } else if (typeof rawEnvelope === 'string') {
          try {
            parsedEnvelope = JSON.parse(rawEnvelope)
          } catch (_) {
            parsedEnvelope = null
          }
        } else if (rawEnvelope && typeof rawEnvelope === 'object') {
          try {
            parsedEnvelope = JSON.parse(JSON.stringify(rawEnvelope))
          } catch (_) {
            parsedEnvelope = null
          }
        }

        const cachedTipo = String(
          (parsedEnvelope &&
            (parsedEnvelope.tipoDocumento || cachedRecord.getString('tipo_documento'))) ||
            '',
        )
          .trim()
          .toLowerCase()
        const cachedDestCnpj =
          parsedEnvelope && parsedEnvelope.destinatario_cnpj
            ? String(parsedEnvelope.destinatario_cnpj).replace(/\D/g, '')
            : ''
        const cachedCodigoBarras =
          parsedEnvelope && parsedEnvelope.codigo_barras
            ? String(parsedEnvelope.codigo_barras).replace(/\D/g, '')
            : ''

        // Guardar envelope do cache se tiver conteúdo substancial (para merge seguro caso reanálise degrade)
        const hasSubstantialData =
          parsedEnvelope &&
          typeof parsedEnvelope === 'object' &&
          (Boolean(parsedEnvelope.emitente_nome) ||
            Boolean(parsedEnvelope.destinatario_nome) ||
            Boolean(parsedEnvelope.destinatario_cnpj) ||
            Boolean(parsedEnvelope.vencimento) ||
            Boolean(parsedEnvelope.numero_nf) ||
            (typeof parsedEnvelope.valor_total_nf === 'number' &&
              parsedEnvelope.valor_total_nf > 0) ||
            (Array.isArray(parsedEnvelope.itens) &&
              parsedEnvelope.itens.length > 0 &&
              (Number(parsedEnvelope.itens[0].valor_total) > 0 ||
                (parsedEnvelope.itens[0].descricao &&
                  parsedEnvelope.itens[0].descricao !== 'OUTRO' &&
                  parsedEnvelope.itens[0].descricao !== 'CONSUMO'))))
        if (hasSubstantialData) {
          previousValidEnvelope = parsedEnvelope
        }

        // Para faturas de consumo (energia, água, gás, telefone, internet), se o destinatario_cnpj estiver vazio no cache,
        // invalidamos o cache para permitir reextração com os novos prompts focados no consumidor
        const isConsumoSemDestinatario = cachedTipo === 'consumo' && !cachedDestCnpj

        // Faturas de consumo ou boletos em cache sem codigo_barras sao SEMPRE reanalisados incondicionalmente
        const isConsumoOuBoletoSemCodigoBarras =
          (cachedTipo === 'consumo' || cachedTipo === 'boleto') && !cachedCodigoBarras

        const hasStructuredFields =
          parsedEnvelope &&
          typeof parsedEnvelope === 'object' &&
          !isConsumoSemDestinatario &&
          !isConsumoOuBoletoSemCodigoBarras &&
          (Array.isArray(parsedEnvelope.itens) ||
            parsedEnvelope.valor_total_nf !== undefined ||
            parsedEnvelope.tipoDocumento !== undefined)

        if (hasStructuredFields) {
          const cachedResult = parsedEnvelope
          cachedResult.origemCache = 'cache'
          cachedResult.hash_documento = docHash

          jobRecord.set('status', 'done')
          jobRecord.set('result', cachedResult)
          jobRecord.set('erro', '')
          $app.save(jobRecord)
          console.log('[nfe-pdf-import] [cron] Documento atendido pelo cache de hash:', docHash)
          return
        } else {
          console.log(
            '[nfe-pdf-import] [cron] Cache de hash corrompido, incompleto, fatura de consumo sem destinatario_cnpj ou consumo/boleto sem codigo_barras, reanalisando para hash:',
            docHash,
            '(envelope anterior preservado para merge seguro:',
            Boolean(previousValidEnvelope),
            ')',
          )
        }
      }
    } catch (_) {
      // Nenhum registro em cache; prossegue para chamada ao modelo
    }

    const apiKey = $os.getenv('GEMINI_API_KEY_AGENDADORSKIP')
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
      console.error('[nfe-pdf-import] GEMINI_API_KEY_AGENDADORSKIP ausente ou invalida')
      try {
        jobRecord.set('status', 'error')
        jobRecord.set(
          'erro',
          'Importação de PDF indisponível: o serviço de leitura não está configurado. Avise o administrador.',
        )
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    const geminiUrl =
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=' +
      apiKey

    // Detectar MIME type pelo header da data URL ou assinatura base64
    let fileMimeType = 'application/pdf'
    let cleanBase64 = rawBase64
    if (cleanBase64.startsWith('data:image/png') || cleanBase64.startsWith('iVBORw0KGgo')) {
      fileMimeType = 'image/png'
    } else if (
      cleanBase64.startsWith('data:image/jpeg') ||
      cleanBase64.startsWith('data:image/jpg') ||
      cleanBase64.startsWith('/9j/')
    ) {
      fileMimeType = 'image/jpeg'
    } else if (
      cleanBase64.startsWith('data:application/pdf') ||
      cleanBase64.startsWith('JVBERi0')
    ) {
      fileMimeType = 'application/pdf'
    }
    const commaIdx = cleanBase64.indexOf(',')
    if (cleanBase64.startsWith('data:') && commaIdx !== -1) {
      cleanBase64 = cleanBase64.substring(commaIdx + 1).trim()
    }

    function extractDeterministicBarcode(rawText) {
      if (!rawText || typeof rawText !== 'string') return ''
      try {
        const textClean = rawText.replace(/[\r\n\t]/g, ' ')
        // 1. Linha digitável de arrecadação/concessionárias Febraban (48 dígitos iniciando por 8)
        // Formato comum com pontos/espaços: 84660000001-9 23520109011-8 00424095525-4 10091314643-4
        // ou 846600000019 235201090118 004240955254 100913146434 ou contínuo
        const febrabanBlocksMatch = textClean.match(
          /\b(8[0-9]{11}[\s\-.]*[0-9]{12}[\s\-.]*[0-9]{12}[\s\-.]*[0-9]{12})\b/,
        )
        if (febrabanBlocksMatch && febrabanBlocksMatch[1]) {
          const digits = febrabanBlocksMatch[1].replace(/\D/g, '')
          if (digits.length === 48 && digits.startsWith('8')) {
            return digits
          }
        }
        // Febraban contínuo de 48 dígitos
        const febrabanContinuousMatch = textClean.match(/\b(8[0-9]{47})\b/)
        if (febrabanContinuousMatch && febrabanContinuousMatch[1]) {
          return febrabanContinuousMatch[1]
        }

        // 2. Linha digitável de boleto bancário (47 dígitos)
        // Formato com pontos/espaços: 34191.09008 23215.010192 19933.100000 1 15860000027100
        const boletoMatch = textClean.match(
          /\b([0-9]{5}[\s.]?[0-9]{5}[\s.]?[0-9]{5}[\s.]?[0-9]{6}[\s.]?[0-9]{5}[\s.]?[0-9]{6}[\s.]?[0-9][\s.]?[0-9]{14})\b/,
        )
        if (boletoMatch && boletoMatch[1]) {
          const digits = boletoMatch[1].replace(/\D/g, '')
          if (digits.length === 47) {
            return digits
          }
        }
        // Boleto contínuo de 47 dígitos
        const boletoContinuousMatch = textClean.match(/\b([0-9]{47})\b/)
        if (boletoContinuousMatch && boletoContinuousMatch[1]) {
          return boletoContinuousMatch[1]
        }

        // 3. Fallback: buscar qualquer sequência de 44 a 48 dígitos contínuos
        const genericContinuousMatch = textClean.match(/\b([0-9]{44,48})\b/)
        if (genericContinuousMatch && genericContinuousMatch[1]) {
          return genericContinuousMatch[1]
        }
      } catch (errDet) {
        console.warn(
          '[nfe-pdf-import] Falha na extracao deterministica de codigo de barras:',
          errDet,
        )
      }
      return ''
    }

    // Extração de texto para PDFs digitais via $documents.toMarkdown com fallback
    let textoExtraido = ''
    if (fileMimeType === 'application/pdf') {
      if (
        typeof $documents !== 'undefined' &&
        typeof $documents.toMarkdown === 'function' &&
        typeof $filesystem !== 'undefined' &&
        typeof $filesystem.fileFromBytes === 'function'
      ) {
        try {
          const pdfBuf = Buffer.from(cleanBase64, 'base64')
          const file = $filesystem.fileFromBytes(pdfBuf, 'documento.pdf')
          const docResult = $documents.toMarkdown({ file: file })
          if (docResult && typeof docResult.markdown === 'string') {
            textoExtraido = docResult.markdown
          }
        } catch (errDoc) {
          console.warn(
            '[nfe-pdf-import] [cron] Falha na extracao via $documents.toMarkdown:',
            errDoc,
          )
        }
      }

      if (!textoExtraido) {
        try {
          const pdfParser = require('pdf-parse')
          const pdfBuf = Buffer.from(cleanBase64, 'base64')
          const parsedPdf = await pdfParser(pdfBuf)
          if (parsedPdf && typeof parsedPdf.text === 'string') {
            textoExtraido = parsedPdf.text
          }
        } catch (errExtr) {
          console.warn('[nfe-pdf-import] [cron] Falha na extracao de texto do PDF:', errExtr)
          textoExtraido = ''
        }
      }
    }

    // PART 3: Template-match extraction step (runs after text extraction, before model call)
    if (textoExtraido && textoExtraido.trim().length > 0) {
      try {
        const lettersOnly = textoExtraido.replace(/[^a-zA-ZÀ-ÿ]/g, '')
        const currentAssinatura = lettersOnly.slice(0, 200)

        if (currentAssinatura.length > 0) {
          // Buscar templates que batem com a assinatura do layout
          const filterAssinatura =
            "assinatura_layout = '" + currentAssinatura.replace(/'/g, "\\'") + "'"
          const matchingTemplates = $app.findRecordsByFilter(
            'templates_importacao',
            filterAssinatura,
            '-uso_count',
            10,
            0,
          )

          if (matchingTemplates && matchingTemplates.length > 0) {
            for (let tIdx = 0; tIdx < matchingTemplates.length; tIdx++) {
              const tmplRecord = matchingTemplates[tIdx]
              const tipoDocTmpl = String(tmplRecord.getString('tipo_documento') || '')
                .trim()
                .toLowerCase()
              const camposTmpl = tmplRecord.get('campos') || {}

              // Tentar extrair valores usando as âncoras e patterns armazenados
              function extractFieldByRule(ruleObj) {
                if (!ruleObj || typeof ruleObj !== 'object') return null
                const anchor = String(ruleObj.anchor || '').trim()
                const patternStr = String(ruleObj.pattern || '').trim()
                if (!anchor) return null

                const anchorIdx = textoExtraido.indexOf(anchor)
                if (anchorIdx === -1) return null

                // Analisar a fatia de texto logo após a âncora (até 150 caracteres)
                const afterAnchor = textoExtraido.substring(
                  anchorIdx + anchor.length,
                  anchorIdx + anchor.length + 150,
                )

                try {
                  const reg = new RegExp(patternStr || '([^\\n\\r]+)')
                  const m = afterAnchor.match(reg)
                  if (m && m[1]) {
                    return m[1].trim()
                  }
                } catch (_) {
                  // Fallback se o regex falhar
                  const simple = afterAnchor.split(/[\n\r]/)[0].trim()
                  return simple || null
                }
                return null
              }

              const extractedFields = {}
              const fieldKeys = Object.keys(camposTmpl)
              for (let k = 0; k < fieldKeys.length; k++) {
                const fKey = fieldKeys[k]
                const val = extractFieldByRule(camposTmpl[fKey])
                if (val !== null && val !== '') {
                  extractedFields[fKey] = val
                }
              }

              // Verificar campos obrigatórios conforme o tipoDocumento
              let allRequiredPresent = false
              const isGuiaType =
                tipoDocTmpl === 'das' ||
                tipoDocTmpl === 'darf' ||
                tipoDocTmpl === 'dare' ||
                tipoDocTmpl === 'inss' ||
                tipoDocTmpl === 'iss' ||
                tipoDocTmpl === 'fgts'
              const isBoleto = tipoDocTmpl === 'boleto'
              const isConsumo = tipoDocTmpl === 'consumo'

              if (isGuiaType) {
                // emitente_nome, valor_total_nf, data_emissao, vencimento
                allRequiredPresent = Boolean(
                  extractedFields.emitente_nome &&
                  extractedFields.valor_total_nf &&
                  extractedFields.data_emissao &&
                  extractedFields.vencimento,
                )
              } else if (isBoleto) {
                // emitente_nome, valor_total_nf, vencimento, codigo_barras
                allRequiredPresent = Boolean(
                  extractedFields.emitente_nome &&
                  extractedFields.valor_total_nf &&
                  extractedFields.vencimento &&
                  extractedFields.codigo_barras,
                )
              } else if (isConsumo) {
                // emitente_nome, valor_total_nf, vencimento
                allRequiredPresent = Boolean(
                  extractedFields.emitente_nome &&
                  extractedFields.valor_total_nf &&
                  extractedFields.vencimento,
                )
              } else {
                // Para outros tipos
                allRequiredPresent = Boolean(
                  extractedFields.emitente_nome &&
                  extractedFields.valor_total_nf &&
                  extractedFields.vencimento,
                )
              }

              if (allRequiredPresent) {
                // Parse do valor numérico
                let valTotalNum = 0
                if (extractedFields.valor_total_nf) {
                  let cleanedVal = String(extractedFields.valor_total_nf).trim()
                  // Normalizar "21.526,47" -> 21526.47
                  if (cleanedVal.includes(',') && cleanedVal.includes('.')) {
                    cleanedVal = cleanedVal.replace(/\./g, '').replace(',', '.')
                  } else if (cleanedVal.includes(',')) {
                    cleanedVal = cleanedVal.replace(',', '.')
                  }
                  valTotalNum = parseFloat(cleanedVal) || 0
                }

                // Normalizar data_emissao (YYYY-MM-DD ou YYYY-MM-01 se for guia)
                let dtEmissaoNorm = ''
                if (extractedFields.data_emissao) {
                  const rawDt = String(extractedFields.data_emissao).trim()
                  if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDt)) {
                    const p = rawDt.split('/')
                    dtEmissaoNorm = p[2] + '-' + p[1] + '-' + (isGuiaType ? '01' : p[0])
                  } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawDt)) {
                    dtEmissaoNorm = isGuiaType ? rawDt.slice(0, 7) + '-01' : rawDt
                  } else {
                    dtEmissaoNorm = rawDt.slice(0, 10)
                  }
                }

                // Normalizar vencimento (YYYY-MM-DD)
                let dtVencNorm = ''
                if (extractedFields.vencimento) {
                  const rawVenc = String(extractedFields.vencimento).trim()
                  if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawVenc)) {
                    const p = rawVenc.split('/')
                    dtVencNorm = p[2] + '-' + p[1] + '-' + p[0]
                  } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawVenc)) {
                    dtVencNorm = rawVenc
                  } else {
                    dtVencNorm = rawVenc.slice(0, 10)
                  }
                }

                const numeroNfNorm = String(extractedFields.numero_nf || '').trim()
                const emitenteNomeNorm = String(extractedFields.emitente_nome || '').trim()
                const codigoBarrasNorm = String(extractedFields.codigo_barras || '')
                  .replace(/\D/g, '')
                  .slice(0, 60)

                // Emitente CNPJ a partir do chave_emitente do template se for numérico
                const tmplChave = String(tmplRecord.getString('chave_emitente') || '').trim()
                const emitCnpj = /^\d{11,14}$/.test(tmplChave) ? tmplChave : ''

                // Buscar fornecedor se houver CNPJ
                let resolvedFornecedorId = null
                if (emitCnpj) {
                  try {
                    const todosFornecedores = $app.findRecordsByFilter(
                      'fornecedores',
                      '',
                      'nome',
                      0,
                      0,
                    )
                    const matches = []
                    for (let f = 0; f < todosFornecedores.length; f++) {
                      const fRec = todosFornecedores[f]
                      const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
                      if (fCnpj === emitCnpj) {
                        matches.push(fRec)
                      }
                    }
                    if (matches.length === 1) {
                      resolvedFornecedorId = matches[0].id
                    }
                  } catch (_) {}
                }

                // Descrição descritiva do item único
                let descItem = tipoDocTmpl.toUpperCase()
                if (tipoDocTmpl === 'das') {
                  descItem = 'DAS - SIMPLES NACIONAL'
                } else if (tipoDocTmpl === 'dare') {
                  descItem = 'DARE - SP'
                } else if (tipoDocTmpl === 'darf') {
                  descItem = 'DARF'
                } else if (tipoDocTmpl === 'inss') {
                  descItem = 'INSS'
                } else if (tipoDocTmpl === 'iss') {
                  descItem = 'ISS'
                } else if (tipoDocTmpl === 'boleto') {
                  descItem = 'Boleto'
                } else if (tipoDocTmpl === 'consumo') {
                  descItem = 'Conta de Consumo'
                }

                const itemUnico = {
                  numero_item: 1,
                  codigo_produto: numeroNfNorm,
                  descricao: descItem,
                  ncm: '',
                  quantidade: 1,
                  unidade: 'UN',
                  valor_unitario: valTotalNum,
                  valor_total: valTotalNum,
                }

                const templateEnvelope = {
                  tipoDocumento: tipoDocTmpl,
                  chave_acesso: '',
                  numero_nf: numeroNfNorm,
                  serie: '',
                  data_emissao: dtEmissaoNorm,
                  natureza_operacao: descItem,
                  emitente_cnpj: emitCnpj,
                  emitente_nome: emitenteNomeNorm,
                  fornecedor_id: resolvedFornecedorId,
                  destinatario_cnpj: '',
                  destinatario_nome: '',
                  itens: [itemUnico],
                  valor_total_nf: valTotalNum,
                  vencimento: dtVencNorm || null,
                  parcelas: [],
                  pagamento_codigo: null,
                  pagamento_nome_sugerido: null,
                  pagamento_valor: null,
                  codigo_barras: codigoBarrasNorm,
                  informacoes_complementares: null,
                  origemCache: 'template',
                  hash_documento: docHash,
                  texto_extraido: textoExtraido,
                }

                // Incrementar uso_count do template
                try {
                  const curUso = tmplRecord.getInt('uso_count') || 0
                  tmplRecord.set('uso_count', curUso + 1)
                  $app.save(tmplRecord)
                } catch (_) {}

                jobRecord.set('status', 'done')
                jobRecord.set('result', templateEnvelope)
                jobRecord.set('erro', '')
                $app.save(jobRecord)
                console.log(
                  '[nfe-pdf-import] [cron] Documento extraido deterministicamente via template de layout:',
                  tmplRecord.id,
                  'tipo:',
                  tipoDocTmpl,
                )
                return
              }
            }
          }
        }
      } catch (errTmplMatch) {
        console.warn(
          '[nfe-pdf-import] [cron] Aviso no template match extraction, caindo para Gemini:',
          errTmplMatch,
        )
      }
    }

    const promptText =
      'Voce e um especialista em leitura, classificacao e extracao de documentos fiscais, faturas, contas de consumo, guias de recolhimento de tributos, encargos, boletos, cupons e recibos do Brasil.\n' +
      'Inspecione o documento (PDF ou imagem) anexado e identifique se trata-se de um documento de despesa brasileiro valido ou nao reconhecido.\n\n' +
      '1. CASO 1: DANFE ou NF-e (Nota Fiscal Eletronica de mercadorias ou servicos com chave de acesso ou estrutura de NF-e/NFS-e).\n' +
      'Retorne tipoDocumento "nfe" com todos os campos da NF-e e a lista completa de itens faturados:\n' +
      '{\n' +
      '  "tipoDocumento": "nfe",\n' +
      '  "chave_acesso": "Chave de 44 digitos numericos da NF-e (apenas numeros)",\n' +
      '  "numero_nf": "Numero da NF (ex: 12345)",\n' +
      '  "serie": "Serie da NF (ex: 1)",\n' +
      '  "data_emissao": "Data de emissao no formato YYYY-MM-DD",\n' +
      '  "natureza_operacao": "Natureza da operacao (ex: VENDA DE MERCADORIA)",\n' +
      '  "emitente_cnpj": "CNPJ do emitente/fornecedor (apenas numeros)",\n' +
      '  "emitente_nome": "Razao social ou nome fantasia do emitente",\n' +
      '  "destinatario_cnpj": "CNPJ do destinatario (apenas numeros)",\n' +
      '  "destinatario_nome": "Razao social do destinatario",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "Codigo do produto no emitente",\n' +
      '      "descricao": "Descricao do produto ou servico",\n' +
      '      "ncm": "NCM do produto (ou vazio)",\n' +
      '      "quantidade": 10.5,\n' +
      '      "unidade": "KG",\n' +
      '      "valor_unitario": 25.50,\n' +
      '      "valor_total": 267.75\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": 267.75,\n' +
      '  "vencimento": "Data de vencimento principal no formato YYYY-MM-DD ou null",\n' +
      '  "parcelas": [\n' +
      '    {\n' +
      '      "numero": "001",\n' +
      '      "vencimento": "YYYY-MM-DD",\n' +
      '      "valor": 267.75\n' +
      '    }\n' +
      '  ],\n' +
      '  "pagamento_codigo": "Codigo numerico da forma de pagamento da NF-e (01=Dinheiro, 03=Cartao de Credito, 04=Cartao de Debito, 15=Boleto, 16=Transferencia/TED/DOC, 18=Transferencia bancaria, 19=PIX, 90=Sem pagamento, 99=Outros) ou null",\n' +
      '  "pagamento_nome_sugerido": "Nome sugerido da forma (Dinheiro, Credito, Debito, Boleto, Transferencia ou PIX) ou null",\n' +
      '  "pagamento_valor": 267.75,\n' +
      '  "informacoes_complementares": "Texto completo do campo Informacoes Complementares / Dados Adicionais da NF-e ou null"\n' +
      '}\n\n' +
      '2. CASO 2: CONTA DE CONSUMO OU SERVICO CONTINUO (energia eletrica, agua, gas, telefone, celular, internet).\n' +
      'Faturas de concessionarias e prestadoras (ex: Eletropaulo, Enel, CPFL, Sabesp, Comgas, Claro, Vivo, Tim).\n' +
      'IMPORTANTE: Na fatura de consumo, a concessionaria/prestadora e a EMITENTE, e a empresa cliente/filial consumidora e o DESTINATARIO/CONSUMIDOR/UNIDADE CONSUMIDORA. Voce DEVE OBRIGATORIAMENTE procurar e extrair o CNPJ e a Razao Social / Nome do CONSUMIDOR/CLIENTE impresso na conta (dados da unidade consumidora / endereco de entrega / cliente pagador).\n' +
      'Retorne tipoDocumento "consumo", indicando tipoConsumo ("telefonia", "internet", "energia", "agua" ou "outro"):\n' +
      '{\n' +
      '  "tipoDocumento": "consumo",\n' +
      '  "fornecedor": "Nome da concessionaria/prestadora emissora (ex: Enel, Eletropaulo Metropolitana, Claro, Vivo, Sabesp, Comgas)",\n' +
      '  "cnpjEmitente": "CNPJ da concessionaria/prestadora emissora (apenas numeros, 14 digitos)",\n' +
      '  "destinatario_cnpj": "CNPJ do consumidor/cliente/unidade consumidora (apenas numeros, 14 digitos) ou CPF se pessoa fisica",\n' +
      '  "destinatario_nome": "Nome/Razao Social do consumidor/cliente constante na fatura",\n' +
      '  "numeroFatura": "Numero da fatura/conta",\n' +
      '  "competencia": "Mes de referencia no formato MM/AAAA",\n' +
      '  "vencimento": "Data de vencimento no formato AAAA-MM-DD",\n' +
      '  "valorTotal": 123.45,\n' +
      '  "descricaoServico": "Breve resumo do servico (ex: Fornecimento de Energia Eletrica, Telefonia Movel, Servico de Internet Fibra)",\n' +
      '  "linhaOuConta": "Numero da instalacao, conta contrato ou linha (apenas digitos)",\n' +
      '  "codigo_barras": "Linha digitavel ou codigo de barras da fatura de consumo (48 digitos de arrecadacao iniciando por 8, ou 47 digitos de boleto bancario, apenas numeros) ou string vazia",\n' +
      '  "tipoConsumo": "telefonia" | "internet" | "energia" | "agua" | "outro"\n' +
      '}\n\n' +
      '3. CASO 3: GUIA DE FGTS (GRF, GRFP ou FGTS Digital / GFD).\n' +
      'Retorne tipoDocumento "fgts":\n' +
      '{\n' +
      '  "tipoDocumento": "fgts",\n' +
      '  "empregador_nome": "Razao social ou nome do empregador/contribuinte",\n' +
      '  "empregador_cnpj": "CNPJ do empregador (apenas numeros)",\n' +
      '  "codigo_pagamento": "Codigo de pagamento da guia ou string vazia",\n' +
      '  "competencia": "Competencia no formato MM/AAAA",\n' +
      '  "vencimento": "Data de vencimento no formato YYYY-MM-DD ou null",\n' +
      '  "valor_total": 123.45\n' +
      '}\n\n' +
      '4. CASO 4: REGRA ESPECIFICA PARA DAS (Documento de Arrecadacao do Simples Nacional).\n' +
      'O DAS e uma agregacao de multiplos tributos (IRPJ, CSLL, COFINS, PIS, INSS, ICMS), cada um com sua linha na tabela "Composicao do Documento de Arrecadacao", mas o lancamento DEVE usar o valor total geral da guia (campo "Valor Total do Documento"), NUNCA uma linha individual de tributo.\n' +
      'O modelo NAO DEVE tratar as linhas de tributos como itens separados. O DAS produz sempre OBRIGATORIAMENTE EXATAMENTE UM unico item usando o Valor Total do Documento.\n' +
      'Quando o documento for um DAS (Documento de Arrecadacao do Simples Nacional), retorne tipoDocumento "das" com a seguinte estrutura JSON:\n' +
      '{\n' +
      '  "tipoDocumento": "das",\n' +
      '  "chave_acesso": "",\n' +
      '  "numero_nf": "Numero do Documento (ex: 07.20.26254.4685319-5)",\n' +
      '  "serie": "",\n' +
      '  "data_emissao": "Competencia convertida para o primeiro dia do mes no formato AAAA-MM-01 (ex: agosto/2026 -> 2026-08-01)",\n' +
      '  "natureza_operacao": "Recolhimento de Simples Nacional",\n' +
      '  "emitente_cnpj": "CNPJ do contribuinte apenas digitos numericos (ex: 23875111000147)",\n' +
      '  "emitente_nome": "Razao Social do contribuinte impressa na guia (ex: SANTO DISCO PIZZARIA LTDA)",\n' +
      '  "fornecedor_id": null,\n' +
      '  "destinatario_cnpj": "",\n' +
      '  "destinatario_nome": "",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "",\n' +
      '      "descricao": "DAS - SIMPLES NACIONAL",\n' +
      '      "ncm": "",\n' +
      '      "quantidade": 1,\n' +
      '      "unidade": "UN",\n' +
      '      "valor_unitario": 21526.47,\n' +
      '      "valor_total": 21526.47\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": 21526.47,\n' +
      '  "vencimento": "Data de Vencimento no formato AAAA-MM-DD (ex: 2026-09-21)",\n' +
      '  "parcelas": [],\n' +
      '  "pagamento_codigo": null,\n' +
      '  "pagamento_nome_sugerido": null,\n' +
      '  "pagamento_valor": null,\n' +
      '  "informacoes_complementares": "Competencia: MM/AAAA | Tributos: IRPJ, CSLL, COFINS, PIS, INSS, ICMS"\n' +
      '}\n' +
      'Regras obrigatorias para DAS:\n' +
      '- valor_total_nf: obrigatoriamente o valor do campo "Valor Total do Documento" (o total geral da guia, soma de todas as linhas), NUNCA o valor de uma linha individual de tributo (exemplo de layout: Valor Total do Documento = 21526.47).\n' +
      '- itens: gere OBRIGATORIAMENTE UM UNICO item com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total ambos iguais ao Valor Total do Documento, e descricao "DAS - SIMPLES NACIONAL". O modelo NAO DEVE tratar as linhas de tributos (IRPJ, CSLL, COFINS, etc.) como itens separados.\n' +
      '- data_emissao: a competencia da guia convertida para o primeiro dia do mes no formato AAAA-MM-01 (exemplo: agosto/2026 -> 2026-08-01).\n' +
      '- vencimento: a data do campo Data de Vencimento no formato AAAA-MM-DD (exemplo: 2026-09-21).\n' +
      '- numero_nf: o numero do documento do campo Numero do Documento (exemplo: 07.20.26254.4685319-5).\n' +
      '- emitente_cnpj: o CNPJ do contribuinte (apenas digitos, 14 digitos, exemplo: 23875111000147).\n' +
      '- emitente_nome: a Razao Social do contribuinte impressa na guia (exemplo: SANTO DISCO PIZZARIA LTDA).\n' +
      '- natureza_operacao: "Recolhimento de Simples Nacional".\n' +
      '- fornecedor_id: null por padrao (nunca crie automaticamente).\n' +
      '- informacoes_complementares: combine "Competencia: MM/AAAA" e quando disponivel o texto de tributos (exemplo: "Tributos: IRPJ, CSLL, COFINS, PIS, INSS, ICMS").\n' +
      '- parcelas: array vazio []; pagamento_codigo: null, pagamento_nome_sugerido: null, pagamento_valor: null; chave_acesso: "", serie: "", destinatario_cnpj: "", destinatario_nome: "".\n\n' +
      '5. CASO 5: REGRAS PARA GUIAS (dare, darf, inss, iss).\n' +
      'Reconheca os tipos especificos de guias de recolhimento tributario:\n' +
      '- Quando o documento contiver "DARE", "DARE-SP", "SECRETARIA DA FAZENDA" ou for guia de arrecadacao estadual de ICMS do Estado de Sao Paulo (DARE-SP / Documento de Arrecadacao de Receitas Estaduais), retorne tipoDocumento = "dare" com natureza_operacao = "Recolhimento DARE-SP" e descricao do item "DARE - SP".\n' +
      '- Quando for DARF federal (Receita Federal / Fazenda Nacional), retorne tipoDocumento = "darf".\n' +
      '- Quando for INSS/GPS Previdencia Social, retorne tipoDocumento = "inss".\n' +
      '- Quando for ISS municipal, retorne tipoDocumento = "iss".\n' +
      'Quando o documento for guia de pagamento tributario (DAS Simples Nacional, DARE-SP, DARF, INSS/GPS, ISS), retornar tipoDocumento = das/dare/darf/inss/iss com o mesmo envelope normalizado (tipoDocumento, chave_acesso, numero_nf, serie, data_emissao, natureza_operacao, emitente_cnpj, emitente_nome, fornecedor_id, destinatario_cnpj, destinatario_nome, itens, valor_total_nf, vencimento, parcelas, pagamento_codigo, pagamento_nome_sugerido, pagamento_valor, codigo_barras, informacoes_complementares). Para guias: emitente_cnpj = CNPJ do contribuinte (so digitos), emitente_nome = razao social do contribuinte, destinatario_cnpj e destinatario_nome = strings vazias, exatamente 1 item (numero_item 1, quantidade 1, unidade UN, valor_unitario e valor_total = total do documento), data_emissao = competencia no primeiro dia do mes AAAA-MM-01, vencimento AAAA-MM-DD ou null, parcelas [], campos de pagamento null, codigo_barras "" (a menos que haja linha digitavel legivel -- nesse caso extrai-la).\n' +
      'O modelo NAO DEVE converter tabelas ou demonstrativos de composicao do tributo/apuracao em itens separados.\n' +
      'Retorne OBRIGATORIAMENTE EXATAMENTE UM unico item na lista "itens" com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total iguais ao total do documento, e descricao descritiva (ex: "DARE - SP", "DARF - Competencia MM/AAAA", "INSS - Competencia MM/AAAA", "ISS"):\n' +
      '{\n' +
      '  "tipoDocumento": "dare" | "darf" | "inss" | "iss",\n' +
      '  "chave_acesso": "",\n' +
      '  "numero_nf": "Numero do documento quando presente, senao vazio",\n' +
      '  "serie": "",\n' +
      '  "data_emissao": "Competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao",\n' +
      '  "natureza_operacao": "Descricao da operacao (ex: Recolhimento DARF, Recolhimento INSS, Recolhimento ISS)",\n' +
      '  "emitente_cnpj": "CNPJ do contribuinte (apenas digitos numericos)",\n' +
      '  "emitente_nome": "Nome ou Razao Social do contribuinte conforme impresso na guia",\n' +
      '  "fornecedor_id": null,\n' +
      '  "destinatario_cnpj": "",\n' +
      '  "destinatario_nome": "",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "Codigo da receita/tributo se houver ou vazio",\n' +
      '      "descricao": "DARF - Competencia MM/AAAA ou INSS - Competencia MM/AAAA ou ISS",\n' +
      '      "ncm": "",\n' +
      '      "quantidade": 1,\n' +
      '      "unidade": "UN",\n' +
      '      "valor_unitario": [VALOR TOTAL DO DOCUMENTO],\n' +
      '      "valor_total": [VALOR TOTAL DO DOCUMENTO]\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": [VALOR TOTAL DO DOCUMENTO],\n' +
      '  "vencimento": "Data de vencimento AAAA-MM-DD ou null quando ausente",\n' +
      '  "parcelas": [],\n' +
      '  "pagamento_codigo": null,\n' +
      '  "pagamento_nome_sugerido": null,\n' +
      '  "pagamento_valor": null,\n' +
      '  "codigo_barras": "Linha digitavel ou codigo de barras (apenas digitos numericos) ou vazio",\n' +
      '  "informacoes_complementares": "Competencia: MM/AAAA ou detalhes adicionais da guia ou null"\n' +
      '}\n\n' +
      '6. CASO 6: BOLETO BANCARIO (ficha de compensacao).\n' +
      'Quando o documento for um boleto bancario de cobranca, retorne tipoDocumento "boleto":\n' +
      '{\n' +
      '  "tipoDocumento": "boleto",\n' +
      '  "chave_acesso": "",\n' +
      '  "numero_nf": "Numero do documento ou nosso numero se presente, senao vazio",\n' +
      '  "serie": "",\n' +
      '  "data_emissao": "Data do documento/processamento ou primeiro dia do mes da competencia AAAA-MM-01",\n' +
      '  "natureza_operacao": "Boleto Bancario",\n' +
      '  "emitente_cnpj": "CNPJ do beneficiario/emissor (apenas digitos numericos) ou vazio",\n' +
      '  "emitente_nome": "Nome do beneficiario/emissor conforme impresso no boleto",\n' +
      '  "fornecedor_id": null,\n' +
      '  "destinatario_cnpj": "CNPJ do pagador se houver (apenas digitos) ou vazio",\n' +
      '  "destinatario_nome": "Nome do pagador se houver ou vazio",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "Nosso numero ou vazio",\n' +
      '      "descricao": "Boleto",\n' +
      '      "ncm": "",\n' +
      '      "quantidade": 1,\n' +
      '      "unidade": "UN",\n' +
      '      "valor_unitario": [VALOR DO BOLETO],\n' +
      '      "valor_total": [VALOR DO BOLETO]\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": [VALOR DO BOLETO],\n' +
      '  "vencimento": "Data de vencimento AAAA-MM-DD ou null",\n' +
      '  "parcelas": [],\n' +
      '  "pagamento_codigo": null,\n' +
      '  "pagamento_nome_sugerido": null,\n' +
      '  "pagamento_valor": null,\n' +
      '  "codigo_barras": "Linha digitavel (apenas digitos numericos, sem pontos ou espacos)",\n' +
      '  "informacoes_complementares": "Instrucoes ou dados adicionais do boleto ou null"\n' +
      '}\n\n' +
      '7. CASO 7: CUPOM FISCAL / NFC-e / FOTO DE RECIBO (PDF ou imagem de foto).\n' +
      'Quando o documento for um cupom fiscal, NFC-e, SAT, recibo comercial de compra ou foto de cupom fiscal de despesa, retorne tipoDocumento "cupom".\n' +
      'Retorne exatamente UM item com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total iguais ao total do documento, e descricao descritiva (ex: "Cupom Fiscal"):\n' +
      '{\n' +
      '  "tipoDocumento": "cupom",\n' +
      '  "chave_acesso": "Chave de acesso de 44 digitos se for NFC-e/SAT ou string vazia",\n' +
      '  "numero_nf": "Numero do cupom/extrato ou COO/CCF se houver",\n' +
      '  "serie": "Serie do equipamento/cupom ou vazio",\n' +
      '  "data_emissao": "Data de emissao AAAA-MM-DD",\n' +
      '  "natureza_operacao": "Cupom Fiscal",\n' +
      '  "emitente_cnpj": "CNPJ do estabelecimento emitente (apenas digitos numericos)",\n' +
      '  "emitente_nome": "Razao social ou nome fantasia do estabelecimento",\n' +
      '  "fornecedor_id": null,\n' +
      '  "destinatario_cnpj": "",\n' +
      '  "destinatario_nome": "",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "",\n' +
      '      "descricao": "Cupom Fiscal",\n' +
      '      "ncm": "",\n' +
      '      "quantidade": 1,\n' +
      '      "unidade": "UN",\n' +
      '      "valor_unitario": [VALOR TOTAL DO CUPOM],\n' +
      '      "valor_total": [VALOR TOTAL DO CUPOM]\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": [VALOR TOTAL DO CUPOM],\n' +
      '  "vencimento": "Data de emissao/vencimento AAAA-MM-DD ou null",\n' +
      '  "parcelas": [],\n' +
      '  "pagamento_codigo": null,\n' +
      '  "pagamento_nome_sugerido": null,\n' +
      '  "pagamento_valor": null,\n' +
      '  "codigo_barras": "",\n' +
      '  "informacoes_complementares": "Dados adicionais do cupom fiscal ou null"\n' +
      '}\n\n' +
      '8. CASO 8: OUTRO DOCUMENTO DE DESPESA IDENTIFICAVEL.\n' +
      'Qualquer outro documento de despesa identificavel com favorecido e valor claros (taxas, recibos diversos, comprovantes de despesa).\n' +
      'Retorne tipoDocumento "outro" com exatamente UM item:\n' +
      '{\n' +
      '  "tipoDocumento": "outro",\n' +
      '  "chave_acesso": "",\n' +
      '  "numero_nf": "Numero do documento se houver",\n' +
      '  "serie": "",\n' +
      '  "data_emissao": "Competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao AAAA-MM-DD",\n' +
      '  "natureza_operacao": "Descricao da despesa",\n' +
      '  "emitente_cnpj": "CNPJ do emitente/favorecido (apenas digitos numericos) ou vazio",\n' +
      '  "emitente_nome": "Nome ou razao social do emitente/favorecido",\n' +
      '  "fornecedor_id": null,\n' +
      '  "destinatario_cnpj": "",\n' +
      '  "destinatario_nome": "",\n' +
      '  "itens": [\n' +
      '    {\n' +
      '      "numero_item": 1,\n' +
      '      "codigo_produto": "",\n' +
      '      "descricao": "Descricao da despesa",\n' +
      '      "ncm": "",\n' +
      '      "quantidade": 1,\n' +
      '      "unidade": "UN",\n' +
      '      "valor_unitario": [VALOR TOTAL],\n' +
      '      "valor_total": [VALOR TOTAL]\n' +
      '    }\n' +
      '  ],\n' +
      '  "valor_total_nf": [VALOR TOTAL],\n' +
      '  "vencimento": "Data de vencimento AAAA-MM-DD ou null",\n' +
      '  "parcelas": [],\n' +
      '  "pagamento_codigo": null,\n' +
      '  "pagamento_nome_sugerido": null,\n' +
      '  "pagamento_valor": null,\n' +
      '  "codigo_barras": "Linha digitavel ou codigo de barras se houver ou string vazia",\n' +
      '  "informacoes_complementares": "Dados adicionais do documento ou null"\n' +
      '}\n\n' +
      'Regras para o campo codigo_barras:\n' +
      '- Quando o documento contiver linha digitavel ou codigo de barras (como boletos bancarios), extraia obrigatoriamente a linha digitavel e retorne em codigo_barras contendo APENAS digitos numericos (0-9), removendo pontos, espacos e quaisquer outros separadores (exemplo: "34191.09008 23215.010192 19933.100000 1 15860000027100" torna-se "34191090082321501019219933100000115860000027100").\n' +
      '- Se o documento contiver duas ocorrencias da linha digitavel, retorne os digitos uma unica vez.\n' +
      '- Quando nao possuir linha digitavel legivel, retorne codigo_barras como string vazia "".\n' +
      '- Limite maximo de 60 caracteres numericos para codigo_barras.\n\n' +
      '9. CASO 9: NAO RECONHECIDO.\n' +
      'Se o arquivo nao for um documento de despesa brasileiro reconhecivel, retorne estritamente:\n' +
      '{\n' +
      '  "tipoDocumento": "nao_reconhecido"\n' +
      '}\n\n' +
      'Regras gerais obrigatorias:\n' +
      '- MESMO conjunto de chaves de envelope para todos os documentos reconhecidos.\n' +
      '- Para os tipos guia (darf, inss, iss), boleto e cupom: retorne exatamente UM item com numero_item 1, quantidade 1, unidade "UN", valor_unitario igual ao total do documento, valor_total igual ao total do documento, e descricao descritiva.\n' +
      '- data_emissao: use a competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao.\n' +
      '- vencimento: AAAA-MM-DD ou null quando ausente.\n' +
      '- fornecedor_id: null por padrao (apenas match exato e unico de CNPJ no backend; NUNCA auto-criar fornecedor para tipos nao-nfe).\n' +
      '- parcelas: array vazio [] e campos de pagamento null para tipos de linha unica.\n' +
      '- Retorne APENAS o objeto JSON estrito, sem markdown, sem blocos ```json, sem texto antes ou depois.\n' +
      '- Todos os valores numericos devem usar ponto decimal, sem simbolos de moeda.\n' +
      "- When the uploaded document matches the layout or origin of one of the validated examples below, extract following that example's structure and field rules; the example is authoritative for the recurring document layout but the values must be read from the current document."

    function buildPromptWithDynamicExamples(basePromptText) {
      try {
        const records = $app.findRecordsByFilter(
          'modelos_importacao',
          'validado = true',
          '-updated',
          5,
          0,
        )
        if (!records || records.length === 0) {
          return basePromptText
        }
        let section =
          '\n\nEXEMPLOS DE EXTRACOES CORRETAS VALIDADAS (para documentos recorrentes):\n'
        for (let i = 0; i < records.length; i++) {
          const r = records[i]
          const tipo = String(r.getString('tipo_documento') || '')
          const chave = String(r.getString('chave_emitente') || '')
          const env = r.get('envelope_json') || {}
          section +=
            '\n--- Exemplo ' +
            (i + 1) +
            ' (tipo: ' +
            tipo +
            (chave ? ', chave_emitente: ' + chave : '') +
            ') ---\n' +
            JSON.stringify(env) +
            '\n'
        }
        return basePromptText + section
      } catch (errEx) {
        console.warn('[nfe-pdf-import] Falha ao carregar exemplos validados para o prompt:', errEx)
        return basePromptText
      }
    }

    const finalPromptText = buildPromptWithDynamicExamples(promptText)
    const requestPayload = {
      contents: [
        {
          parts: [
            { text: finalPromptText },
            {
              inline_data: {
                mime_type: fileMimeType,
                data: cleanBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    }

    const geminiBody = JSON.stringify(requestPayload)

    let geminiRes
    try {
      geminiRes = $http.send({
        url: geminiUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: geminiBody,
        timeout: 30,
      })
    } catch (fetchErr) {
      console.error('[nfe-pdf-import] Falha de conexao com Gemini:', fetchErr)
      const fetchErrMsg = String((fetchErr && (fetchErr.message || fetchErr)) || '').toLowerCase()
      const isTimeoutOrConn =
        fetchErrMsg.includes('deadline exceeded') ||
        fetchErrMsg.includes('timeout') ||
        fetchErrMsg.includes('connection')
      // Falha de conexão é do serviço, nunca do arquivo (Fábio, 18/12/2026).
      void isTimeoutOrConn
      const msgErro =
        'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', msgErro)
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    if (geminiRes && (geminiRes.statusCode === 503 || geminiRes.statusCode === 504)) {
      try {
        geminiRes = $http.send({
          url: geminiUrl,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: geminiBody,
          timeout: 30,
        })
      } catch (retryErr) {
        console.error('[nfe-pdf-import] Falha no retry da API Gemini:', retryErr)
        const retryErrMsg = String((retryErr && (retryErr.message || retryErr)) || '').toLowerCase()
        const isTimeoutOrConn =
          retryErrMsg.includes('deadline exceeded') ||
          retryErrMsg.includes('timeout') ||
          retryErrMsg.includes('connection')
        // Falha de conexão é do serviço, nunca do arquivo (Fábio, 18/12/2026).
        void isTimeoutOrConn
        const msgErro =
          'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
        try {
          jobRecord.set('status', 'error')
          jobRecord.set('erro', msgErro)
          $app.save(jobRecord)
        } catch (_) {}
        return
      }
    }

    const geminiStatus = geminiRes ? geminiRes.statusCode || geminiRes.status || 0 : 0
    if (geminiStatus !== 200) {
      const errText =
        (geminiRes &&
          (geminiRes.raw || (typeof geminiRes.body === 'string' ? geminiRes.body : ''))) ||
        ''
      console.error('[nfe-pdf-import] Gemini retornou status', geminiStatus, 'body:', errText)
      const errTextLower = errText.toLowerCase()
      const isQuotaOrLimit =
        geminiStatus === 429 ||
        errTextLower.includes('quota') ||
        errTextLower.includes('exceeded your current quota') ||
        errTextLower.includes('resource_exhausted')
      const isServiceUnavailable =
        geminiStatus === 503 ||
        geminiStatus === 504 ||
        errTextLower.includes('deadline exceeded') ||
        errTextLower.includes('timeout')
      const msgErro =
        geminiStatus === 401 || geminiStatus === 403
          ? 'Importação de PDF indisponível: o serviço de leitura não está configurado. Avise o administrador.'
          : isQuotaOrLimit || isServiceUnavailable
            ? 'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
            : 'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', msgErro)
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    let resJson
    try {
      if (geminiRes && geminiRes.json && typeof geminiRes.json === 'object') {
        resJson = geminiRes.json
      } else {
        const bodyText =
          (geminiRes &&
            (geminiRes.raw || (typeof geminiRes.body === 'string' ? geminiRes.body : ''))) ||
          ''
        resJson = JSON.parse(bodyText)
      }
    } catch (parseResErr) {
      console.error('[nfe-pdf-import] Erro ao parsear JSON da resposta do Gemini:', parseResErr)
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    if (
      !resJson ||
      !Array.isArray(resJson.candidates) ||
      resJson.candidates.length === 0 ||
      !resJson.candidates[0] ||
      !resJson.candidates[0].content ||
      !Array.isArray(resJson.candidates[0].content.parts) ||
      resJson.candidates[0].content.parts.length === 0 ||
      !resJson.candidates[0].content.parts[0] ||
      typeof resJson.candidates[0].content.parts[0].text !== 'string'
    ) {
      console.error('[nfe-pdf-import] Resposta do Gemini sem texto valido')
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    let rawText = resJson.candidates[0].content.parts[0].text.trim()
    if (rawText.startsWith('```')) {
      rawText = rawText.replace(/^```[a-zA-Z]*\n?/, '')
      rawText = rawText.replace(/\n?```$/, '').trim()
    }

    let extracted
    try {
      extracted = JSON.parse(rawText)
    } catch (jsonErr) {
      const firstBrace = rawText.indexOf('{')
      const lastBrace = rawText.lastIndexOf('}')
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          extracted = JSON.parse(rawText.substring(firstBrace, lastBrace + 1))
        } catch (innerJsonErr) {
          console.error(
            '[nfe-pdf-import] Falha ao extrair JSON:',
            innerJsonErr || jsonErr,
            'texto:',
            rawText,
          )
          try {
            jobRecord.set('status', 'error')
            jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
            $app.save(jobRecord)
          } catch (__) {}
          return
        }
      } else {
        console.error('[nfe-pdf-import] Nao encontrou chaves JSON:', jsonErr, 'texto:', rawText)
        try {
          jobRecord.set('status', 'error')
          jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
          $app.save(jobRecord)
        } catch (__) {}
        return
      }
    }

    if (!extracted || typeof extracted !== 'object') {
      console.error('[nfe-pdf-import] Objeto extraido do Gemini ausente ou invalido:', extracted)
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    const tipoDocumentoRaw = String(extracted.tipoDocumento || '')
      .trim()
      .toLowerCase()

    if (tipoDocumentoRaw === 'nao_reconhecido') {
      try {
        jobRecord.set('status', 'error')
        jobRecord.set(
          'erro',
          'Documento não reconhecido. Envie em PDF legível uma DANFE, boleto ou guia (DAS, DARF, FGTS).',
        )
        $app.save(jobRecord)
      } catch (_) {}
      return
    }

    function mergeEnvelopesSafe(previousEnv, newEnv) {
      if (!previousEnv || typeof previousEnv !== 'object') return newEnv
      if (!newEnv || typeof newEnv !== 'object') return previousEnv

      const merged = JSON.parse(JSON.stringify(previousEnv))

      // 1. Campos escalares diretos onde novos valores válidos/não-vazios sobrepõem
      const scalarFields = [
        'chave_acesso',
        'numero_nf',
        'serie',
        'data_emissao',
        'natureza_operacao',
        'emitente_cnpj',
        'emitente_nome',
        'destinatario_cnpj',
        'destinatario_nome',
        'vencimento',
        'codigo_barras',
        'pagamento_codigo',
        'pagamento_nome_sugerido',
        'informacoes_complementares',
        'tipoConsumo',
      ]

      for (let s = 0; s < scalarFields.length; s++) {
        const k = scalarFields[s]
        const newVal = newEnv[k]
        if (newVal !== undefined && newVal !== null && String(newVal).trim() !== '') {
          // Se for emitente_nome e o anterior já tinha "Telefônica Brasil" ou "Vivo" e o novo for genérico vazio ou placeholder
          merged[k] = newVal
        }
      }

      // 2. Tipo documento: preservar o mais específico se o novo for genérico ('outro'/'nao_reconhecido')
      if (
        newEnv.tipoDocumento &&
        newEnv.tipoDocumento !== 'outro' &&
        newEnv.tipoDocumento !== 'nao_reconhecido'
      ) {
        merged.tipoDocumento = newEnv.tipoDocumento
      } else if (!merged.tipoDocumento) {
        merged.tipoDocumento = newEnv.tipoDocumento || 'outro'
      }

      // 3. Fornecedor ID
      if (newEnv.fornecedor_id) {
        merged.fornecedor_id = newEnv.fornecedor_id
      }

      // 4. Valores monetários: NUNCA zerar valor que o anterior já possuía
      const newValorNf =
        typeof newEnv.valor_total_nf === 'number'
          ? newEnv.valor_total_nf
          : parseFloat(String(newEnv.valor_total_nf || '0').replace(',', '.')) || 0
      const prevValorNf =
        typeof previousEnv.valor_total_nf === 'number'
          ? previousEnv.valor_total_nf
          : parseFloat(String(previousEnv.valor_total_nf || '0').replace(',', '.')) || 0
      if (newValorNf > 0) {
        merged.valor_total_nf = newValorNf
      } else if (prevValorNf > 0) {
        merged.valor_total_nf = prevValorNf
      }

      // 5. Itens: preservar itens detalhados se os novos vierem vazios, zerados ou placeholder ("OUTRO" com 0)
      const prevItens = Array.isArray(previousEnv.itens) ? previousEnv.itens : []
      const newItens = Array.isArray(newEnv.itens) ? newEnv.itens : []
      const prevHasValuableItens =
        prevItens.length > 0 &&
        prevItens.some(function (it) {
          return (
            (typeof it.valor_total === 'number' && it.valor_total > 0) ||
            (typeof it.valor_unitario === 'number' && it.valor_unitario > 0)
          )
        })
      const newHasValuableItens =
        newItens.length > 0 &&
        newItens.some(function (it) {
          return (
            (typeof it.valor_total === 'number' && it.valor_total > 0) ||
            (typeof it.valor_unitario === 'number' && it.valor_unitario > 0)
          )
        })

      if (newHasValuableItens) {
        merged.itens = newItens
      } else if (prevHasValuableItens) {
        merged.itens = prevItens
      } else if (newItens.length > 0) {
        merged.itens = newItens
      }

      // 6. Parcelas
      if (Array.isArray(newEnv.parcelas) && newEnv.parcelas.length > 0) {
        merged.parcelas = newEnv.parcelas
      }

      // 7. Pagamento valor
      if (typeof newEnv.pagamento_valor === 'number' && newEnv.pagamento_valor > 0) {
        merged.pagamento_valor = newEnv.pagamento_valor
      }

      return merged
    }

    function saveModelCache(hashDoc, tipoDocVal, envelopeObj, emitenteChave) {
      if (!hashDoc || !envelopeObj || typeof envelopeObj !== 'object') return
      try {
        let existingRec = null
        try {
          existingRec = $app.findFirstRecordByData('modelos_importacao', 'hash_documento', hashDoc)
        } catch (_) {
          existingRec = null
        }

        if (existingRec) {
          existingRec.set('envelope_json', envelopeObj)
          existingRec.set('tipo_documento', tipoDocVal || 'outro')
          if (emitenteChave) {
            existingRec.set('chave_emitente', emitenteChave)
          }
          existingRec.set('validado', true)
          const curUso = existingRec.getInt('uso_count') || 0
          existingRec.set('uso_count', curUso + 1)
          $app.save(existingRec)
        } else {
          const colModelos = $app.findCollectionByNameOrId('modelos_importacao')
          const newRec = new Record(colModelos)
          newRec.set('hash_documento', hashDoc)
          newRec.set('tipo_documento', tipoDocVal || 'outro')
          if (emitenteChave) {
            newRec.set('chave_emitente', emitenteChave)
          }
          newRec.set('envelope_json', envelopeObj)
          newRec.set('validado', true)
          newRec.set('uso_count', 1)
          $app.save(newRec)
        }
        console.log(
          '[nfe-pdf-import] [cache] Cache atualizado em modelos_importacao para hash:',
          hashDoc,
        )
      } catch (cacheErr) {
        console.warn(
          '[nfe-pdf-import] [cache] Falha silenciosa ao atualizar cache de modelos:',
          cacheErr,
        )
      }
    }

    function saveModelCacheProcess(hashDoc, tipoDocVal, envelopeObj, emitenteChave) {
      return saveModelCache(hashDoc, tipoDocVal, envelopeObj, emitenteChave)
    }

    if (tipoDocumentoRaw === 'fgts') {
      const empregadorNome = String(
        extracted.empregador_nome || extracted.emitente_nome || '',
      ).trim()
      let empregadorCnpjClean = String(
        extracted.empregador_cnpj || extracted.emitente_cnpj || '',
      ).replace(/\D/g, '')
      if (empregadorCnpjClean.length > 14) {
        empregadorCnpjClean = empregadorCnpjClean.substring(0, 14)
      } else if (empregadorCnpjClean.length > 0 && empregadorCnpjClean.length < 14) {
        empregadorCnpjClean = empregadorCnpjClean.padStart(14, '0')
      }

      const codigoPagamento = String(extracted.codigo_pagamento || extracted.numero_nf || '').trim()
      const competencia = String(extracted.competencia || '').trim()
      const vencimentoFgts = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null

      const valorTotalNum =
        typeof extracted.valor_total === 'number'
          ? extracted.valor_total
          : typeof extracted.valor_total_nf === 'number'
            ? extracted.valor_total_nf
            : parseFloat(
                String(extracted.valor_total || extracted.valor_total_nf || '0').replace(',', '.'),
              ) || 0

      let dataEmissaoFgts = ''
      if (competencia && /^\d{2}\/\d{4}$/.test(competencia)) {
        const parts = competencia.split('/')
        dataEmissaoFgts = parts[1] + '-' + parts[0] + '-01'
      } else if (competencia && /^\d{4}-\d{2}/.test(competencia)) {
        dataEmissaoFgts = competencia.slice(0, 7) + '-01'
      } else if (vencimentoFgts) {
        dataEmissaoFgts = vencimentoFgts.slice(0, 7) + '-01'
      }

      let fornecedorIdFgts = null
      if (empregadorCnpjClean) {
        try {
          const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
          const matches = []
          for (let f = 0; f < todosFornecedores.length; f++) {
            const fRec = todosFornecedores[f]
            const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
            if (fCnpj === empregadorCnpjClean) {
              matches.push(fRec)
            }
          }
          if (matches.length === 1) {
            fornecedorIdFgts = matches[0].id
          }
        } catch (errFornecedoresFgts) {
          console.error(
            '[nfe-pdf-import] Erro ao buscar fornecedor para FGTS:',
            errFornecedoresFgts,
          )
        }
      }

      const descItem = competencia ? 'FGTS - Competencia ' + competencia : 'FGTS'
      const itemUnico = {
        numero_item: 1,
        codigo_produto: codigoPagamento,
        descricao: descItem,
        ncm: '',
        quantidade: 1,
        unidade: 'UN',
        valor_unitario: valorTotalNum,
        valor_total: valorTotalNum,
      }

      const infoComplementarFgts =
        [
          competencia ? 'Competencia: ' + competencia : '',
          codigoPagamento ? 'Codigo de Pagamento: ' + codigoPagamento : '',
          empregadorNome ? 'Empregador: ' + empregadorNome : '',
        ]
          .filter(Boolean)
          .join(' | ') || null

      const fgtsResult = {
        tipoDocumento: 'fgts',
        chave_acesso: '',
        numero_nf: codigoPagamento,
        serie: '',
        data_emissao: dataEmissaoFgts,
        natureza_operacao: 'Recolhimento de FGTS',
        emitente_cnpj: empregadorCnpjClean,
        emitente_nome: empregadorNome,
        fornecedor_id: fornecedorIdFgts,
        destinatario_cnpj: '',
        destinatario_nome: '',
        itens: [itemUnico],
        valor_total_nf: valorTotalNum,
        vencimento: vencimentoFgts,
        parcelas: [],
        pagamento_codigo: null,
        pagamento_nome_sugerido: null,
        pagamento_valor: null,
        informacoes_complementares: infoComplementarFgts,
        hash_documento: docHash,
        texto_extraido: textoExtraido,
      }

      try {
        const finalFgtsResult = previousValidEnvelope
          ? mergeEnvelopesSafe(previousValidEnvelope, fgtsResult)
          : fgtsResult
        saveModelCache(docHash, 'fgts', finalFgtsResult, empregadorCnpjClean)
        jobRecord.set('status', 'done')
        jobRecord.set('result', finalFgtsResult)
        jobRecord.set('erro', '')
        $app.save(jobRecord)
        console.log('[nfe-pdf-import] Job de FGTS concluido com sucesso:', jobId)
      } catch (saveErr) {
        console.error('[nfe-pdf-import] Erro ao salvar resultado de FGTS:', saveErr)
      }
      return
    }

    if (tipoDocumentoRaw === 'consumo') {
      const fornecedorNome = String(extracted.fornecedor || extracted.emitente_nome || '').trim()
      let cnpjEmitenteClean = String(
        extracted.cnpjEmitente || extracted.emitente_cnpj || '',
      ).replace(/\D/g, '')
      if (cnpjEmitenteClean.length > 14) {
        cnpjEmitenteClean = cnpjEmitenteClean.substring(0, 14)
      } else if (cnpjEmitenteClean.length > 0 && cnpjEmitenteClean.length < 14) {
        cnpjEmitenteClean = cnpjEmitenteClean.padStart(14, '0')
      }

      let destCnpjClean = String(
        extracted.destinatario_cnpj ||
          extracted.consumidor_cnpj ||
          extracted.cnpjDestinatario ||
          '',
      ).replace(/\D/g, '')
      if (destCnpjClean.length > 14) {
        destCnpjClean = destCnpjClean.substring(0, 14)
      } else if (destCnpjClean.length > 11 && destCnpjClean.length < 14) {
        destCnpjClean = destCnpjClean.padStart(14, '0')
      }
      const destNomeConsumo = String(
        extracted.destinatario_nome ||
          extracted.consumidor_nome ||
          extracted.nomeDestinatario ||
          '',
      ).trim()

      const numeroFatura = String(extracted.numeroFatura || extracted.numero_nf || '').trim()
      const competencia = String(extracted.competencia || '').trim()
      const vencimentoConsumo = extracted.vencimento
        ? String(extracted.vencimento).slice(0, 10)
        : ''
      const descricaoServico = String(
        extracted.descricaoServico || extracted.natureza_operacao || '',
      ).trim()
      const linhaOuConta = String(extracted.linhaOuConta || '')
        .replace(/\D/g, '')
        .trim()

      let tipoConsumo = String(extracted.tipoConsumo || '')
        .trim()
        .toLowerCase()
      const tiposValidos = ['telefonia', 'internet', 'energia', 'agua', 'outro']
      if (!tiposValidos.includes(tipoConsumo)) {
        tipoConsumo = 'outro'
      }

      const valorTotalNum =
        typeof extracted.valorTotal === 'number'
          ? extracted.valorTotal
          : typeof extracted.valor_total_nf === 'number'
            ? extracted.valor_total_nf
            : parseFloat(
                String(extracted.valorTotal || extracted.valor_total_nf || '0').replace(',', '.'),
              ) || 0

      let dataReferencia = ''
      if (competencia && /^\d{2}\/\d{4}$/.test(competencia)) {
        const parts = competencia.split('/')
        dataReferencia = parts[1] + '-' + parts[0] + '-01'
      } else if (vencimentoConsumo) {
        dataReferencia = vencimentoConsumo
      }

      const itemDescricao = descricaoServico || fornecedorNome || 'Conta de Consumo'

      let fornecedorIdConsumo = null
      if (cnpjEmitenteClean) {
        try {
          const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
          const matches = []
          for (let f = 0; f < todosFornecedores.length; f++) {
            const fRec = todosFornecedores[f]
            const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
            if (fCnpj === cnpjEmitenteClean) {
              matches.push(fRec)
            }
          }
          if (matches.length === 1) {
            fornecedorIdConsumo = matches[0].id
          }
        } catch (errFornecedoresConsumo) {
          console.error(
            '[nfe-pdf-import] Erro ao buscar fornecedor para conta de consumo:',
            errFornecedoresConsumo,
          )
        }
      }

      const infoComplementarConsumo =
        [
          competencia ? 'Competencia: ' + competencia : '',
          linhaOuConta ? 'Conta/Linha: ' + linhaOuConta : '',
          descricaoServico ? 'Servico: ' + descricaoServico : '',
          destNomeConsumo ? 'Consumidor: ' + destNomeConsumo : '',
        ]
          .filter(Boolean)
          .join(' | ') || null

      let codigoBarrasConsumo = String(extracted.codigo_barras || '').replace(/\D/g, '')
      if (!codigoBarrasConsumo && textoExtraido) {
        codigoBarrasConsumo = extractDeterministicBarcode(textoExtraido)
      }
      if (codigoBarrasConsumo.length > 60) {
        codigoBarrasConsumo = codigoBarrasConsumo.substring(0, 60)
      }

      const itemUnico = {
        numero_item: 1,
        codigo_produto: linhaOuConta || numeroFatura || '',
        descricao: itemDescricao,
        ncm: '',
        quantidade: 1,
        unidade: 'UN',
        valor_unitario: valorTotalNum,
        valor_total: valorTotalNum,
      }

      const consumoResult = {
        tipoDocumento: 'consumo',
        tipoConsumo: tipoConsumo,
        chave_acesso: '',
        numero_nf: numeroFatura,
        serie: '',
        data_emissao: dataReferencia,
        natureza_operacao: descricaoServico || 'Prestacao de Servicos Continuos / Consumo',
        emitente_cnpj: cnpjEmitenteClean,
        emitente_nome: fornecedorNome,
        fornecedor_id: fornecedorIdConsumo,
        destinatario_cnpj: destCnpjClean,
        destinatario_nome: destNomeConsumo,
        codigo_barras: codigoBarrasConsumo,
        itens: [itemUnico],
        valor_total_nf: valorTotalNum,
        vencimento: vencimentoConsumo || null,
        parcelas: [],
        pagamento_codigo: null,
        pagamento_nome_sugerido: null,
        pagamento_valor: null,
        informacoes_complementares: infoComplementarConsumo,
        hash_documento: docHash,
        texto_extraido: textoExtraido,
      }

      try {
        const finalConsumoResult = previousValidEnvelope
          ? mergeEnvelopesSafe(previousValidEnvelope, consumoResult)
          : consumoResult
        saveModelCache(
          docHash,
          'consumo',
          finalConsumoResult,
          finalConsumoResult.emitente_cnpj || cnpjEmitenteClean,
        )
        jobRecord.set('status', 'done')
        jobRecord.set('result', finalConsumoResult)
        jobRecord.set('erro', '')
        $app.save(jobRecord)
        console.log('[nfe-pdf-import] Job de consumo concluido com sucesso:', jobId)
      } catch (saveErr) {
        console.error('[nfe-pdf-import] Erro ao salvar resultado de consumo:', saveErr)
      }
      return
    }

    // Demais despesas / guias / boletos / tributos (tipoDocumento != 'nfe')
    if (tipoDocumentoRaw !== 'nfe') {
      const emitNomeGen = String(extracted.emitente_nome || '').trim()
      let emitCnpjCleanGen = String(extracted.emitente_cnpj || '').replace(/\D/g, '')
      if (emitCnpjCleanGen.length > 14) {
        emitCnpjCleanGen = emitCnpjCleanGen.substring(0, 14)
      } else if (emitCnpjCleanGen.length > 0 && emitCnpjCleanGen.length < 14) {
        emitCnpjCleanGen = emitCnpjCleanGen.padStart(14, '0')
      }

      const numeroDocGen = String(extracted.numero_nf || '').trim()
      const vencimentoGen = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null
      let dataEmissaoGen = extracted.data_emissao ? String(extracted.data_emissao).slice(0, 10) : ''

      const valorTotalNumGen =
        typeof extracted.valor_total_nf === 'number'
          ? extracted.valor_total_nf
          : typeof extracted.valor_total === 'number'
            ? extracted.valor_total
            : parseFloat(
                String(extracted.valor_total_nf || extracted.valor_total || '0').replace(',', '.'),
              ) || 0

      let fornecedorIdGen = null
      if (emitCnpjCleanGen) {
        try {
          const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
          const matches = []
          for (let f = 0; f < todosFornecedores.length; f++) {
            const fRec = todosFornecedores[f]
            const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
            if (fCnpj === emitCnpjCleanGen) {
              matches.push(fRec)
            }
          }
          if (matches.length === 1) {
            fornecedorIdGen = matches[0].id
          }
        } catch (errFornecedoresGen) {
          console.error(
            '[nfe-pdf-import] Erro ao buscar fornecedor para documento generalizado:',
            errFornecedoresGen,
          )
        }
      }

      const rawItensGen =
        Array.isArray(extracted.itens) && extracted.itens.length > 0 ? extracted.itens : null
      let itensGen = []
      if (rawItensGen) {
        for (let i = 0; i < rawItensGen.length; i++) {
          const it = rawItensGen[i] || {}
          const nItem = typeof it.numero_item === 'number' ? it.numero_item : i + 1
          const q =
            typeof it.quantidade === 'number'
              ? it.quantidade
              : parseFloat(String(it.quantidade || '1').replace(',', '.')) || 1
          const vu =
            typeof it.valor_unitario === 'number'
              ? it.valor_unitario
              : parseFloat(String(it.valor_unitario || '0').replace(',', '.')) || valorTotalNumGen
          const vt =
            typeof it.valor_total === 'number'
              ? it.valor_total
              : parseFloat(String(it.valor_total || '0').replace(',', '.')) || q * vu
          itensGen.push({
            numero_item: nItem,
            codigo_produto: String(it.codigo_produto || '').trim(),
            descricao: String(it.descricao || tipoDocumentoRaw.toUpperCase()).trim(),
            ncm: String(it.ncm || '').trim(),
            quantidade: q,
            unidade: String(it.unidade || 'UN').trim() || 'UN',
            valor_unitario: vu,
            valor_total: vt,
          })
        }
      } else {
        itensGen = [
          {
            numero_item: 1,
            codigo_produto: numeroDocGen,
            descricao: tipoDocumentoRaw.toUpperCase(),
            ncm: '',
            quantidade: 1,
            unidade: 'UN',
            valor_unitario: valorTotalNumGen,
            valor_total: valorTotalNumGen,
          },
        ]
      }

      const infoComplGen = extracted.informacoes_complementares
        ? String(extracted.informacoes_complementares).trim()
        : null

      let codigoBarrasGen = String(extracted.codigo_barras || '').replace(/\D/g, '')
      if (codigoBarrasGen.length > 60) {
        codigoBarrasGen = codigoBarrasGen.substring(0, 60)
      }

      const genResult = {
        tipoDocumento: tipoDocumentoRaw,
        chave_acesso: '',
        numero_nf: numeroDocGen,
        serie: String(extracted.serie || '').trim(),
        data_emissao: dataEmissaoGen,
        natureza_operacao: String(
          extracted.natureza_operacao || tipoDocumentoRaw.toUpperCase(),
        ).trim(),
        emitente_cnpj: emitCnpjCleanGen,
        emitente_nome: emitNomeGen,
        fornecedor_id: fornecedorIdGen,
        destinatario_cnpj: String(extracted.destinatario_cnpj || '').replace(/\D/g, ''),
        destinatario_nome: String(extracted.destinatario_nome || '').trim(),
        codigo_barras: codigoBarrasGen,
        itens: itensGen,
        valor_total_nf: valorTotalNumGen,
        vencimento: vencimentoGen,
        parcelas: Array.isArray(extracted.parcelas) ? extracted.parcelas : [],
        pagamento_codigo: null,
        pagamento_nome_sugerido: null,
        pagamento_valor: null,
        informacoes_complementares: infoComplGen,
        hash_documento: docHash,
        texto_extraido: textoExtraido,
      }
      try {
        const finalGenResult = previousValidEnvelope
          ? mergeEnvelopesSafe(previousValidEnvelope, genResult)
          : genResult
        saveModelCache(
          docHash,
          finalGenResult.tipoDocumento || tipoDocumentoRaw,
          finalGenResult,
          finalGenResult.emitente_cnpj || emitCnpjCleanGen,
        )
        jobRecord.set('status', 'done')
        jobRecord.set('result', finalGenResult)
        jobRecord.set('erro', '')
        $app.save(jobRecord)
        console.log(
          '[nfe-pdf-import] Job de documento generalizado concluido:',
          jobId,
          tipoDocumentoRaw,
        )
      } catch (saveErr) {
        console.error('[nfe-pdf-import] Erro ao salvar resultado generalizado:', saveErr)
        try {
          const fallbackGen = previousValidEnvelope
            ? mergeEnvelopesSafe(previousValidEnvelope, genResult)
            : genResult
          jobRecord.set('status', 'done')
          jobRecord.set('result', fallbackGen)
          jobRecord.set('erro', '')
          $app.save(jobRecord)
        } catch (_) {}
      }
      return
    }

    // DANFE / NF-e
    let chaveAcesso = String(extracted.chave_acesso || '').replace(/\D/g, '')
    if (chaveAcesso.length > 44) {
      chaveAcesso = chaveAcesso.substring(0, 44)
    }

    const numeroNf = String(extracted.numero_nf || '').trim()
    const serie = String(extracted.serie || '').trim()
    const dataEmissao = extracted.data_emissao ? String(extracted.data_emissao).slice(0, 10) : ''
    const naturezaOperacao = String(extracted.natureza_operacao || '').trim()
    const emitenteCnpj = String(extracted.emitente_cnpj || '').trim()
    const emitenteNome = String(extracted.emitente_nome || '').trim()
    const destinatarioCnpj = String(extracted.destinatario_cnpj || '').trim()
    const destinatarioNome = String(extracted.destinatario_nome || '').trim()

    const rawItens = Array.isArray(extracted.itens) ? extracted.itens : []
    const itens = []
    for (let i = 0; i < rawItens.length; i++) {
      const it = rawItens[i] || {}
      const numeroItem = typeof it.numero_item === 'number' ? it.numero_item : i + 1
      const codigoProduto = String(it.codigo_produto || '').trim()
      const descricao = String(it.descricao || '').trim()
      const ncm = String(it.ncm || '').trim()
      const quantidade =
        typeof it.quantidade === 'number'
          ? it.quantidade
          : parseFloat(String(it.quantidade || '0').replace(',', '.')) || 0
      const unidade = String(it.unidade || '').trim()
      const valorUnitario =
        typeof it.valor_unitario === 'number'
          ? it.valor_unitario
          : parseFloat(String(it.valor_unitario || '0').replace(',', '.')) || 0
      const valorTotal =
        typeof it.valor_total === 'number'
          ? it.valor_total
          : parseFloat(String(it.valor_total || '0').replace(',', '.')) ||
            quantidade * valorUnitario

      itens.push({
        numero_item: numeroItem,
        codigo_produto: codigoProduto,
        descricao: descricao,
        ncm: ncm,
        quantidade: quantidade,
        unidade: unidade,
        valor_unitario: valorUnitario,
        valor_total: valorTotal,
      })
    }

    const valorTotalNf =
      typeof extracted.valor_total_nf === 'number'
        ? extracted.valor_total_nf
        : parseFloat(String(extracted.valor_total_nf || '0').replace(',', '.')) || 0

    let vencimento = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null
    const rawParcelas = Array.isArray(extracted.parcelas) ? extracted.parcelas : []
    const parcelas = []
    for (let p = 0; p < rawParcelas.length; p++) {
      const prc = rawParcelas[p] || {}
      const nDup = String(prc.numero || p + 1).trim()
      const dVenc = prc.vencimento ? String(prc.vencimento).slice(0, 10) : ''
      const vDup =
        typeof prc.valor === 'number'
          ? prc.valor
          : parseFloat(String(prc.valor || '0').replace(',', '.')) || 0
      parcelas.push({
        numero: nDup,
        vencimento: dVenc,
        valor: vDup,
      })
      if (p === 0 && dVenc && !vencimento) {
        vencimento = dVenc
      }
    }

    let pagamentoCodigo = extracted.pagamento_codigo
      ? String(extracted.pagamento_codigo).trim()
      : null
    let pagamentoNomeSugerido = extracted.pagamento_nome_sugerido
      ? String(extracted.pagamento_nome_sugerido).trim()
      : null
    let pagamentoValor =
      typeof extracted.pagamento_valor === 'number'
        ? extracted.pagamento_valor
        : parseFloat(String(extracted.pagamento_valor || '').replace(',', '.')) || null

    const MAPA_PAGAMENTO = {
      '01': 'Dinheiro',
      '03': 'Credito',
      '04': 'Debito',
      15: 'Boleto',
      16: 'Transferencia',
      18: 'Transferencia',
      19: 'PIX',
    }

    if (
      pagamentoCodigo &&
      MAPA_PAGAMENTO[pagamentoCodigo] !== undefined &&
      !pagamentoNomeSugerido
    ) {
      pagamentoNomeSugerido = MAPA_PAGAMENTO[pagamentoCodigo]
    }

    const informacoesComplementares = extracted.informacoes_complementares
      ? String(extracted.informacoes_complementares).trim()
      : null

    let codigoBarrasNfe = String(extracted.codigo_barras || '').replace(/\D/g, '')
    if (codigoBarrasNfe.length > 60) {
      codigoBarrasNfe = codigoBarrasNfe.substring(0, 60)
    }

    let fornecedorId = null
    const emitenteCnpjClean = emitenteCnpj ? String(emitenteCnpj).replace(/\D/g, '') : ''
    if (emitenteCnpjClean) {
      try {
        const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
        let fornecedorAchado = null

        for (let f = 0; f < todosFornecedores.length; f++) {
          const fRec = todosFornecedores[f]
          const fCnpjClean = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
          if (fCnpjClean === emitenteCnpjClean) {
            fornecedorAchado = fRec
            break
          }
        }

        if (fornecedorAchado) {
          fornecedorId = fornecedorAchado.id
        } else {
          const colFornecedores = $app.findCollectionByNameOrId('fornecedores')
          const novoFornecedor = new Record(colFornecedores)

          novoFornecedor.set('nome', emitenteNome || emitenteCnpjClean)
          novoFornecedor.set('tipo_pessoa', 'PJ')
          novoFornecedor.set('cnpj', emitenteCnpjClean)
          novoFornecedor.set('razao_social', emitenteNome || '')
          novoFornecedor.set('ativo', true)
          novoFornecedor.set('isFornecedor', true)

          $app.save(novoFornecedor)
          fornecedorId = novoFornecedor.id
        }
      } catch (errFornecedor) {
        console.error('[nfe-pdf-import] Erro ao garantir fornecedor:', errFornecedor)
      }
    }

    const nfeResult = {
      tipoDocumento: 'nfe',
      chave_acesso: chaveAcesso,
      numero_nf: numeroNf,
      serie: serie,
      data_emissao: dataEmissao,
      natureza_operacao: naturezOperacao,
      emitente_cnpj: emitenteCnpj,
      emitente_nome: emitenteNome,
      fornecedor_id: fornecedorId,
      destinatario_cnpj: destinatarioCnpj,
      destinatario_nome: destinatarioNome,
      codigo_barras: codigoBarrasNfe,
      itens: itens,
      valor_total_nf: valorTotalNf,
      vencimento: vencimento,
      parcelas: parcelas,
      pagamento_codigo: pagamentoCodigo,
      pagamento_nome_sugerido: pagamentoNomeSugerido,
      pagamento_valor: pagamentoValor,
      informacoes_complementares: informacoesComplementares,
      hash_documento: docHash,
      texto_extraido: textoExtraido,
    }

    try {
      const finalNfeResult = previousValidEnvelope
        ? mergeEnvelopesSafe(previousValidEnvelope, nfeResult)
        : nfeResult
      saveModelCache(docHash, 'nfe', finalNfeResult, emitenteCnpj)
      jobRecord.set('status', 'done')
      jobRecord.set('result', finalNfeResult)
      jobRecord.set('erro', '')
      $app.save(jobRecord)
      console.log('[nfe-pdf-import] Job DANFE concluido com sucesso:', jobId)
    } catch (saveErr) {
      console.error('[nfe-pdf-import] Erro ao salvar resultado DANFE:', saveErr)
    }
  } catch (errCron) {
    console.error('[nfe-pdf-import] Erro no cron worker:', errCron)
  }
})

// 2. Endpoint HTTP síncrono que valida e enfileira o job, respondendo imediatamente com o jobId
routerAdd('POST', '/backend/v1/import/nfe-pdf', async (e) => {
  if (!e.auth) {
    return e.json(401, { message: 'Não autorizado' })
  }

  try {
    let body
    try {
      const info = e.requestInfo()
      body =
        (info && info.body) ||
        (e.request && typeof e.request.json === 'function' ? await e.request.json() : null)
    } catch (_) {
      return e.json(400, { message: 'Dados invalidos. Envie um arquivo PDF valido.' })
    }

    if (!body || typeof body !== 'object' || typeof body.pdfBase64 !== 'string') {
      return e.json(400, { message: 'Campo pdfBase64 obrigatorio.' })
    }

    const fullPayload = body.pdfBase64.trim()
    if (fullPayload.length === 0) {
      return e.json(400, { message: 'Não foi possível ler o arquivo. Use PDF, PNG ou JPG.' })
    }

    // Validar MIME type permitido (application/pdf, image/png, image/jpeg)
    let detectedMime = ''
    if (fullPayload.startsWith('data:image/png')) {
      detectedMime = 'image/png'
    } else if (
      fullPayload.startsWith('data:image/jpeg') ||
      fullPayload.startsWith('data:image/jpg')
    ) {
      detectedMime = 'image/jpeg'
    } else if (fullPayload.startsWith('data:application/pdf')) {
      detectedMime = 'application/pdf'
    } else if (fullPayload.startsWith('JVBERi0')) {
      detectedMime = 'application/pdf'
    } else if (fullPayload.startsWith('iVBORw0KGgo')) {
      detectedMime = 'image/png'
    } else if (fullPayload.startsWith('/9j/')) {
      detectedMime = 'image/jpeg'
    }

    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg']
    if (!detectedMime || !allowedMimes.includes(detectedMime)) {
      return e.json(400, { message: 'Não foi possível ler o arquivo. Use PDF, PNG ou JPG.' })
    }

    let rawBase64 = fullPayload
    const commaIndex = rawBase64.indexOf(',')
    if (rawBase64.startsWith('data:') && commaIndex !== -1) {
      rawBase64 = rawBase64.substring(commaIndex + 1).trim()
    }

    if (rawBase64.length === 0) {
      return e.json(400, { message: 'Não foi possível ler o arquivo. Use PDF, PNG ou JPG.' })
    }

    const MAX_BASE64_LENGTH = 6000000
    if (rawBase64.length > MAX_BASE64_LENGTH) {
      return e.json(400, {
        message:
          'O arquivo excede o limite permitido. Redimensione a imagem ou envie um PDF menor.',
      })
    }

    // Criar o registro na coleção pdf_import_jobs com status 'pending'
    const colJobs = $app.findCollectionByNameOrId('pdf_import_jobs')
    const jobRecord = new Record(colJobs)
    jobRecord.set('pdf_base64', rawBase64)
    jobRecord.set('status', 'pending')
    jobRecord.set('result', null)
    jobRecord.set('erro', '')
    $app.save(jobRecord)

    const jobId = jobRecord.id
    console.log('[nfe-pdf-import] Novo job enfileirado com sucesso:', jobId)

    return e.json(200, {
      jobId: jobId,
      status: 'pending',
    })
  } catch (err) {
    console.error('[nfe-pdf-import] Erro ao enfileirar job:', err)
    return e.json(500, {
      message: 'Não foi possível iniciar a leitura do PDF. Tente novamente.',
    })
  }
})

// 3. Endpoint de trigger para processar um job pendente sob demanda (chamado pelo front caso deseje acelerar)
routerAdd('POST', '/backend/v1/import/nfe-pdf/process', async (e) => {
  if (!e.auth) {
    return e.json(401, { message: 'Não autorizado' })
  }

  let targetJobId = ''
  try {
    const info = e.requestInfo()
    const b =
      (info && info.body) ||
      (e.request && typeof e.request.json === 'function' ? await e.request.json() : null)
    if (b && typeof b.jobId === 'string') {
      targetJobId = b.jobId.trim()
    }
  } catch (_) {}

  let jobRecord = null

  try {
    $app.runInTransaction((txApp) => {
      let filterExpr = "status = 'pending'"
      if (targetJobId) {
        filterExpr = "id = '" + targetJobId.replace(/'/g, "\\'") + "' && status = 'pending'"
      }
      const pendingJobs = txApp.findRecordsByFilter('pdf_import_jobs', filterExpr, 'created', 1, 0)
      if (!pendingJobs || pendingJobs.length === 0) {
        return
      }
      const candidate = pendingJobs[0]
      candidate.set('status', 'processing')
      txApp.save(candidate)
      jobRecord = candidate
    })
  } catch (errLock) {
    console.error('[nfe-pdf-import] Erro ao obter lock do job no trigger:', errLock)
    return e.json(500, { message: 'Erro ao processar job.' })
  }

  if (!jobRecord) {
    return e.json(200, { processed: false, message: 'Nenhum job pendente para processar.' })
  }

  const jobId = jobRecord.id
  console.log('[nfe-pdf-import] [trigger] Processando job:', jobId)

  const rawBase64 = String(jobRecord.getString('pdf_base64') || '').trim()
  if (!rawBase64) {
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', 'O arquivo PDF selecionado esta vazio.')
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  // Camada 2: Cache lookup determinístico por hash SHA-256
  function computeDeterministicSha256(input) {
    const str = String(input || '').trim()
    if (typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
      return $security.sha256(str)
    }
    // Implementação pura de SHA-256 (FIPS 180-4) para fallback determinístico
    function rotr(n, x) {
      return (x >>> n) | (x << (32 - n))
    }
    function sigma0(x) {
      return rotr(7, x) ^ rotr(18, x) ^ (x >>> 3)
    }
    function sigma1(x) {
      return rotr(17, x) ^ rotr(19, x) ^ (x >>> 10)
    }
    function ch(x, y, z) {
      return (x & y) ^ (~x & z)
    }
    function maj(x, y, z) {
      return (x & y) ^ (x & z) ^ (y & z)
    }
    function Sigma0(x) {
      return rotr(2, x) ^ rotr(13, x) ^ rotr(22, x)
    }
    function Sigma1(x) {
      return rotr(6, x) ^ rotr(11, x) ^ rotr(25, x)
    }

    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
      0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
      0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
      0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
      0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
      0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
      0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
      0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
      0xc67178f2,
    ]

    // UTF-8 encode
    const bytes = []
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i)
      if (c < 128) {
        bytes.push(c)
      } else if (c < 2048) {
        bytes.push(192 | (c >> 6), 128 | (c & 63))
      } else if (c < 55296 || c >= 57344) {
        bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63))
      } else {
        i++
        c = 65536 + (((c & 1023) << 10) | (str.charCodeAt(i) & 1023))
        bytes.push(240 | (c >> 18), 128 | ((c >> 12) & 63), 128 | ((c >> 6) & 63), 128 | (c & 63))
      }
    }

    const bitLength = bytes.length * 8
    bytes.push(0x80)
    while ((bytes.length + 8) % 64 !== 0) {
      bytes.push(0)
    }
    // bitLength como 64-bit big endian
    for (let i = 7; i >= 0; i--) {
      bytes.push(Math.floor(bitLength / Math.pow(2, i * 8)) & 0xff)
    }

    let H0 = 0x6a09e667
    let H1 = 0xbb67ae85
    let H2 = 0x3c6ef372
    let H3 = 0xa54ff53a
    let H4 = 0x510e527f
    let H5 = 0x9b05688c
    let H6 = 0x1f83d9ab
    let H7 = 0x5be0cd19

    const W = new Array(64)
    for (let chunk = 0; chunk < bytes.length; chunk += 64) {
      for (let t = 0; t < 16; t++) {
        const idx = chunk + t * 4
        W[t] =
          ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>>
          0
      }
      for (let t = 16; t < 64; t++) {
        W[t] = (sigma1(W[t - 2]) + W[t - 7] + sigma0(W[t - 15]) + W[t - 16]) >>> 0
      }

      let a = H0
      let b = H1
      let c = H2
      let d = H3
      let e = H4
      let f = H5
      let g = H6
      let h = H7

      for (let t = 0; t < 64; t++) {
        const T1 = (h + Sigma1(e) + ch(e, f, g) + K[t] + W[t]) >>> 0
        const T2 = (Sigma0(a) + maj(a, b, c)) >>> 0
        h = g
        g = f
        f = e
        e = (d + T1) >>> 0
        d = c
        c = b
        b = a
        a = (T1 + T2) >>> 0
      }

      H0 = (H0 + a) >>> 0
      H1 = (H1 + b) >>> 0
      H2 = (H2 + c) >>> 0
      H3 = (H3 + d) >>> 0
      H4 = (H4 + e) >>> 0
      H5 = (H5 + f) >>> 0
      H6 = (H6 + g) >>> 0
      H7 = (H7 + h) >>> 0
    }

    function toHex(n) {
      let s = (n >>> 0).toString(16)
      while (s.length < 8) s = '0' + s
      return s
    }

    return (
      toHex(H0) + toHex(H1) + toHex(H2) + toHex(H3) + toHex(H4) + toHex(H5) + toHex(H6) + toHex(H7)
    )
  }

  const docHash = computeDeterministicSha256(rawBase64)

  let previousValidEnvelope = null
  try {
    const cachedRecord = $app.findFirstRecordByFilter(
      'modelos_importacao',
      "hash_documento = '" + docHash.replace(/'/g, "\\'") + "' && validado = true",
    )
    if (cachedRecord) {
      const rawEnvelope = cachedRecord.get('envelope_json')
      let parsedEnvelope = null

      if (Array.isArray(rawEnvelope)) {
        try {
          let str = ''
          for (let i = 0; i < rawEnvelope.length; i++) {
            str += String.fromCharCode(rawEnvelope[i])
          }
          parsedEnvelope = JSON.parse(str)
        } catch (_) {
          parsedEnvelope = null
        }
      } else if (typeof rawEnvelope === 'string') {
        try {
          parsedEnvelope = JSON.parse(rawEnvelope)
        } catch (_) {
          parsedEnvelope = null
        }
      } else if (rawEnvelope && typeof rawEnvelope === 'object') {
        try {
          parsedEnvelope = JSON.parse(JSON.stringify(rawEnvelope))
        } catch (_) {
          parsedEnvelope = null
        }
      }

      const cachedTipo = String(
        (parsedEnvelope &&
          (parsedEnvelope.tipoDocumento || cachedRecord.getString('tipo_documento'))) ||
          '',
      )
        .trim()
        .toLowerCase()
      const cachedDestCnpj =
        parsedEnvelope && parsedEnvelope.destinatario_cnpj
          ? String(parsedEnvelope.destinatario_cnpj).replace(/\D/g, '')
          : ''
      const cachedCodigoBarras =
        parsedEnvelope && parsedEnvelope.codigo_barras
          ? String(parsedEnvelope.codigo_barras).replace(/\D/g, '')
          : ''

      // Guardar envelope do cache se tiver conteúdo substancial (para merge seguro caso reanálise degrade)
      const hasSubstantialData =
        parsedEnvelope &&
        typeof parsedEnvelope === 'object' &&
        (Boolean(parsedEnvelope.emitente_nome) ||
          Boolean(parsedEnvelope.destinatario_nome) ||
          Boolean(parsedEnvelope.destinatario_cnpj) ||
          Boolean(parsedEnvelope.vencimento) ||
          Boolean(parsedEnvelope.numero_nf) ||
          (typeof parsedEnvelope.valor_total_nf === 'number' &&
            parsedEnvelope.valor_total_nf > 0) ||
          (Array.isArray(parsedEnvelope.itens) &&
            parsedEnvelope.itens.length > 0 &&
            (Number(parsedEnvelope.itens[0].valor_total) > 0 ||
              (parsedEnvelope.itens[0].descricao &&
                parsedEnvelope.itens[0].descricao !== 'OUTRO' &&
                parsedEnvelope.itens[0].descricao !== 'CONSUMO'))))
      if (hasSubstantialData) {
        previousValidEnvelope = parsedEnvelope
      }

      // Para faturas de consumo (energia, água, gás, telefone, internet), se o destinatario_cnpj estiver vazio no cache,
      // invalidamos o cache para permitir reextração com os novos prompts focados no consumidor
      const isConsumoSemDestinatario = cachedTipo === 'consumo' && !cachedDestCnpj

      // Faturas de consumo ou boletos em cache sem codigo_barras sao SEMPRE reanalisados incondicionalmente
      const isConsumoOuBoletoSemCodigoBarras =
        (cachedTipo === 'consumo' || cachedTipo === 'boleto') && !cachedCodigoBarras

      const hasStructuredFields =
        parsedEnvelope &&
        typeof parsedEnvelope === 'object' &&
        !isConsumoSemDestinatario &&
        !isConsumoOuBoletoSemCodigoBarras &&
        (Array.isArray(parsedEnvelope.itens) ||
          parsedEnvelope.valor_total_nf !== undefined ||
          parsedEnvelope.tipoDocumento !== undefined)

      if (hasStructuredFields) {
        const cachedResult = parsedEnvelope
        cachedResult.origemCache = 'cache'
        cachedResult.hash_documento = docHash

        jobRecord.set('status', 'done')
        jobRecord.set('result', cachedResult)
        jobRecord.set('erro', '')
        $app.save(jobRecord)
        console.log('[nfe-pdf-import] [trigger] Documento atendido pelo cache de hash:', docHash)
        return e.json(200, { processed: true, status: 'done', jobId: jobId, result: cachedResult })
      } else {
        console.log(
          '[nfe-pdf-import] [trigger] Cache de hash corrompido, incompleto, fatura de consumo sem destinatario_cnpj ou consumo/boleto sem codigo_barras, reanalisando para hash:',
          docHash,
          '(envelope anterior preservado para merge seguro:',
          Boolean(previousValidEnvelope),
          ')',
        )
      }
    }
  } catch (_) {
    // Nenhum registro em cache; prossegue para chamada ao modelo
  }

  const apiKey = $os.getenv('GEMINI_API_KEY_AGENDADORSKIP')
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
    console.error('[nfe-pdf-import] GEMINI_API_KEY_AGENDADORSKIP ausente ou invalida')
    try {
      jobRecord.set('status', 'error')
      jobRecord.set(
        'erro',
        'Importação de PDF indisponível: o serviço de leitura não está configurado. Avise o administrador.',
      )
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  const geminiUrl =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=' +
    apiKey

  // Detectar MIME type pelo header da data URL ou assinatura base64
  let fileMimeType = 'application/pdf'
  let cleanBase64 = rawBase64
  if (cleanBase64.startsWith('data:image/png') || cleanBase64.startsWith('iVBORw0KGgo')) {
    fileMimeType = 'image/png'
  } else if (
    cleanBase64.startsWith('data:image/jpeg') ||
    cleanBase64.startsWith('data:image/jpg') ||
    cleanBase64.startsWith('/9j/')
  ) {
    fileMimeType = 'image/jpeg'
  } else if (cleanBase64.startsWith('data:application/pdf') || cleanBase64.startsWith('JVBERi0')) {
    fileMimeType = 'application/pdf'
  }
  const commaIdx = cleanBase64.indexOf(',')
  if (cleanBase64.startsWith('data:') && commaIdx !== -1) {
    cleanBase64 = cleanBase64.substring(commaIdx + 1).trim()
  }

  function extractDeterministicBarcode(rawText) {
    if (!rawText || typeof rawText !== 'string') return ''
    try {
      const textClean = rawText.replace(/[\r\n\t]/g, ' ')
      // 1. Linha digitável de arrecadação/concessionárias Febraban (48 dígitos iniciando por 8)
      // Formato comum com pontos/espaços: 84660000001-9 23520109011-8 00424095525-4 10091314643-4
      // ou 846600000019 235201090118 004240955254 100913146434 ou contínuo
      const febrabanBlocksMatch = textClean.match(
        /\b(8[0-9]{11}[\s\-.]*[0-9]{12}[\s\-.]*[0-9]{12}[\s\-.]*[0-9]{12})\b/,
      )
      if (febrabanBlocksMatch && febrabanBlocksMatch[1]) {
        const digits = febrabanBlocksMatch[1].replace(/\D/g, '')
        if (digits.length === 48 && digits.startsWith('8')) {
          return digits
        }
      }
      // Febraban contínuo de 48 dígitos
      const febrabanContinuousMatch = textClean.match(/\b(8[0-9]{47})\b/)
      if (febrabanContinuousMatch && febrabanContinuousMatch[1]) {
        return febrabanContinuousMatch[1]
      }

      // 2. Linha digitável de boleto bancário (47 dígitos)
      // Formato com pontos/espaços: 34191.09008 23215.010192 19933.100000 1 15860000027100
      const boletoMatch = textClean.match(
        /\b([0-9]{5}[\s.]?[0-9]{5}[\s.]?[0-9]{5}[\s.]?[0-9]{6}[\s.]?[0-9]{5}[\s.]?[0-9]{6}[\s.]?[0-9][\s.]?[0-9]{14})\b/,
      )
      if (boletoMatch && boletoMatch[1]) {
        const digits = boletoMatch[1].replace(/\D/g, '')
        if (digits.length === 47) {
          return digits
        }
      }
      // Boleto contínuo de 47 dígitos
      const boletoContinuousMatch = textClean.match(/\b([0-9]{47})\b/)
      if (boletoContinuousMatch && boletoContinuousMatch[1]) {
        return boletoContinuousMatch[1]
      }

      // 3. Fallback: buscar qualquer sequência de 44 a 48 dígitos contínuos
      const genericContinuousMatch = textClean.match(/\b([0-9]{44,48})\b/)
      if (genericContinuousMatch && genericContinuousMatch[1]) {
        return genericContinuousMatch[1]
      }
    } catch (errDet) {
      console.warn('[nfe-pdf-import] Falha na extracao deterministica de codigo de barras:', errDet)
    }
    return ''
  }

  // Extração de texto para PDFs digitais via $documents.toMarkdown com fallback
  let textoExtraido = ''
  if (fileMimeType === 'application/pdf') {
    if (
      typeof $documents !== 'undefined' &&
      typeof $documents.toMarkdown === 'function' &&
      typeof $filesystem !== 'undefined' &&
      typeof $filesystem.fileFromBytes === 'function'
    ) {
      try {
        const pdfBuf = Buffer.from(cleanBase64, 'base64')
        const file = $filesystem.fileFromBytes(pdfBuf, 'documento.pdf')
        const docResult = $documents.toMarkdown({ file: file })
        if (docResult && typeof docResult.markdown === 'string') {
          textoExtraido = docResult.markdown
        }
      } catch (errDoc) {
        console.warn(
          '[nfe-pdf-import] [trigger] Falha na extracao via $documents.toMarkdown:',
          errDoc,
        )
      }
    }

    if (!textoExtraido) {
      try {
        const pdfParser = require('pdf-parse')
        const pdfBuf = Buffer.from(cleanBase64, 'base64')
        const parsedPdf = await pdfParser(pdfBuf)
        if (parsedPdf && typeof parsedPdf.text === 'string') {
          textoExtraido = parsedPdf.text
        }
      } catch (errExtr) {
        console.warn('[nfe-pdf-import] [trigger] Falha na extracao de texto do PDF:', errExtr)
        textoExtraido = ''
      }
    }
  }

  // PART 3: Template-match extraction step (runs after text extraction, before model call)
  if (textoExtraido && textoExtraido.trim().length > 0) {
    try {
      const lettersOnly = textoExtraido.replace(/[^a-zA-ZÀ-ÿ]/g, '')
      const currentAssinatura = lettersOnly.slice(0, 200)

      if (currentAssinatura.length > 0) {
        // Buscar templates que batem com a assinatura do layout
        const filterAssinatura =
          "assinatura_layout = '" + currentAssinatura.replace(/'/g, "\\'") + "'"
        const matchingTemplates = $app.findRecordsByFilter(
          'templates_importacao',
          filterAssinatura,
          '-uso_count',
          10,
          0,
        )

        if (matchingTemplates && matchingTemplates.length > 0) {
          for (let tIdx = 0; tIdx < matchingTemplates.length; tIdx++) {
            const tmplRecord = matchingTemplates[tIdx]
            const tipoDocTmpl = String(tmplRecord.getString('tipo_documento') || '')
              .trim()
              .toLowerCase()
            const camposTmpl = tmplRecord.get('campos') || {}

            // Tentar extrair valores usando as âncoras e patterns armazenados
            function extractFieldByRule(ruleObj) {
              if (!ruleObj || typeof ruleObj !== 'object') return null
              const anchor = String(ruleObj.anchor || '').trim()
              const patternStr = String(ruleObj.pattern || '').trim()
              if (!anchor) return null

              const anchorIdx = textoExtraido.indexOf(anchor)
              if (anchorIdx === -1) return null

              // Analisar a fatia de texto logo após a âncora (até 150 caracteres)
              const afterAnchor = textoExtraido.substring(
                anchorIdx + anchor.length,
                anchorIdx + anchor.length + 150,
              )

              try {
                const reg = new RegExp(patternStr || '([^\\n\\r]+)')
                const m = afterAnchor.match(reg)
                if (m && m[1]) {
                  return m[1].trim()
                }
              } catch (_) {
                // Fallback se o regex falhar
                const simple = afterAnchor.split(/[\n\r]/)[0].trim()
                return simple || null
              }
              return null
            }

            const extractedFields = {}
            const fieldKeys = Object.keys(camposTmpl)
            for (let k = 0; k < fieldKeys.length; k++) {
              const fKey = fieldKeys[k]
              const val = extractFieldByRule(camposTmpl[fKey])
              if (val !== null && val !== '') {
                extractedFields[fKey] = val
              }
            }

            // Verificar campos obrigatórios conforme o tipoDocumento
            let allRequiredPresent = false
            const isGuiaType =
              tipoDocTmpl === 'das' ||
              tipoDocTmpl === 'darf' ||
              tipoDocTmpl === 'dare' ||
              tipoDocTmpl === 'inss' ||
              tipoDocTmpl === 'iss' ||
              tipoDocTmpl === 'fgts'
            const isBoleto = tipoDocTmpl === 'boleto'
            const isConsumo = tipoDocTmpl === 'consumo'

            if (isGuiaType) {
              // emitente_nome, valor_total_nf, data_emissao, vencimento
              allRequiredPresent = Boolean(
                extractedFields.emitente_nome &&
                extractedFields.valor_total_nf &&
                extractedFields.data_emissao &&
                extractedFields.vencimento,
              )
            } else if (isBoleto) {
              // emitente_nome, valor_total_nf, vencimento, codigo_barras
              allRequiredPresent = Boolean(
                extractedFields.emitente_nome &&
                extractedFields.valor_total_nf &&
                extractedFields.vencimento &&
                extractedFields.codigo_barras,
              )
            } else if (isConsumo) {
              // emitente_nome, valor_total_nf, vencimento
              allRequiredPresent = Boolean(
                extractedFields.emitente_nome &&
                extractedFields.valor_total_nf &&
                extractedFields.vencimento,
              )
            } else {
              // Para outros tipos
              allRequiredPresent = Boolean(
                extractedFields.emitente_nome &&
                extractedFields.valor_total_nf &&
                extractedFields.vencimento,
              )
            }

            if (allRequiredPresent) {
              // Parse do valor numérico
              let valTotalNum = 0
              if (extractedFields.valor_total_nf) {
                let cleanedVal = String(extractedFields.valor_total_nf).trim()
                if (cleanedVal.includes(',') && cleanedVal.includes('.')) {
                  cleanedVal = cleanedVal.replace(/\./g, '').replace(',', '.')
                } else if (cleanedVal.includes(',')) {
                  cleanedVal = cleanedVal.replace(',', '.')
                }
                valTotalNum = parseFloat(cleanedVal) || 0
              }

              // Normalizar data_emissao (YYYY-MM-DD ou YYYY-MM-01 se for guia)
              let dtEmissaoNorm = ''
              if (extractedFields.data_emissao) {
                const rawDt = String(extractedFields.data_emissao).trim()
                if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDt)) {
                  const p = rawDt.split('/')
                  dtEmissaoNorm = p[2] + '-' + p[1] + '-' + (isGuiaType ? '01' : p[0])
                } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawDt)) {
                  dtEmissaoNorm = isGuiaType ? rawDt.slice(0, 7) + '-01' : rawDt
                } else {
                  dtEmissaoNorm = rawDt.slice(0, 10)
                }
              }

              // Normalizar vencimento (YYYY-MM-DD)
              let dtVencNorm = ''
              if (extractedFields.vencimento) {
                const rawVenc = String(extractedFields.vencimento).trim()
                if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawVenc)) {
                  const p = rawVenc.split('/')
                  dtVencNorm = p[2] + '-' + p[1] + '-' + p[0]
                } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawVenc)) {
                  dtVencNorm = rawVenc
                } else {
                  dtVencNorm = rawVenc.slice(0, 10)
                }
              }

              const numeroNfNorm = String(extractedFields.numero_nf || '').trim()
              const emitenteNomeNorm = String(extractedFields.emitente_nome || '').trim()
              const codigoBarrasNorm = String(extractedFields.codigo_barras || '')
                .replace(/\D/g, '')
                .slice(0, 60)

              // Emitente CNPJ a partir do chave_emitente do template se for numérico
              const tmplChave = String(tmplRecord.getString('chave_emitente') || '').trim()
              const emitCnpj = /^\d{11,14}$/.test(tmplChave) ? tmplChave : ''

              // Buscar fornecedor se houver CNPJ
              let resolvedFornecedorId = null
              if (emitCnpj) {
                try {
                  const todosFornecedores = $app.findRecordsByFilter(
                    'fornecedores',
                    '',
                    'nome',
                    0,
                    0,
                  )
                  const matches = []
                  for (let f = 0; f < todosFornecedores.length; f++) {
                    const fRec = todosFornecedores[f]
                    const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
                    if (fCnpj === emitCnpj) {
                      matches.push(fRec)
                    }
                  }
                  if (matches.length === 1) {
                    resolvedFornecedorId = matches[0].id
                  }
                } catch (_) {}
              }

              // Descrição descritiva do item único
              let descItem = tipoDocTmpl.toUpperCase()
              if (tipoDocTmpl === 'das') {
                descItem = 'DAS - SIMPLES NACIONAL'
              } else if (tipoDocTmpl === 'dare') {
                descItem = 'DARE - SP'
              } else if (tipoDocTmpl === 'darf') {
                descItem = 'DARF'
              } else if (tipoDocTmpl === 'inss') {
                descItem = 'INSS'
              } else if (tipoDocTmpl === 'iss') {
                descItem = 'ISS'
              } else if (tipoDocTmpl === 'boleto') {
                descItem = 'Boleto'
              } else if (tipoDocTmpl === 'consumo') {
                descItem = 'Conta de Consumo'
              }

              const itemUnico = {
                numero_item: 1,
                codigo_produto: numeroNfNorm,
                descricao: descItem,
                ncm: '',
                quantidade: 1,
                unidade: 'UN',
                valor_unitario: valTotalNum,
                valor_total: valTotalNum,
              }

              const templateEnvelope = {
                tipoDocumento: tipoDocTmpl,
                chave_acesso: '',
                numero_nf: numeroNfNorm,
                serie: '',
                data_emissao: dtEmissaoNorm,
                natureza_operacao: descItem,
                emitente_cnpj: emitCnpj,
                emitente_nome: emitenteNomeNorm,
                fornecedor_id: resolvedFornecedorId,
                destinatario_cnpj: '',
                destinatario_nome: '',
                itens: [itemUnico],
                valor_total_nf: valTotalNum,
                vencimento: dtVencNorm || null,
                parcelas: [],
                pagamento_codigo: null,
                pagamento_nome_sugerido: null,
                pagamento_valor: null,
                codigo_barras: codigoBarrasNorm,
                informacoes_complementares: null,
                origemCache: 'template',
                hash_documento: docHash,
                texto_extraido: textoExtraido,
              }

              // Incrementar uso_count do template
              try {
                const curUso = tmplRecord.getInt('uso_count') || 0
                tmplRecord.set('uso_count', curUso + 1)
                $app.save(tmplRecord)
              } catch (_) {}

              jobRecord.set('status', 'done')
              jobRecord.set('result', templateEnvelope)
              jobRecord.set('erro', '')
              $app.save(jobRecord)
              console.log(
                '[nfe-pdf-import] [trigger] Documento extraido deterministicamente via template de layout:',
                tmplRecord.id,
                'tipo:',
                tipoDocTmpl,
              )
              return e.json(200, {
                processed: true,
                status: 'done',
                jobId: jobId,
                result: templateEnvelope,
              })
            }
          }
        }
      }
    } catch (errTmplMatch) {
      console.warn(
        '[nfe-pdf-import] [trigger] Aviso no template match extraction, caindo para Gemini:',
        errTmplMatch,
      )
    }
  }

  const promptText =
    'Voce e um especialista em leitura, classificacao e extracao de documentos fiscais, faturas, contas de consumo, guias de recolhimento de tributos, encargos, boletos, cupons e recibos do Brasil.\n' +
    'Inspecione o documento (PDF ou imagem) anexado e identifique se trata-se de um documento de despesa brasileiro valido ou nao reconhecido.\n\n' +
    '1. CASO 1: DANFE ou NF-e (Nota Fiscal Eletronica de mercadorias ou servicos com chave de acesso ou estrutura de NF-e/NFS-e).\n' +
    'Retorne tipoDocumento "nfe" com todos os campos da NF-e e a lista completa de itens faturados:\n' +
    '{\n' +
    '  "tipoDocumento": "nfe",\n' +
    '  "chave_acesso": "Chave de 44 digitos numericos da NF-e (apenas numeros)",\n' +
    '  "numero_nf": "Numero da NF (ex: 12345)",\n' +
    '  "serie": "Serie da NF (ex: 1)",\n' +
    '  "data_emissao": "Data de emissao no formato YYYY-MM-DD",\n' +
    '  "natureza_operacao": "Natureza da operacao (ex: VENDA DE MERCADORIA)",\n' +
    '  "emitente_cnpj": "CNPJ do emitente/fornecedor (apenas numeros)",\n' +
    '  "emitente_nome": "Razao social ou nome fantasia do emitente",\n' +
    '  "destinatario_cnpj": "CNPJ do destinatario (apenas numeros)",\n' +
    '  "destinatario_nome": "Razao social do destinatario",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "Codigo do produto no emitente",\n' +
    '      "descricao": "Descricao do produto ou servico",\n' +
    '      "ncm": "NCM do produto (ou vazio)",\n' +
    '      "quantidade": 10.5,\n' +
    '      "unidade": "KG",\n' +
    '      "valor_unitario": 25.50,\n' +
    '      "valor_total": 267.75\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": 267.75,\n' +
    '  "vencimento": "Data de vencimento principal no formato YYYY-MM-DD ou null",\n' +
    '  "parcelas": [\n' +
    '    {\n' +
    '      "numero": "001",\n' +
    '      "vencimento": "YYYY-MM-DD",\n' +
    '      "valor": 267.75\n' +
    '    }\n' +
    '  ],\n' +
    '  "pagamento_codigo": "Codigo numerico da forma de pagamento da NF-e (01=Dinheiro, 03=Cartao de Credito, 04=Cartao de Debito, 15=Boleto, 16=Transferencia/TED/DOC, 18=Transferencia bancaria, 19=PIX, 90=Sem pagamento, 99=Outros) ou null",\n' +
    '  "pagamento_nome_sugerido": "Nome sugerido da forma (Dinheiro, Credito, Debito, Boleto, Transferencia ou PIX) ou null",\n' +
    '  "pagamento_valor": 267.75,\n' +
    '  "informacoes_complementares": "Texto completo do campo Informacoes Complementares / Dados Adicionais da NF-e ou null"\n' +
    '}\n\n' +
    '2. CASO 2: CONTA DE CONSUMO OU SERVICO CONTINUO (energia eletrica, agua, gas, telefone, celular, internet).\n' +
    'Faturas de concessionarias e prestadoras (ex: Eletropaulo, Enel, CPFL, Sabesp, Comgas, Claro, Vivo, Tim).\n' +
    'IMPORTANTE: Na fatura de consumo, a concessionaria/prestadora e a EMITENTE, e a empresa cliente/filial consumidora e o DESTINATARIO/CONSUMIDOR/UNIDADE CONSUMIDORA. Voce DEVE OBRIGATORIAMENTE procurar e extrair o CNPJ e a Razao Social / Nome do CONSUMIDOR/CLIENTE impresso na conta (dados da unidade consumidora / endereco de entrega / cliente pagador).\n' +
    'Retorne tipoDocumento "consumo", indicando tipoConsumo ("telefonia", "internet", "energia", "agua" ou "outro"):\n' +
    '{\n' +
    '  "tipoDocumento": "consumo",\n' +
    '  "fornecedor": "Nome da concessionaria/prestadora emissora (ex: Enel, Eletropaulo Metropolitana, Claro, Vivo, Sabesp, Comgas)",\n' +
    '  "cnpjEmitente": "CNPJ da concessionaria/prestadora emissora (apenas numeros, 14 digitos)",\n' +
    '  "destinatario_cnpj": "CNPJ do consumidor/cliente/unidade consumidora (apenas numeros, 14 digitos) ou CPF se pessoa fisica",\n' +
    '  "destinatario_nome": "Nome/Razao Social do consumidor/cliente constante na fatura",\n' +
    '  "numeroFatura": "Numero da fatura/conta",\n' +
    '  "competencia": "Mes de referencia no formato MM/AAAA",\n' +
    '  "vencimento": "Data de vencimento no formato AAAA-MM-DD",\n' +
    '  "valorTotal": 123.45,\n' +
    '  "descricaoServico": "Breve resumo do servico (ex: Fornecimento de Energia Eletrica, Telefonia Movel, Servico de Internet Fibra)",\n' +
    '  "linhaOuConta": "Numero da instalacao, conta contrato ou linha (apenas digitos)",\n' +
    '  "codigo_barras": "Linha digitavel ou codigo de barras da fatura de consumo (48 digitos de arrecadacao iniciando por 8, ou 47 digitos de boleto bancario, apenas numeros) ou string vazia",\n' +
    '  "tipoConsumo": "telefonia" | "internet" | "energia" | "agua" | "outro"\n' +
    '}\n\n' +
    '3. CASO 3: GUIA DE FGTS (GRF, GRFP ou FGTS Digital / GFD).\n' +
    'Retorne tipoDocumento "fgts":\n' +
    '{\n' +
    '  "tipoDocumento": "fgts",\n' +
    '  "empregador_nome": "Razao social ou nome do empregador/contribuinte",\n' +
    '  "empregador_cnpj": "CNPJ do empregador (apenas numeros)",\n' +
    '  "codigo_pagamento": "Codigo de pagamento da guia ou string vazia",\n' +
    '  "competencia": "Competencia no formato MM/AAAA",\n' +
    '  "vencimento": "Data de vencimento no formato YYYY-MM-DD ou null",\n' +
    '  "valor_total": 123.45\n' +
    '}\n\n' +
    '4. CASO 4: REGRA ESPECIFICA PARA DAS (Documento de Arrecadacao do Simples Nacional).\n' +
    'O DAS e uma agregacao de multiplos tributos (IRPJ, CSLL, COFINS, PIS, INSS, ICMS), cada um com sua linha na tabela "Composicao do Documento de Arrecadacao", mas o lancamento DEVE usar o valor total geral da guia (campo "Valor Total do Documento"), NUNCA uma linha individual de tributo.\n' +
    'O modelo NAO DEVE tratar as linhas de tributos como itens separados. O DAS produz sempre OBRIGATORIAMENTE EXATAMENTE UM unico item usando o Valor Total do Documento.\n' +
    'Quando o documento for um DAS (Documento de Arrecadacao do Simples Nacional), retorne tipoDocumento "das" com a seguinte estrutura JSON:\n' +
    '{\n' +
    '  "tipoDocumento": "das",\n' +
    '  "chave_acesso": "",\n' +
    '  "numero_nf": "Numero do Documento (ex: 07.20.26254.4685319-5)",\n' +
    '  "serie": "",\n' +
    '  "data_emissao": "Competencia convertida para o primeiro dia do mes no formato AAAA-MM-01 (ex: agosto/2026 -> 2026-08-01)",\n' +
    '  "natureza_operacao": "Recolhimento de Simples Nacional",\n' +
    '  "emitente_cnpj": "CNPJ do contribuinte apenas digitos numericos (ex: 23875111000147)",\n' +
    '  "emitente_nome": "Razao Social do contribuinte impressa na guia (ex: SANTO DISCO PIZZARIA LTDA)",\n' +
    '  "fornecedor_id": null,\n' +
    '  "destinatario_cnpj": "",\n' +
    '  "destinatario_nome": "",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "",\n' +
    '      "descricao": "DAS - SIMPLES NACIONAL",\n' +
    '      "ncm": "",\n' +
    '      "quantidade": 1,\n' +
    '      "unidade": "UN",\n' +
    '      "valor_unitario": 21526.47,\n' +
    '      "valor_total": 21526.47\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": 21526.47,\n' +
    '  "vencimento": "Data de Vencimento no formato AAAA-MM-DD (ex: 2026-09-21)",\n' +
    '  "parcelas": [],\n' +
    '  "pagamento_codigo": null,\n' +
    '  "pagamento_nome_sugerido": null,\n' +
    '  "pagamento_valor": null,\n' +
    '  "informacoes_complementares": "Competencia: MM/AAAA | Tributos: IRPJ, CSLL, COFINS, PIS, INSS, ICMS"\n' +
    '}\n' +
    'Regras obrigatorias para DAS:\n' +
    '- valor_total_nf: obrigatoriamente o valor do campo "Valor Total do Documento" (o total geral da guia, soma de todas as linhas), NUNCA o valor de uma linha individual de tributo (exemplo de layout: Valor Total do Documento = 21526.47).\n' +
    '- itens: gere OBRIGATORIAMENTE UM UNICO item com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total ambos iguais ao Valor Total do Documento, e descricao "DAS - SIMPLES NACIONAL". O modelo NAO DEVE tratar as linhas de tributos (IRPJ, CSLL, COFINS, etc.) como itens separados.\n' +
    '- data_emissao: a competencia da guia convertida para o primeiro dia do mes no formato AAAA-MM-01 (exemplo: agosto/2026 -> 2026-08-01).\n' +
    '- vencimento: a data do campo Data de Vencimento no formato AAAA-MM-DD (exemplo: 2026-09-21).\n' +
    '- numero_nf: o numero do documento do campo Numero do Documento (exemplo: 07.20.26254.4685319-5).\n' +
    '- emitente_cnpj: o CNPJ do contribuinte (apenas digitos, 14 digitos, exemplo: 23875111000147).\n' +
    '- emitente_nome: a Razao Social do contribuinte impressa na guia (exemplo: SANTO DISCO PIZZARIA LTDA).\n' +
    '- natureza_operacao: "Recolhimento de Simples Nacional".\n' +
    '- fornecedor_id: null por padrao (nunca crie automaticamente).\n' +
    '- informacoes_complementares: combine "Competencia: MM/AAAA" e quando disponivel o texto de tributos (exemplo: "Tributos: IRPJ, CSLL, COFINS, PIS, INSS, ICMS").\n' +
    '- parcelas: array vazio []; pagamento_codigo: null, pagamento_nome_sugerido: null, pagamento_valor: null; chave_acesso: "", serie: "", destinatario_cnpj: "", destinatario_nome: "".\n\n' +
    '5. CASO 5: REGRAS PARA GUIAS (dare, darf, inss, iss).\n' +
    'Reconheca os tipos especificos de guias de recolhimento tributario:\n' +
    '- Quando o documento contiver "DARE", "DARE-SP", "SECRETARIA DA FAZENDA" ou for guia de arrecadacao estadual de ICMS do Estado de Sao Paulo (DARE-SP / Documento de Arrecadacao de Receitas Estaduais), retorne tipoDocumento = "dare" com natureza_operacao = "Recolhimento DARE-SP" e descricao do item "DARE - SP".\n' +
    '- Quando for DARF federal (Receita Federal / Fazenda Nacional), retorne tipoDocumento = "darf".\n' +
    '- Quando for INSS/GPS Previdencia Social, retorne tipoDocumento = "inss".\n' +
    '- Quando for ISS municipal, retorne tipoDocumento = "iss".\n' +
    'Quando o documento for guia de pagamento tributario (DAS Simples Nacional, DARE-SP, DARF, INSS/GPS, ISS), retornar tipoDocumento = das/dare/darf/inss/iss com o mesmo envelope normalizado (tipoDocumento, chave_acesso, numero_nf, serie, data_emissao, natureza_operacao, emitente_cnpj, emitente_nome, fornecedor_id, destinatario_cnpj, destinatario_nome, itens, valor_total_nf, vencimento, parcelas, pagamento_codigo, pagamento_nome_sugerido, pagamento_valor, codigo_barras, informacoes_complementares). Para guias: emitente_cnpj = CNPJ do contribuinte (so digitos), emitente_nome = razao social do contribuinte, destinatario_cnpj e destinatario_nome = strings vazias, exatamente 1 item (numero_item 1, quantidade 1, unidade UN, valor_unitario e valor_total = total do documento), data_emissao = competencia no primeiro dia do mes AAAA-MM-01, vencimento AAAA-MM-DD ou null, parcelas [], campos de pagamento null, codigo_barras "" (a menos que haja linha digitavel legivel -- nesse caso extrai-la).\n' +
    'O modelo NAO DEVE converter tabelas ou demonstrativos de composicao do tributo/apuracao em itens separados.\n' +
    'Retorne OBRIGATORIAMENTE EXATAMENTE UM unico item na lista "itens" com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total iguais ao total do documento, e descricao descritiva (ex: "DARE - SP", "DARF - Competencia MM/AAAA", "INSS - Competencia MM/AAAA", "ISS"):\n' +
    '{\n' +
    '  "tipoDocumento": "dare" | "darf" | "inss" | "iss",\n' +
    '  "chave_acesso": "",\n' +
    '  "numero_nf": "Numero do documento quando presente, senao vazio",\n' +
    '  "serie": "",\n' +
    '  "data_emissao": "Competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao",\n' +
    '  "natureza_operacao": "Descricao da operacao (ex: Recolhimento DARF, Recolhimento INSS, Recolhimento ISS)",\n' +
    '  "emitente_cnpj": "CNPJ do contribuinte (apenas digitos numericos)",\n' +
    '  "emitente_nome": "Nome ou Razao Social do contribuinte conforme impresso na guia",\n' +
    '  "fornecedor_id": null,\n' +
    '  "destinatario_cnpj": "",\n' +
    '  "destinatario_nome": "",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "Codigo da receita/tributo se houver ou vazio",\n' +
    '      "descricao": "DARF - Competencia MM/AAAA ou INSS - Competencia MM/AAAA ou ISS",\n' +
    '      "ncm": "",\n' +
    '      "quantidade": 1,\n' +
    '      "unidade": "UN",\n' +
    '      "valor_unitario": [VALOR TOTAL DO DOCUMENTO],\n' +
    '      "valor_total": [VALOR TOTAL DO DOCUMENTO]\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": [VALOR TOTAL DO DOCUMENTO],\n' +
    '  "vencimento": "Data de vencimento AAAA-MM-DD ou null quando ausente",\n' +
    '  "parcelas": [],\n' +
    '  "pagamento_codigo": null,\n' +
    '  "pagamento_nome_sugerido": null,\n' +
    '  "pagamento_valor": null,\n' +
    '  "codigo_barras": "Linha digitavel ou codigo de barras (apenas digitos numericos) ou vazio",\n' +
    '  "informacoes_complementares": "Competencia: MM/AAAA ou detalhes adicionais da guia ou null"\n' +
    '}\n\n' +
    '6. CASO 6: BOLETO BANCARIO (ficha de compensacao).\n' +
    'Quando o documento for um boleto bancario de cobranca, retorne tipoDocumento "boleto":\n' +
    '{\n' +
    '  "tipoDocumento": "boleto",\n' +
    '  "chave_acesso": "",\n' +
    '  "numero_nf": "Numero do documento ou nosso numero se presente, senao vazio",\n' +
    '  "serie": "",\n' +
    '  "data_emissao": "Data do documento/processamento ou primeiro dia do mes da competencia AAAA-MM-01",\n' +
    '  "natureza_operacao": "Boleto Bancario",\n' +
    '  "emitente_cnpj": "CNPJ do beneficiario/emissor (apenas digitos numericos) ou vazio",\n' +
    '  "emitente_nome": "Nome do beneficiario/emissor conforme impresso no boleto",\n' +
    '  "fornecedor_id": null,\n' +
    '  "destinatario_cnpj": "CNPJ do pagador se houver (apenas digitos) ou vazio",\n' +
    '  "destinatario_nome": "Nome do pagador se houver ou vazio",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "Nosso numero ou vazio",\n' +
    '      "descricao": "Boleto",\n' +
    '      "ncm": "",\n' +
    '      "quantidade": 1,\n' +
    '      "unidade": "UN",\n' +
    '      "valor_unitario": [VALOR DO BOLETO],\n' +
    '      "valor_total": [VALOR DO BOLETO]\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": [VALOR DO BOLETO],\n' +
    '  "vencimento": "Data de vencimento AAAA-MM-DD ou null",\n' +
    '  "parcelas": [],\n' +
    '  "pagamento_codigo": null,\n' +
    '  "pagamento_nome_sugerido": null,\n' +
    '  "pagamento_valor": null,\n' +
    '  "codigo_barras": "Linha digitavel (apenas digitos numericos, sem pontos ou espacos)",\n' +
    '  "informacoes_complementares": "Instrucoes ou dados adicionais do boleto ou null"\n' +
    '}\n\n' +
    '7. CASO 7: CUPOM FISCAL / NFC-e / FOTO DE RECIBO (PDF ou imagem de foto).\n' +
    'Quando o documento for um cupom fiscal, NFC-e, SAT, recibo comercial de compra ou foto de cupom fiscal de despesa, retorne tipoDocumento "cupom".\n' +
    'Retorne exatamente UM item com numero_item 1, quantidade 1, unidade "UN", valor_unitario e valor_total iguais ao total do documento, e descricao descritiva (ex: "Cupom Fiscal"):\n' +
    '{\n' +
    '  "tipoDocumento": "cupom",\n' +
    '  "chave_acesso": "Chave de acesso de 44 digitos se for NFC-e/SAT ou string vazia",\n' +
    '  "numero_nf": "Numero do cupom/extrato ou COO/CCF se houver",\n' +
    '  "serie": "Serie do equipamento/cupom ou vazio",\n' +
    '  "data_emissao": "Data de emissao AAAA-MM-DD",\n' +
    '  "natureza_operacao": "Cupom Fiscal",\n' +
    '  "emitente_cnpj": "CNPJ do estabelecimento emitente (apenas digitos numericos)",\n' +
    '  "emitente_nome": "Razao social ou nome fantasia do estabelecimento",\n' +
    '  "fornecedor_id": null,\n' +
    '  "destinatario_cnpj": "",\n' +
    '  "destinatario_nome": "",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "",\n' +
    '      "descricao": "Cupom Fiscal",\n' +
    '      "ncm": "",\n' +
    '      "quantidade": 1,\n' +
    '      "unidade": "UN",\n' +
    '      "valor_unitario": [VALOR TOTAL DO CUPOM],\n' +
    '      "valor_total": [VALOR TOTAL DO CUPOM]\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": [VALOR TOTAL DO CUPOM],\n' +
    '  "vencimento": "Data de emissao/vencimento AAAA-MM-DD ou null",\n' +
    '  "parcelas": [],\n' +
    '  "pagamento_codigo": null,\n' +
    '  "pagamento_nome_sugerido": null,\n' +
    '  "pagamento_valor": null,\n' +
    '  "codigo_barras": "",\n' +
    '  "informacoes_complementares": "Dados adicionais do cupom fiscal ou null"\n' +
    '}\n\n' +
    '8. CASO 8: OUTRO DOCUMENTO DE DESPESA IDENTIFICAVEL.\n' +
    'Qualquer outro documento de despesa identificavel com favorecido e valor claros (taxas, recibos diversos, comprovantes de despesa).\n' +
    'Retorne tipoDocumento "outro" com exatamente UM item:\n' +
    '{\n' +
    '  "tipoDocumento": "outro",\n' +
    '  "chave_acesso": "",\n' +
    '  "numero_nf": "Numero do documento se houver",\n' +
    '  "serie": "",\n' +
    '  "data_emissao": "Competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao AAAA-MM-DD",\n' +
    '  "natureza_operacao": "Descricao da despesa",\n' +
    '  "emitente_cnpj": "CNPJ do emitente/favorecido (apenas digitos numericos) ou vazio",\n' +
    '  "emitente_nome": "Nome ou razao social do emitente/favorecido",\n' +
    '  "fornecedor_id": null,\n' +
    '  "destinatario_cnpj": "",\n' +
    '  "destinatario_nome": "",\n' +
    '  "itens": [\n' +
    '    {\n' +
    '      "numero_item": 1,\n' +
    '      "codigo_produto": "",\n' +
    '      "descricao": "Descricao da despesa",\n' +
    '      "ncm": "",\n' +
    '      "quantidade": 1,\n' +
    '      "unidade": "UN",\n' +
    '      "valor_unitario": [VALOR TOTAL],\n' +
    '      "valor_total": [VALOR TOTAL]\n' +
    '    }\n' +
    '  ],\n' +
    '  "valor_total_nf": [VALOR TOTAL],\n' +
    '  "vencimento": "Data de vencimento AAAA-MM-DD ou null",\n' +
    '  "parcelas": [],\n' +
    '  "pagamento_codigo": null,\n' +
    '  "pagamento_nome_sugerido": null,\n' +
    '  "pagamento_valor": null,\n' +
    '  "codigo_barras": "Linha digitavel ou codigo de barras se houver ou string vazia",\n' +
    '  "informacoes_complementares": "Dados adicionais do documento ou null"\n' +
    '}\n\n' +
    'Regras para o campo codigo_barras:\n' +
    '- Quando o documento contiver linha digitavel ou codigo de barras (como boletos bancarios), extraia obrigatoriamente a linha digitavel e retorne em codigo_barras contendo APENAS digitos numericos (0-9), removendo pontos, espacos e quaisquer outros separadores (exemplo: "34191.09008 23215.010192 19933.100000 1 15860000027100" torna-se "34191090082321501019219933100000115860000027100").\n' +
    '- Se o documento contiver duas ocorrencias da linha digitavel, retorne os digitos uma unica vez.\n' +
    '- Quando nao possuir linha digitavel legivel, retorne codigo_barras como string vazia "".\n' +
    '- Limite maximo de 60 caracteres numericos para codigo_barras.\n\n' +
    '9. CASO 9: NAO RECONHECIDO.\n' +
    'Se o arquivo nao for um documento de despesa brasileiro reconhecivel, retorne estritamente:\n' +
    '{\n' +
    '  "tipoDocumento": "nao_reconhecido"\n' +
    '}\n\n' +
    'Regras gerais obrigatorias:\n' +
    '- MESMO conjunto de chaves de envelope para todos os documentos reconhecidos.\n' +
    '- Para os tipos guia (darf, inss, iss), boleto e cupom: retorne exatamente UM item com numero_item 1, quantidade 1, unidade "UN", valor_unitario igual ao total do documento, valor_total igual ao total do documento, e descricao descritiva.\n' +
    '- data_emissao: use a competencia convertida para o primeiro dia do mes AAAA-MM-01 quando presente, senao a data de emissao.\n' +
    '- vencimento: AAAA-MM-DD ou null quando ausente.\n' +
    '- fornecedor_id: null por padrao (apenas match exato e unico de CNPJ no backend; NUNCA auto-criar fornecedor para tipos nao-nfe).\n' +
    '- parcelas: array vazio [] e campos de pagamento null para tipos de linha unica.\n' +
    '- Retorne APENAS o objeto JSON estrito, sem markdown, sem blocos ```json, sem texto antes ou depois.\n' +
    '- Todos os valores numericos devem usar ponto decimal, sem simbolos de moeda.\n' +
    "- When the uploaded document matches the layout or origin of one of the validated examples below, extract following that example's structure and field rules; the example is authoritative for the recurring document layout but the values must be read from the current document."

  function buildPromptWithDynamicExamples(basePromptText) {
    try {
      const records = $app.findRecordsByFilter(
        'modelos_importacao',
        'validado = true',
        '-updated',
        5,
        0,
      )
      if (!records || records.length === 0) {
        return basePromptText
      }
      let section = '\n\nEXEMPLOS DE EXTRACOES CORRETAS VALIDADAS (para documentos recorrentes):\n'
      for (let i = 0; i < records.length; i++) {
        const r = records[i]
        const tipo = String(r.getString('tipo_documento') || '')
        const chave = String(r.getString('chave_emitente') || '')
        const env = r.get('envelope_json') || {}
        section +=
          '\n--- Exemplo ' +
          (i + 1) +
          ' (tipo: ' +
          tipo +
          (chave ? ', chave_emitente: ' + chave : '') +
          ') ---\n' +
          JSON.stringify(env) +
          '\n'
      }
      return basePromptText + section
    } catch (errEx) {
      console.warn('[nfe-pdf-import] Falha ao carregar exemplos validados para o prompt:', errEx)
      return basePromptText
    }
  }

  const finalPromptText = buildPromptWithDynamicExamples(promptText)

  const requestPayload = {
    contents: [
      {
        parts: [
          { text: finalPromptText },
          {
            inline_data: {
              mime_type: fileMimeType,
              data: cleanBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
    },
  }

  const geminiBody = JSON.stringify(requestPayload)

  let geminiRes
  try {
    geminiRes = $http.send({
      url: geminiUrl,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: geminiBody,
      timeout: 30,
    })
  } catch (fetchErr) {
    console.error('[nfe-pdf-import] Falha de conexao com Gemini:', fetchErr)
    const fetchErrMsg = String((fetchErr && (fetchErr.message || fetchErr)) || '').toLowerCase()
    const isTimeoutOrConn =
      fetchErrMsg.includes('deadline exceeded') ||
      fetchErrMsg.includes('timeout') ||
      fetchErrMsg.includes('connection')
    // Falha de conexão é do serviço, nunca do arquivo (Fábio, 18/12/2026).
    void isTimeoutOrConn
    const msgErro =
      'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', msgErro)
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  if (geminiRes && (geminiRes.statusCode === 503 || geminiRes.statusCode === 504)) {
    try {
      geminiRes = $http.send({
        url: geminiUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: geminiBody,
        timeout: 30,
      })
    } catch (retryErr) {
      console.error('[nfe-pdf-import] Falha no retry da API Gemini:', retryErr)
      const retryErrMsg = String((retryErr && (retryErr.message || retryErr)) || '').toLowerCase()
      const isTimeoutOrConn =
        retryErrMsg.includes('deadline exceeded') ||
        retryErrMsg.includes('timeout') ||
        retryErrMsg.includes('connection')
      // Falha de conexão é do serviço, nunca do arquivo (Fábio, 18/12/2026).
      void isTimeoutOrConn
      const msgErro =
        'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', msgErro)
        $app.save(jobRecord)
      } catch (_) {}
      return e.json(200, { processed: true, status: 'error', jobId: jobId })
    }
  }

  const geminiStatus = geminiRes ? geminiRes.statusCode || geminiRes.status || 0 : 0
  if (geminiStatus !== 200) {
    const errText =
      (geminiRes &&
        (geminiRes.raw || (typeof geminiRes.body === 'string' ? geminiRes.body : ''))) ||
      ''
    console.error('[nfe-pdf-import] Gemini retornou status', geminiStatus, 'body:', errText)
    const errTextLower = errText.toLowerCase()
    const isQuotaOrLimit =
      geminiStatus === 429 ||
      errTextLower.includes('quota') ||
      errTextLower.includes('exceeded your current quota') ||
      errTextLower.includes('resource_exhausted')
    const isServiceUnavailable =
      geminiStatus === 503 ||
      geminiStatus === 504 ||
      errTextLower.includes('deadline exceeded') ||
      errTextLower.includes('timeout')
    const msgErro =
      geminiStatus === 401 || geminiStatus === 403
        ? 'Importação de PDF indisponível: o serviço de leitura não está configurado. Avise o administrador.'
        : isQuotaOrLimit || isServiceUnavailable
          ? 'Serviço de leitura de documentos temporariamente indisponível. Tente novamente em alguns instantes.'
          : 'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', msgErro)
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  let resJson
  try {
    if (geminiRes && geminiRes.json && typeof geminiRes.json === 'object') {
      resJson = geminiRes.json
    } else {
      const bodyText =
        (geminiRes &&
          (geminiRes.raw || (typeof geminiRes.body === 'string' ? geminiRes.body : ''))) ||
        ''
      resJson = JSON.parse(bodyText)
    }
  } catch (parseResErr) {
    console.error('[nfe-pdf-import] Erro ao parsear JSON da resposta do Gemini:', parseResErr)
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  if (
    !resJson ||
    !Array.isArray(resJson.candidates) ||
    resJson.candidates.length === 0 ||
    !resJson.candidates[0] ||
    !resJson.candidates[0].content ||
    !Array.isArray(resJson.candidates[0].content.parts) ||
    resJson.candidates[0].content.parts.length === 0 ||
    !resJson.candidates[0].content.parts[0] ||
    typeof resJson.candidates[0].content.parts[0].text !== 'string'
  ) {
    console.error('[nfe-pdf-import] Resposta do Gemini sem texto valido')
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  let rawText = resJson.candidates[0].content.parts[0].text.trim()
  if (rawText.startsWith('```')) {
    rawText = rawText.replace(/^```[a-zA-Z]*\n?/, '')
    rawText = rawText.replace(/\n?```$/, '').trim()
  }

  let extracted
  try {
    extracted = JSON.parse(rawText)
  } catch (jsonErr) {
    const firstBrace = rawText.indexOf('{')
    const lastBrace = rawText.lastIndexOf('}')
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        extracted = JSON.parse(rawText.substring(firstBrace, lastBrace + 1))
      } catch (innerJsonErr) {
        console.error(
          '[nfe-pdf-import] Falha ao extrair JSON:',
          innerJsonErr || jsonErr,
          'texto:',
          rawText,
        )
        try {
          jobRecord.set('status', 'error')
          jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
          $app.save(jobRecord)
        } catch (__) {}
        return e.json(200, { processed: true, status: 'error', jobId: jobId })
      }
    } else {
      console.error('[nfe-pdf-import] Nao encontrou chaves JSON:', jsonErr, 'texto:', rawText)
      try {
        jobRecord.set('status', 'error')
        jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
        $app.save(jobRecord)
      } catch (__) {}
      return e.json(200, { processed: true, status: 'error', jobId: jobId })
    }
  }

  if (!extracted || typeof extracted !== 'object') {
    console.error('[nfe-pdf-import] Objeto extraido do Gemini ausente ou invalido:', extracted)
    try {
      jobRecord.set('status', 'error')
      jobRecord.set('erro', 'Não foi possível ler o PDF. Tente novamente.')
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  const tipoDocumentoRaw = String(extracted.tipoDocumento || '')
    .trim()
    .toLowerCase()

  if (tipoDocumentoRaw === 'nao_reconhecido') {
    try {
      jobRecord.set('status', 'error')
      jobRecord.set(
        'erro',
        'Documento não reconhecido. Envie em PDF legível uma DANFE, boleto ou guia (DAS, DARF, FGTS).',
      )
      $app.save(jobRecord)
    } catch (_) {}
    return e.json(200, { processed: true, status: 'error', jobId: jobId })
  }

  function mergeEnvelopesSafe(previousEnv, newEnv) {
    if (!previousEnv || typeof previousEnv !== 'object') return newEnv
    if (!newEnv || typeof newEnv !== 'object') return previousEnv

    const merged = JSON.parse(JSON.stringify(previousEnv))

    const scalarFields = [
      'chave_acesso',
      'numero_nf',
      'serie',
      'data_emissao',
      'natureza_operacao',
      'emitente_cnpj',
      'emitente_nome',
      'destinatario_cnpj',
      'destinatario_nome',
      'vencimento',
      'codigo_barras',
      'pagamento_codigo',
      'pagamento_nome_sugerido',
      'informacoes_complementares',
      'tipoConsumo',
    ]

    for (let s = 0; s < scalarFields.length; s++) {
      const k = scalarFields[s]
      const newVal = newEnv[k]
      if (newVal !== undefined && newVal !== null && String(newVal).trim() !== '') {
        merged[k] = newVal
      }
    }

    if (
      newEnv.tipoDocumento &&
      newEnv.tipoDocumento !== 'outro' &&
      newEnv.tipoDocumento !== 'nao_reconhecido'
    ) {
      merged.tipoDocumento = newEnv.tipoDocumento
    } else if (!merged.tipoDocumento) {
      merged.tipoDocumento = newEnv.tipoDocumento || 'outro'
    }

    if (newEnv.fornecedor_id) {
      merged.fornecedor_id = newEnv.fornecedor_id
    }

    const newValorNf =
      typeof newEnv.valor_total_nf === 'number'
        ? newEnv.valor_total_nf
        : parseFloat(String(newEnv.valor_total_nf || '0').replace(',', '.')) || 0
    const prevValorNf =
      typeof previousEnv.valor_total_nf === 'number'
        ? previousEnv.valor_total_nf
        : parseFloat(String(previousEnv.valor_total_nf || '0').replace(',', '.')) || 0
    if (newValorNf > 0) {
      merged.valor_total_nf = newValorNf
    } else if (prevValorNf > 0) {
      merged.valor_total_nf = prevValorNf
    }

    const prevItens = Array.isArray(previousEnv.itens) ? previousEnv.itens : []
    const newItens = Array.isArray(newEnv.itens) ? newEnv.itens : []
    const prevHasValuableItens =
      prevItens.length > 0 &&
      prevItens.some(function (it) {
        return (
          (typeof it.valor_total === 'number' && it.valor_total > 0) ||
          (typeof it.valor_unitario === 'number' && it.valor_unitario > 0)
        )
      })
    const newHasValuableItens =
      newItens.length > 0 &&
      newItens.some(function (it) {
        return (
          (typeof it.valor_total === 'number' && it.valor_total > 0) ||
          (typeof it.valor_unitario === 'number' && it.valor_unitario > 0)
        )
      })

    if (newHasValuableItens) {
      merged.itens = newItens
    } else if (prevHasValuableItens) {
      merged.itens = prevItens
    } else if (newItens.length > 0) {
      merged.itens = newItens
    }

    if (Array.isArray(newEnv.parcelas) && newEnv.parcelas.length > 0) {
      merged.parcelas = newEnv.parcelas
    }

    if (typeof newEnv.pagamento_valor === 'number' && newEnv.pagamento_valor > 0) {
      merged.pagamento_valor = newEnv.pagamento_valor
    }

    return merged
  }

  function saveModelCache(hashDoc, tipoDocVal, envelopeObj, emitenteChave) {
    if (!hashDoc || !envelopeObj || typeof envelopeObj !== 'object') return
    try {
      let existingRec = null
      try {
        existingRec = $app.findFirstRecordByData('modelos_importacao', 'hash_documento', hashDoc)
      } catch (_) {
        existingRec = null
      }

      if (existingRec) {
        existingRec.set('envelope_json', envelopeObj)
        existingRec.set('tipo_documento', tipoDocVal || 'outro')
        if (emitenteChave) {
          existingRec.set('chave_emitente', emitenteChave)
        }
        existingRec.set('validado', true)
        const curUso = existingRec.getInt('uso_count') || 0
        existingRec.set('uso_count', curUso + 1)
        $app.save(existingRec)
      } else {
        const colModelos = $app.findCollectionByNameOrId('modelos_importacao')
        const newRec = new Record(colModelos)
        newRec.set('hash_documento', hashDoc)
        newRec.set('tipo_documento', tipoDocVal || 'outro')
        if (emitenteChave) {
          newRec.set('chave_emitente', emitenteChave)
        }
        newRec.set('envelope_json', envelopeObj)
        newRec.set('validado', true)
        newRec.set('uso_count', 1)
        $app.save(newRec)
      }
      console.log(
        '[nfe-pdf-import] [trigger] [cache] Cache atualizado em modelos_importacao para hash:',
        hashDoc,
      )
    } catch (cacheErr) {
      console.warn(
        '[nfe-pdf-import] [trigger] [cache] Falha silenciosa ao atualizar cache de modelos:',
        cacheErr,
      )
    }
  }

  function saveModelCacheProcess(hashDoc, tipoDocVal, envelopeObj, emitenteChave) {
    return saveModelCache(hashDoc, tipoDocVal, envelopeObj, emitenteChave)
  }
  if (tipoDocumentoRaw === 'fgts') {
    const empregadorNome = String(extracted.empregador_nome || extracted.emitente_nome || '').trim()
    let empregadorCnpjClean = String(
      extracted.empregador_cnpj || extracted.emitente_cnpj || '',
    ).replace(/\D/g, '')
    if (empregadorCnpjClean.length > 14) {
      empregadorCnpjClean = empregadorCnpjClean.substring(0, 14)
    } else if (empregadorCnpjClean.length > 0 && empregadorCnpjClean.length < 14) {
      empregadorCnpjClean = empregadorCnpjClean.padStart(14, '0')
    }

    const codigoPagamento = String(extracted.codigo_pagamento || extracted.numero_nf || '').trim()
    const competencia = String(extracted.competencia || '').trim()
    const vencimentoFgts = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null

    const valorTotalNum =
      typeof extracted.valor_total === 'number'
        ? extracted.valor_total
        : typeof extracted.valor_total_nf === 'number'
          ? extracted.valor_total_nf
          : parseFloat(
              String(extracted.valor_total || extracted.valor_total_nf || '0').replace(',', '.'),
            ) || 0

    let dataEmissaoFgts = ''
    if (competencia && /^\d{2}\/\d{4}$/.test(competencia)) {
      const parts = competencia.split('/')
      dataEmissaoFgts = parts[1] + '-' + parts[0] + '-01'
    } else if (competencia && /^\d{4}-\d{2}/.test(competencia)) {
      dataEmissaoFgts = competencia.slice(0, 7) + '-01'
    } else if (vencimentoFgts) {
      dataEmissaoFgts = vencimentoFgts.slice(0, 7) + '-01'
    }

    let fornecedorIdFgts = null
    if (empregadorCnpjClean) {
      try {
        const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
        const matches = []
        for (let f = 0; f < todosFornecedores.length; f++) {
          const fRec = todosFornecedores[f]
          const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
          if (fCnpj === empregadorCnpjClean) {
            matches.push(fRec)
          }
        }
        if (matches.length === 1) {
          fornecedorIdFgts = matches[0].id
        }
      } catch (errFornecedoresFgts) {
        console.error('[nfe-pdf-import] Erro ao buscar fornecedor para FGTS:', errFornecedoresFgts)
      }
    }

    const descItem = competencia ? 'FGTS - Competencia ' + competencia : 'FGTS'
    const itemUnico = {
      numero_item: 1,
      codigo_produto: codigoPagamento,
      descricao: descItem,
      ncm: '',
      quantidade: 1,
      unidade: 'UN',
      valor_unitario: valorTotalNum,
      valor_total: valorTotalNum,
    }

    const infoComplementarFgts =
      [
        competencia ? 'Competencia: ' + competencia : '',
        codigoPagamento ? 'Codigo de Pagamento: ' + codigoPagamento : '',
        empregadorNome ? 'Empregador: ' + empregadorNome : '',
      ]
        .filter(Boolean)
        .join(' | ') || null

    const fgtsResult = {
      tipoDocumento: 'fgts',
      chave_acesso: '',
      numero_nf: codigoPagamento,
      serie: '',
      data_emissao: dataEmissaoFgts,
      natureza_operacao: 'Recolhimento de FGTS',
      emitente_cnpj: empregadorCnpjClean,
      emitente_nome: empregadorNome,
      fornecedor_id: fornecedorIdFgts,
      destinatario_cnpj: '',
      destinatario_nome: '',
      itens: [itemUnico],
      valor_total_nf: valorTotalNum,
      vencimento: vencimentoFgts,
      parcelas: [],
      pagamento_codigo: null,
      pagamento_nome_sugerido: null,
      pagamento_valor: null,
      informacoes_complementares: infoComplementarFgts,
      hash_documento: docHash,
      texto_extraido: textoExtraido,
    }

    try {
      const finalFgtsResult = previousValidEnvelope
        ? mergeEnvelopesSafe(previousValidEnvelope, fgtsResult)
        : fgtsResult
      saveModelCache(docHash, 'fgts', finalFgtsResult, empregadorCnpjClean)
      jobRecord.set('status', 'done')
      jobRecord.set('result', finalFgtsResult)
      jobRecord.set('erro', '')
      $app.save(jobRecord)
      console.log('[nfe-pdf-import] Job de FGTS concluido com sucesso:', jobId)
      return e.json(200, { processed: true, status: 'done', jobId: jobId, result: finalFgtsResult })
    } catch (saveErr) {
      console.error('[nfe-pdf-import] Erro ao salvar resultado de FGTS:', saveErr)
      return e.json(200, { processed: true, status: 'done', jobId: jobId, result: fgtsResult })
    }
  }

  if (tipoDocumentoRaw === 'consumo') {
    const fornecedorNome = String(extracted.fornecedor || extracted.emitente_nome || '').trim()
    let cnpjEmitenteClean = String(extracted.cnpjEmitente || extracted.emitente_cnpj || '').replace(
      /\D/g,
      '',
    )
    if (cnpjEmitenteClean.length > 14) {
      cnpjEmitenteClean = cnpjEmitenteClean.substring(0, 14)
    } else if (cnpjEmitenteClean.length > 0 && cnpjEmitenteClean.length < 14) {
      cnpjEmitenteClean = cnpjEmitenteClean.padStart(14, '0')
    }

    let destCnpjClean = String(
      extracted.destinatario_cnpj || extracted.consumidor_cnpj || extracted.cnpjDestinatario || '',
    ).replace(/\D/g, '')
    if (destCnpjClean.length > 14) {
      destCnpjClean = destCnpjClean.substring(0, 14)
    } else if (destCnpjClean.length > 11 && destCnpjClean.length < 14) {
      destCnpjClean = destCnpjClean.padStart(14, '0')
    }
    const destNomeConsumo = String(
      extracted.destinatario_nome || extracted.consumidor_nome || extracted.nomeDestinatario || '',
    ).trim()

    const numeroFatura = String(extracted.numeroFatura || extracted.numero_nf || '').trim()
    const competencia = String(extracted.competencia || '').trim()
    const vencimentoConsumo = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : ''
    const descricaoServico = String(
      extracted.descricaoServico || extracted.natureza_operacao || '',
    ).trim()
    const linhaOuConta = String(extracted.linhaOuConta || '')
      .replace(/\D/g, '')
      .trim()

    let tipoConsumo = String(extracted.tipoConsumo || '')
      .trim()
      .toLowerCase()
    const tiposValidos = ['telefonia', 'internet', 'energia', 'agua', 'outro']
    if (!tiposValidos.includes(tipoConsumo)) {
      tipoConsumo = 'outro'
    }

    const valorTotalNum =
      typeof extracted.valorTotal === 'number'
        ? extracted.valorTotal
        : typeof extracted.valor_total_nf === 'number'
          ? extracted.valor_total_nf
          : parseFloat(
              String(extracted.valorTotal || extracted.valor_total_nf || '0').replace(',', '.'),
            ) || 0

    let dataReferencia = ''
    if (competencia && /^\d{2}\/\d{4}$/.test(competencia)) {
      const parts = competencia.split('/')
      dataReferencia = parts[1] + '-' + parts[0] + '-01'
    } else if (vencimentoConsumo) {
      dataReferencia = vencimentoConsumo
    }

    const itemDescricao = descricaoServico || fornecedorNome || 'Conta de Consumo'

    let fornecedorIdConsumo = null
    if (cnpjEmitenteClean) {
      try {
        const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
        const matches = []
        for (let f = 0; f < todosFornecedores.length; f++) {
          const fRec = todosFornecedores[f]
          const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
          if (fCnpj === cnpjEmitenteClean) {
            matches.push(fRec)
          }
        }
        if (matches.length === 1) {
          fornecedorIdConsumo = matches[0].id
        }
      } catch (errFornecedoresConsumo) {
        console.error(
          '[nfe-pdf-import] Erro ao buscar fornecedor para conta de consumo:',
          errFornecedoresConsumo,
        )
      }
    }

    const infoComplementarConsumo =
      [
        competencia ? 'Competencia: ' + competencia : '',
        linhaOuConta ? 'Conta/Linha: ' + linhaOuConta : '',
        descricaoServico ? 'Servico: ' + descricaoServico : '',
        destNomeConsumo ? 'Consumidor: ' + destNomeConsumo : '',
      ]
        .filter(Boolean)
        .join(' | ') || null

    let codigoBarrasConsumo = String(extracted.codigo_barras || '').replace(/\D/g, '')
    if (!codigoBarrasConsumo && textoExtraido) {
      codigoBarrasConsumo = extractDeterministicBarcode(textoExtraido)
    }
    if (codigoBarrasConsumo.length > 60) {
      codigoBarrasConsumo = codigoBarrasConsumo.substring(0, 60)
    }

    const itemUnico = {
      numero_item: 1,
      codigo_produto: linhaOuConta || numeroFatura || '',
      descricao: itemDescricao,
      ncm: '',
      quantidade: 1,
      unidade: 'UN',
      valor_unitario: valorTotalNum,
      valor_total: valorTotalNum,
    }

    const consumoResult = {
      tipoDocumento: 'consumo',
      tipoConsumo: tipoConsumo,
      chave_acesso: '',
      numero_nf: numeroFatura,
      serie: '',
      data_emissao: dataReferencia,
      natureza_operacao: descricaoServico || 'Prestacao de Servicos Continuos / Consumo',
      emitente_cnpj: cnpjEmitenteClean,
      emitente_nome: fornecedorNome,
      fornecedor_id: fornecedorIdConsumo,
      destinatario_cnpj: destCnpjClean,
      destinatario_nome: destNomeConsumo,
      codigo_barras: codigoBarrasConsumo,
      itens: [itemUnico],
      valor_total_nf: valorTotalNum,
      vencimento: vencimentoConsumo || null,
      parcelas: [],
      pagamento_codigo: null,
      pagamento_nome_sugerido: null,
      pagamento_valor: null,
      informacoes_complementares: infoComplementarConsumo,
      hash_documento: docHash,
      texto_extraido: textoExtraido,
    }

    try {
      const finalConsumoResult = previousValidEnvelope
        ? mergeEnvelopesSafe(previousValidEnvelope, consumoResult)
        : consumoResult
      saveModelCache(
        docHash,
        'consumo',
        finalConsumoResult,
        finalConsumoResult.emitente_cnpj || cnpjEmitenteClean,
      )
      jobRecord.set('status', 'done')
      jobRecord.set('result', finalConsumoResult)
      jobRecord.set('erro', '')
      $app.save(jobRecord)
      console.log('[nfe-pdf-import] Job de consumo concluido com sucesso:', jobId)
      return e.json(200, {
        processed: true,
        status: 'done',
        jobId: jobId,
        result: finalConsumoResult,
      })
    } catch (saveErr) {
      console.error('[nfe-pdf-import] Erro ao salvar resultado de consumo:', saveErr)
      return e.json(200, { processed: true, status: 'done', jobId: jobId, result: consumoResult })
    }
  }

  // Demais despesas / guias / boletos / tributos (tipoDocumento != 'nfe')
  if (tipoDocumentoRaw !== 'nfe') {
    const emitNomeGen = String(extracted.emitente_nome || '').trim()
    let emitCnpjCleanGen = String(extracted.emitente_cnpj || '').replace(/\D/g, '')
    if (emitCnpjCleanGen.length > 14) {
      emitCnpjCleanGen = emitCnpjCleanGen.substring(0, 14)
    } else if (emitCnpjCleanGen.length > 0 && emitCnpjCleanGen.length < 14) {
      emitCnpjCleanGen = emitCnpjCleanGen.padStart(14, '0')
    }

    const numeroDocGen = String(extracted.numero_nf || '').trim()
    const vencimentoGen = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null
    let dataEmissaoGen = extracted.data_emissao ? String(extracted.data_emissao).slice(0, 10) : ''

    const valorTotalNumGen =
      typeof extracted.valor_total_nf === 'number'
        ? extracted.valor_total_nf
        : typeof extracted.valor_total === 'number'
          ? extracted.valor_total
          : parseFloat(
              String(extracted.valor_total_nf || extracted.valor_total || '0').replace(',', '.'),
            ) || 0

    let fornecedorIdGen = null
    if (emitCnpjCleanGen) {
      try {
        const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
        const matches = []
        for (let f = 0; f < todosFornecedores.length; f++) {
          const fRec = todosFornecedores[f]
          const fCnpj = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
          if (fCnpj === emitCnpjCleanGen) {
            matches.push(fRec)
          }
        }
        if (matches.length === 1) {
          fornecedorIdGen = matches[0].id
        }
      } catch (errFornecedoresGen) {
        console.error(
          '[nfe-pdf-import] Erro ao buscar fornecedor para documento generalizado:',
          errFornecedoresGen,
        )
      }
    }

    const rawItensGen =
      Array.isArray(extracted.itens) && extracted.itens.length > 0 ? extracted.itens : null
    let itensGen = []
    if (rawItensGen) {
      for (let i = 0; i < rawItensGen.length; i++) {
        const it = rawItensGen[i] || {}
        const nItem = typeof it.numero_item === 'number' ? it.numero_item : i + 1
        const q =
          typeof it.quantidade === 'number'
            ? it.quantidade
            : parseFloat(String(it.quantidade || '1').replace(',', '.')) || 1
        const vu =
          typeof it.valor_unitario === 'number'
            ? it.valor_unitario
            : parseFloat(String(it.valor_unitario || '0').replace(',', '.')) || valorTotalNumGen
        const vt =
          typeof it.valor_total === 'number'
            ? it.valor_total
            : parseFloat(String(it.valor_total || '0').replace(',', '.')) || q * vu
        itensGen.push({
          numero_item: nItem,
          codigo_produto: String(it.codigo_produto || '').trim(),
          descricao: String(it.descricao || tipoDocumentoRaw.toUpperCase()).trim(),
          ncm: String(it.ncm || '').trim(),
          quantidade: q,
          unidade: String(it.unidade || 'UN').trim() || 'UN',
          valor_unitario: vu,
          valor_total: vt,
        })
      }
    } else {
      itensGen = [
        {
          numero_item: 1,
          codigo_produto: numeroDocGen,
          descricao: tipoDocumentoRaw.toUpperCase(),
          ncm: '',
          quantidade: 1,
          unidade: 'UN',
          valor_unitario: valorTotalNumGen,
          valor_total: valorTotalNumGen,
        },
      ]
    }

    const infoComplGen = extracted.informacoes_complementares
      ? String(extracted.informacoes_complementares).trim()
      : null

    let codigoBarrasGen = String(extracted.codigo_barras || '').replace(/\D/g, '')
    if (codigoBarrasGen.length > 60) {
      codigoBarrasGen = codigoBarrasGen.substring(0, 60)
    }

    const genResult = {
      tipoDocumento: tipoDocumentoRaw,
      chave_acesso: '',
      numero_nf: numeroDocGen,
      serie: String(extracted.serie || '').trim(),
      data_emissao: dataEmissaoGen,
      natureza_operacao: String(
        extracted.natureza_operacao || tipoDocumentoRaw.toUpperCase(),
      ).trim(),
      emitente_cnpj: emitCnpjCleanGen,
      emitente_nome: emitNomeGen,
      fornecedor_id: fornecedorIdGen,
      destinatario_cnpj: String(extracted.destinatario_cnpj || '').replace(/\D/g, ''),
      destinatario_nome: String(extracted.destinatario_nome || '').trim(),
      codigo_barras: codigoBarrasGen,
      itens: itensGen,
      valor_total_nf: valorTotalNumGen,
      vencimento: vencimentoGen,
      parcelas: Array.isArray(extracted.parcelas) ? extracted.parcelas : [],
      pagamento_codigo: null,
      pagamento_nome_sugerido: null,
      pagamento_valor: null,
      informacoes_complementares: infoComplGen,
      hash_documento: docHash,
      texto_extraido: textoExtraido,
    }

    try {
      const finalGenResult = previousValidEnvelope
        ? mergeEnvelopesSafe(previousValidEnvelope, genResult)
        : genResult
      saveModelCache(
        docHash,
        finalGenResult.tipoDocumento || tipoDocumentoRaw,
        finalGenResult,
        finalGenResult.emitente_cnpj || emitCnpjCleanGen,
      )
      jobRecord.set('status', 'done')
      jobRecord.set('result', finalGenResult)
      jobRecord.set('erro', '')
      $app.save(jobRecord)
      console.log(
        '[nfe-pdf-import] Job de documento generalizado concluido:',
        jobId,
        tipoDocumentoRaw,
      )
      return e.json(200, { processed: true, status: 'done', jobId: jobId, result: finalGenResult })
    } catch (saveErr) {
      console.error('[nfe-pdf-import] Erro ao salvar resultado generalizado:', saveErr)
      try {
        const fallbackGen = previousValidEnvelope
          ? mergeEnvelopesSafe(previousValidEnvelope, genResult)
          : genResult
        jobRecord.set('status', 'done')
        jobRecord.set('result', fallbackGen)
        jobRecord.set('erro', '')
        $app.save(jobRecord)
        return e.json(200, { processed: true, status: 'done', jobId: jobId, result: fallbackGen })
      } catch (_) {
        return e.json(200, { processed: true, status: 'done', jobId: jobId, result: genResult })
      }
    }
  }

  // DANFE / NF-e
  let chaveAcesso = String(extracted.chave_acesso || '').replace(/\D/g, '')
  if (chaveAcesso.length > 44) {
    chaveAcesso = chaveAcesso.substring(0, 44)
  }

  const numeroNf = String(extracted.numero_nf || '').trim()
  const serie = String(extracted.serie || '').trim()
  const dataEmissao = extracted.data_emissao ? String(extracted.data_emissao).slice(0, 10) : ''
  const naturezOperacao = String(extracted.natureza_operacao || '').trim()
  const emitenteCnpj = String(extracted.emitente_cnpj || '').trim()
  const emitenteNome = String(extracted.emitente_nome || '').trim()
  const destinatarioCnpj = String(extracted.destinatario_cnpj || '').trim()
  const destinatarioNome = String(extracted.destinatario_nome || '').trim()

  const rawItens = Array.isArray(extracted.itens) ? extracted.itens : []
  const itens = []
  for (let i = 0; i < rawItens.length; i++) {
    const it = rawItens[i] || {}
    const numeroItem = typeof it.numero_item === 'number' ? it.numero_item : i + 1
    const codigoProduto = String(it.codigo_produto || '').trim()
    const descricao = String(it.descricao || '').trim()
    const ncm = String(it.ncm || '').trim()
    const quantidade =
      typeof it.quantidade === 'number'
        ? it.quantidade
        : parseFloat(String(it.quantidade || '0').replace(',', '.')) || 0
    const unidade = String(it.unidade || '').trim()
    const valorUnitario =
      typeof it.valor_unitario === 'number'
        ? it.valor_unitario
        : parseFloat(String(it.valor_unitario || '0').replace(',', '.')) || 0
    const valorTotal =
      typeof it.valor_total === 'number'
        ? it.valor_total
        : parseFloat(String(it.valor_total || '0').replace(',', '.')) || quantidade * valorUnitario

    itens.push({
      numero_item: numeroItem,
      codigo_produto: codigoProduto,
      descricao: descricao,
      ncm: ncm,
      quantidade: quantidade,
      unidade: unidade,
      valor_unitario: valorUnitario,
      valor_total: valorTotal,
    })
  }

  const valorTotalNf =
    typeof extracted.valor_total_nf === 'number'
      ? extracted.valor_total_nf
      : parseFloat(String(extracted.valor_total_nf || '0').replace(',', '.')) || 0

  let vencimento = extracted.vencimento ? String(extracted.vencimento).slice(0, 10) : null
  const rawParcelas = Array.isArray(extracted.parcelas) ? extracted.parcelas : []
  const parcelas = []
  for (let p = 0; p < rawParcelas.length; p++) {
    const prc = rawParcelas[p] || {}
    const nDup = String(prc.numero || p + 1).trim()
    const dVenc = prc.vencimento ? String(prc.vencimento).slice(0, 10) : ''
    const vDup =
      typeof prc.valor === 'number'
        ? prc.valor
        : parseFloat(String(prc.valor || '0').replace(',', '.')) || 0
    parcelas.push({
      numero: nDup,
      vencimento: dVenc,
      valor: vDup,
    })
    if (p === 0 && dVenc && !vencimento) {
      vencimento = dVenc
    }
  }

  let pagamentoCodigo = extracted.pagamento_codigo
    ? String(extracted.pagamento_codigo).trim()
    : null
  let pagamentoNomeSugerido = extracted.pagamento_nome_sugerido
    ? String(extracted.pagamento_nome_sugerido).trim()
    : null
  let pagamentoValor =
    typeof extracted.pagamento_valor === 'number'
      ? extracted.pagamento_valor
      : parseFloat(String(extracted.pagamento_valor || '').replace(',', '.')) || null

  const MAPA_PAGAMENTO = {
    '01': 'Dinheiro',
    '03': 'Credito',
    '04': 'Debito',
    15: 'Boleto',
    16: 'Transferencia',
    18: 'Transferencia',
    19: 'PIX',
  }

  if (pagamentoCodigo && MAPA_PAGAMENTO[pagamentoCodigo] !== undefined && !pagamentoNomeSugerido) {
    pagamentoNomeSugerido = MAPA_PAGAMENTO[pagamentoCodigo]
  }

  const informacoesComplementares = extracted.informacoes_complementares
    ? String(extracted.informacoes_complementares).trim()
    : null

  let codigoBarrasNfe = String(extracted.codigo_barras || '').replace(/\D/g, '')
  if (codigoBarrasNfe.length > 60) {
    codigoBarrasNfe = codigoBarrasNfe.substring(0, 60)
  }

  let fornecedorId = null
  const emitenteCnpjClean = emitenteCnpj ? String(emitenteCnpj).replace(/\D/g, '') : ''

  if (emitenteCnpjClean) {
    try {
      const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
      let fornecedorAchado = null

      for (let f = 0; f < todosFornecedores.length; f++) {
        const fRec = todosFornecedores[f]
        const fCnpjClean = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
        if (fCnpjClean === emitenteCnpjClean) {
          fornecedorAchado = fRec
          break
        }
      }

      if (fornecedorAchado) {
        fornecedorId = fornecedorAchado.id
      } else {
        const colFornecedores = $app.findCollectionByNameOrId('fornecedores')
        const novoFornecedor = new Record(colFornecedores)

        novoFornecedor.set('nome', emitenteNome || emitenteCnpjClean)
        novoFornecedor.set('tipo_pessoa', 'PJ')
        novoFornecedor.set('cnpj', emitenteCnpjClean)
        novoFornecedor.set('razao_social', emitenteNome || '')
        novoFornecedor.set('ativo', true)
        novoFornecedor.set('isFornecedor', true)

        $app.save(novoFornecedor)
        fornecedorId = novoFornecedor.id
      }
    } catch (errFornecedor) {
      console.error('[nfe-pdf-import] Erro ao garantir fornecedor:', errFornecedor)
    }
  }

  const nfeResult = {
    tipoDocumento: 'nfe',
    chave_acesso: chaveAcesso,
    numero_nf: numeroNf,
    serie: serie,
    data_emissao: dataEmissao,
    natureza_operacao: naturezOperacao,
    emitente_cnpj: emitenteCnpj,
    emitente_nome: emitenteNome,
    fornecedor_id: fornecedorId,
    destinatario_cnpj: destinatarioCnpj,
    destinatario_nome: destinatarioNome,
    codigo_barras: codigoBarrasNfe,
    itens: itens,
    valor_total_nf: valorTotalNf,
    vencimento: vencimento,
    parcelas: parcelas,
    pagamento_codigo: pagamentoCodigo,
    pagamento_nome_sugerido: pagamentoNomeSugerido,
    pagamento_valor: pagamentoValor,
    informacoes_complementares: informacoesComplementares,
    hash_documento: docHash,
    texto_extraido: textoExtraido,
  }

  try {
    const finalNfeResult = previousValidEnvelope
      ? mergeEnvelopesSafe(previousValidEnvelope, nfeResult)
      : nfeResult
    saveModelCache(docHash, 'nfe', finalNfeResult, emitenteCnpj)
    jobRecord.set('status', 'done')
    jobRecord.set('result', finalNfeResult)
    jobRecord.set('erro', '')
    $app.save(jobRecord)
    console.log('[nfe-pdf-import] Job DANFE concluido com sucesso:', jobId)
    return e.json(200, { processed: true, status: 'done', jobId: jobId, result: finalNfeResult })
  } catch (saveErr) {
    console.error('[nfe-pdf-import] Erro ao salvar resultado DANFE:', saveErr)
    return e.json(200, { processed: true, status: 'done', jobId: jobId, result: nfeResult })
  }
})
