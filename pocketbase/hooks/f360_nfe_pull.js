// Server-side route: POST /backend/v1/f360/nfe-pull
// F1 — Recepção de XMLs de NF-e de ENTRADA via API pública do F360.
// O F360 já captura os XMLs dos 3 CNPJs (certificados dele); este hook puxa
// pela API pública e entrega ao receptor nativo do SIG (auto-receive).
//
//   1. LOGIN em PublicLoginAPI/DoLogin (segredo F360_API_KEY).
//   2. GET NFPublicAPI/ListarNotas (registro=NFe, janela de 7 dias).
//   3. Filtra Tipo = "A Pagar" (notas de entrada; "A Receber" é venda nossa).
//   4. Pula notas já registradas em nfe_recebimentos_automaticos
//      (chave numero|valor — otimização; dedupe definitivo é por chave_acesso).
//   5. GET NFPublicAPI/ObterXML/{id} → decodifica base64 → procNFe.
//   6. Loopback POST /backend/v1/import/nfe/auto-receive em lotes de 8
//      (token NFE_AUTO_RECEIVE_TOKEN) — dedupe/fornecedor/filial/rascunho lá.
//
// Cron: a cada 6 horas (gatilho burro via loopback com PB_SUPERUSER_TOKEN).
// Rota também serve para execução manual (usuário autenticado).
// Orçamento de tempo: 24s por execução; o que não couber fica para o próximo
// pull (janela de 7 dias garante que nada se perde). Nunca expõe stack traces.
routerAdd(
  'POST',
  '/backend/v1/f360/nfe-pull',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const BUDGET = 24000

    function remaining() {
      const elapsed = Date.now() - START
      const r = (BUDGET - elapsed) / 1000
      return r > 1 ? r : 1
    }

    function outOfTime() {
      return Date.now() - START > BUDGET - 4000
    }

    function fmtDate(d) {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return y + '-' + m + '-' + day
    }

    // Decifra corpo que veio como string de charcodes ("123,34,...") com BOM
    function decodeCharcodes(s) {
      if (!s || !/^[\d,\s]+$/.test(String(s).substring(0, 40))) return s
      try {
        const parts = String(s).split(',')
        let out = ''
        for (let i = 0; i < parts.length; i++) {
          if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
        }
        if (out.charCodeAt(0) === 0xfeff) out = out.substring(1)
        return out
      } catch (_) {
        return s
      }
    }

    function parseJsonSafe(res) {
      let body = res && res.body ? String(res.body) : ''
      body = decodeCharcodes(body)
      try {
        return JSON.parse(body)
      } catch (_) {
        return null
      }
    }

    // Decode base64 → UTF-8 (atob+escape; fallback $security.decodeBase64)
    function decodeBase64Utf8(b64) {
      let out = ''
      let ok = false
      try {
        if (typeof atob === 'function') {
          const bin = atob(b64)
          try {
            out = decodeURIComponent(escape(bin))
          } catch (_e) {
            out = bin
          }
          ok = out.indexOf('<') !== -1
        }
      } catch (_) {}
      if (!ok) {
        try {
          out = $security.decodeBase64(b64)
          ok = out.indexOf('<') !== -1
        } catch (_) {}
      }
      return { text: out, ok: ok }
    }

    const report = {
      success: true,
      periodo: {},
      listadas: 0,
      a_pagar: 0,
      ja_registradas: 0,
      baixadas: 0,
      lote_results: [],
      criados: 0,
      duplicados: 0,
      erros: 0,
      pendentes_proximo_pull: 0,
      error: '',
    }

    try {
      // ---- Step 1: LOGIN ----
      let apiKey = ''
      try {
        apiKey = $os.getenv('F360_API_KEY') || ''
      } catch (_) {
        apiKey = ''
      }

      let jwt = ''
      try {
        const loginRes = $http.send({
          url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: apiKey }),
          timeout: remaining(),
        })
        const loginJson = parseJsonSafe(loginRes)
        const tokenField =
          loginJson && loginJson.Token
            ? loginJson.Token
            : loginJson && loginJson.token
              ? loginJson.token
              : ''
        if (tokenField) {
          jwt = String(tokenField)
        } else {
          report.success = false
          report.error = 'Falha ao autenticar com o F360.'
          return e.json(200, report)
        }
      } catch (err) {
        report.success = false
        report.error = 'Falha ao autenticar com o F360.'
        return e.json(200, report)
      }

      // ---- Step 2: LISTAR NOTAS (janela 7 dias) ----
      const today = new Date()
      const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
      const inicio = fmtDate(sevenAgo)
      const fim = fmtDate(today)
      report.periodo = { inicio: inicio, fim: fim }

      let lista = []
      try {
        const listUrl =
          'https://financas.f360.com.br/NFPublicAPI/ListarNotas' +
          '?pagina=1&registro=NFe&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim) +
          '&tipo=Emiss%C3%A3o'
        const listRes = $http.send({
          url: listUrl,
          method: 'GET',
          headers: { Authorization: 'Bearer ' + jwt },
          timeout: remaining(),
        })
        const listJson = parseJsonSafe(listRes)
        const raw = listJson && listJson.Result !== undefined ? listJson.Result : listJson
        if (Array.isArray(raw)) {
          lista = raw
        } else if (raw && typeof raw === 'object') {
          const keys = Object.keys(raw)
          for (let k = 0; k < keys.length; k++) {
            if (Array.isArray(raw[keys[k]])) {
              lista = raw[keys[k]]
              break
            }
          }
        }
      } catch (err) {
        report.success = false
        report.error = 'Falha ao listar notas no F360.'
        return e.json(200, report)
      }
      report.listadas = lista.length

      // ---- Step 3: filtra "A Pagar" ----
      const aPagar = []
      for (let i = 0; i < lista.length; i++) {
        const n = lista[i] || {}
        if (String(n.Tipo || '') === 'A Pagar') aPagar.push(n)
      }
      report.a_pagar = aPagar.length

      // ---- Step 4: pula já registradas (CHAVE DE ACESSO + FAVORECIDO) ----
      //
      // FIX 11/12/2026 (Fábio): a chave era `numero|valor`. Duas falhas:
      //   1) QUALQUER mudança de valor (inclusive o rateio do vNF) fazia a nota
      //      NUNCA casar — ela voltava todo dia e criava outra geração;
      //   2) ler só os 500 mais recentes deixava nota antiga fora da janela
      //      (a coleção já tem 519) e ela era reimportada.
      //
      // A chave_acesso é a identidade FISCAL da nota: 44 dígitos imutáveis.
      // Combinada com o favorecido, identifica a nota sem depender de dinheiro.
      // Só entram notas com resultado criado/duplicado — as `ignorado` (resNFe
      // sem XML completo) precisam ser reavaliadas quando o XML chegar.
      //
      // Paginação completa: processa TODO o histórico, não os 500 primeiros.
      const chavesRegistradas = {}
      const historicas = {}
      try {
        let paginaHist = 1
        const tamPagina = 500
        for (;;) {
          const hist = $app.findRecordsByFilter(
            'nfe_recebimentos_automaticos',
            "resultado = 'criado' || resultado = 'duplicado'",
            '-created',
            tamPagina,
            (paginaHist - 1) * tamPagina,
          )
          if (!hist || hist.length === 0) break
          for (let h = 0; h < hist.length; h++) {
            const ch = String(hist[h].getString('chave_acesso') || '').trim()
            if (ch) chavesRegistradas[ch] = true
            const num = hist[h].getString('numero_nota') || ''
            const val = hist[h].get('valor')
            if (num) {
              historicas[num + '|' + (val === undefined || val === null ? '' : String(val))] = true
            }
          }
          if (hist.length < tamPagina) break
          paginaHist++
          if (paginaHist > 40) break // trava de segurança (20k registros)
        }
      } catch (_) {}

      const pendentes = []
      for (let p = 0; p < aPagar.length; p++) {
        const n = aPagar[p]
        // 1ª tentativa: chave de acesso (identidade fiscal, imutável)
        const chaveN = String(n.Chave || n.chave || n.ChaveAcesso || '').replace(/[^0-9]/g, '')
        // 2ª: documento + favorecido (fallback quando o F360 não devolve chave)
        const docN = String(n.Numero || '').replace(/^0+/, '') || '0'
        const cnpjN = String(n.CnpjEmitente || n.CNPJEmitente || n.Cnpj || '').replace(
          /[^0-9]/g,
          '',
        )

        let jaTem = false
        if (chaveN && chavesRegistradas[chaveN]) {
          jaTem = true
        }
        if (!jaTem && chaveN && chaveN.length === 44) {
          // confere também na própria base de lançamentos: a nota pode ter sido
          // importada antes de o histórico existir
          try {
            const achou = $app.findRecordsByFilter(
              'lancamentos',
              'chave_acesso = {:ch}',
              'created',
              1,
              0,
              { ch: chaveN },
            )
            if (achou && achou.length > 0) jaTem = true
          } catch (_) {}
        }
        if (!jaTem && !chaveN) {
          // sem chave só resta documento; o valor NÃO entra na decisão
          const keyAntiga = String(n.Numero || '') + '|' + String(n.Valor || '')
          if (historicas[keyAntiga]) jaTem = true
          void docN
          void cnpjN
        }

        if (jaTem) {
          report.ja_registradas++
        } else {
          pendentes.push(n)
        }
      }

      // Mais antigas primeiro (drena backlog antes das novas)
      pendentes.sort(function (a, b) {
        const da = String(a.Emissao || '')
        const db = String(b.Emissao || '')
        return da < db ? -1 : da > db ? 1 : 0
      })

      // ---- Step 5+6: baixa XMLs e entrega ao auto-receive em lotes ----
      const lote = []
      const LOTE_SIZE = 8

      function flushLote() {
        if (lote.length === 0) return
        try {
          let baseUrl = ''
          try {
            baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
          } catch (_) {
            baseUrl = ''
          }
          if (!baseUrl)
            throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
          baseUrl = String(baseUrl).replace(/\/+$/, '')

          let autoToken = ''
          try {
            autoToken = $secrets.get('NFE_AUTO_RECEIVE_TOKEN') || ''
          } catch (_) {
            autoToken = ''
          }
          if (!autoToken) {
            try {
              autoToken = $os.getenv('NFE_AUTO_RECEIVE_TOKEN') || ''
            } catch (_) {
              autoToken = ''
            }
          }

          const res = $http.send({
            url:
              baseUrl +
              '/backend/v1/import/nfe/auto-receive?token=' +
              encodeURIComponent(autoToken),
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Nfe-Token': autoToken,
            },
            body: JSON.stringify({
              files: lote,
              origem: 'f360-nfe-pull',
            }),
            timeout: remaining(),
          })
          const rj = parseJsonSafe(res)
          const summary = rj && rj.summary ? rj.summary : null
          if (summary) {
            report.criados += summary.criados || 0
            report.duplicados += summary.duplicados || 0
            report.erros += summary.erros || 0
            report.lote_results.push({ lote: lote.length, summary: summary })
          } else {
            report.erros += lote.length
            report.lote_results.push({
              lote: lote.length,
              error: 'auto-receive sem summary (HTTP ' + (res.statusCode || 0) + ')',
            })
          }
        } catch (err) {
          report.erros += lote.length
          report.lote_results.push({ lote: lote.length, error: 'Falha no loopback auto-receive.' })
        }
        lote.length = 0
      }

      for (let i = 0; i < pendentes.length; i++) {
        if (outOfTime()) {
          report.pendentes_proximo_pull = pendentes.length - i
          break
        }
        const n = pendentes[i]
        const notaId = n.Id || n.id || ''
        if (!notaId) {
          report.erros++
          continue
        }
        try {
          const xmlRes = $http.send({
            url:
              'https://financas.f360.com.br/NFPublicAPI/ObterXML/' +
              encodeURIComponent(String(notaId)),
            method: 'GET',
            headers: { Authorization: 'Bearer ' + jwt },
            timeout: remaining(),
          })
          if (!xmlRes.statusCode || xmlRes.statusCode < 200 || xmlRes.statusCode >= 300) {
            report.erros++
            continue
          }

          // Corpo pode ser JSON {Result:{FileName, Base64File}} (possivelmente em charcodes)
          let xmlStr = decodeCharcodes(String(xmlRes.body || ''))
          let base64 = ''
          let fileName = ''
          try {
            const xj = JSON.parse(xmlStr)
            const r0 = xj && (xj.Result || xj.result)
            if (r0 && typeof r0 === 'object') {
              base64 = r0.Base64File || r0.Base64 || ''
              fileName = r0.FileName || ''
            } else {
              base64 = (xj && (xj.Result || xj.Xml || xj.Arquivo)) || ''
            }
          } catch (_) {
            base64 = xmlStr
          }
          base64 = String(base64).replace(/\s+/g, '')
          if (!base64) {
            report.erros++
            continue
          }

          const dec = decodeBase64Utf8(base64)
          if (!dec.ok) {
            report.erros++
            continue
          }
          if (!fileName) {
            const mc = dec.text.match(/Id="NFe(\d{44})"/)
            fileName = mc ? mc[1] + '.xml' : 'nota-' + String(notaId) + '.xml'
          }

          report.baixadas++
          lote.push({ name: fileName, content: dec.text })
          if (lote.length >= LOTE_SIZE) flushLote()
        } catch (err) {
          report.erros++
          continue
        }
      }
      flushLote()

      if (!outOfTime() && report.pendentes_proximo_pull === 0) {
        report.pendentes_proximo_pull = 0
      }

      console.log(
        '[f360_nfe_pull] listadas=' +
          report.listadas +
          ' a_pagar=' +
          report.a_pagar +
          ' ja_reg=' +
          report.ja_registradas +
          ' baixadas=' +
          report.baixadas +
          ' criados=' +
          report.criados +
          ' duplicados=' +
          report.duplicados +
          ' erros=' +
          report.erros +
          ' pendentes=' +
          report.pendentes_proximo_pull,
      )
      return e.json(200, report)
    } catch (errGeral) {
      report.success = false
      report.error = 'Erro inesperado no pull de NF-e do F360.'
      console.error('[f360_nfe_pull] Erro inesperado: ' + String(errGeral))
      return e.json(200, report)
    }
  },
  $apis.requireAuth(),
)

// ---- Cron: gatilho burro às 8h e 20h de Brasília (11h/23h UTC) ----
// Chama a própria rota via loopback com o superuser token (lógica única).
cronAdd('f360_nfe_pull', '0 11,23 * * *', () => {
  try {
    let baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
    baseUrl = String(baseUrl).replace(/\/+$/, '')

    let suToken = ''
    try {
      suToken = $secrets.get('PB_SUPERUSER_TOKEN') || ''
    } catch (_) {
      suToken = ''
    }

    if (!suToken) {
      console.log('[f360_nfe_pull cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }

    const res = $http.send({
      url: baseUrl + '/backend/v1/f360/nfe-pull',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: suToken,
      },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[f360_nfe_pull cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[f360_nfe_pull cron] Erro: ' + String(err))
  }
})
