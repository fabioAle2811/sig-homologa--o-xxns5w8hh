// Server-side route: POST /backend/v1/f360/probe-vendas
// SONDA READ-ONLY: onde o F360 guarda os np de TODAS as vendas do Mogo
// (Assinada/Dinheiro/Desconto incluídas — Fábio 14/10: "EXCETO Mesa e Comanda
// que têm código Rxx-xxx MesaXX, todos os pedidos têm Npedidos").
// Testa endpoints candidatos e PROCURA os np de exemplo (56109, 56227, 61031...)
// em cada resposta. NÃO grava nada.
routerAdd(
  'POST',
  '/backend/v1/f360/probe-vendas',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const TOTAL_TIMEOUT = 26
    function remaining() {
      const r = TOTAL_TIMEOUT - (Date.now() - START) / 1000
      return r > 1 ? r : 1
    }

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
    function parseRes(res) {
      if (!res) return null
      try {
        if (res.json) return res.json
      } catch (_) {}
      const body = decodeCharcodes(String(res.body || ''))
      if (!body) return null
      try {
        return JSON.parse(body)
      } catch (_) {
        return null
      }
    }
    function fmtDate(d) {
      return (
        d.getFullYear() +
        '-' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getDate()).padStart(2, '0')
      )
    }
    // procurar np como substring em QUALQUER campo (recursivo, raso)
    function achaNP(obj, nps, path, hits) {
      if (!obj || typeof obj !== 'object' || hits.length > 5) return
      if (Array.isArray(obj)) {
        for (let i = 0; i < Math.min(obj.length, 30); i++)
          achaNP(obj[i], nps, path + '[' + i + ']', hits)
        return
      }
      for (const k in obj) {
        const v = obj[k]
        if (v === null || v === undefined) continue
        if (typeof v === 'object') achaNP(v, nps, path + '.' + k, hits)
        else {
          const s = String(v)
          for (let n = 0; n < nps.length; n++) {
            if (s === nps[n] || s.indexOf(nps[n]) >= 0) {
              hits.push({ np: nps[n], campo: path + '.' + k, valor: s.substring(0, 60) })
            }
          }
        }
      }
    }

    // ---- LOGIN ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (_) {
      apiKey = ''
    }
    if (!apiKey) {
      try {
        apiKey = $secrets.get('F360_API_KEY') || ''
      } catch (_) {
        apiKey = ''
      }
    }
    if (!apiKey) return e.json(200, { success: false, error: 'F360_API_KEY ausente.' })

    let jwt = ''
    try {
      const loginRes = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: remaining(),
      })
      const lj = parseRes(loginRes)
      jwt = String((lj && (lj.Token || lj.token)) || '')
    } catch (_) {
      jwt = ''
    }
    if (!jwt) return e.json(200, { success: false, step: 'login' })

    // np de exemplo (Assinada/Dinheiro) — janela 01-14/out cobre todos
    const NPS = ['56109', '56227', '61031', '60900', '61038']
    const inicio = '2026-10-01'
    const fim = '2026-10-14'
    const report = { success: true, periodo: { inicio, fim }, sondas: {} }

    // ---- SONDA A: ParcelasDeTitulos receita (Assinada pode ser título) ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/ParcelasDeTituloPublicAPI/ListarParcelasDeTitulos' +
          '?pagina=1&tipo=receita&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim) +
          '&tipoDatas=Vencimento',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      const parcelas = (result && result.Parcelas) || []
      const hits = []
      achaNP(parcelas, NPS, 'parcela', hits)
      report.sondas.titulos_receita = {
        quantidade: result ? result.QuantidadeDeParcelas || 0 : 0,
        paginas: result ? result.QuantidadeDePaginas || 0 : 0,
        hits: hits.slice(0, 5),
        amostra: parcelas.length > 0 ? Object.keys(parcelas[0] || {}) : [],
      }
    } catch (err) {
      report.sondas.titulos_receita = { error: String(err).substring(0, 80) }
    }

    // ---- SONDA B: ParcelasDeCartoes tipo=ambos (Despesa tb pode ter np) ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes' +
          '?pagina=1&tipo=ambos&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim) +
          '&tipoDatas=venda&camposAdicionais=True',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      const parcelas = (result && result.Parcelas) || []
      const hits = []
      achaNP(parcelas, NPS, 'parcela', hits)
      report.sondas.cartoes_ambos = {
        quantidade: result ? result.QuantidadeDeParcelas || 0 : 0,
        hits: hits.slice(0, 5),
      }
    } catch (err) {
      report.sondas.cartoes_ambos = { error: String(err).substring(0, 80) }
    }

    // ---- SONDA C: Vendas do Mogo no F360? (endpoint de vendas/integração) ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/VendasPublicAPI/ListarVendas' +
          '?pagina=1&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      const vendas =
        (result && (result.Vendas || result.Lista)) || (Array.isArray(result) ? result : [])
      const hits = []
      achaNP(vendas, NPS, 'venda', hits)
      report.sondas.vendas = {
        http_status: res.statusCode || 0,
        quantidade: result ? result.QuantidadeDeVendas || vendas.length || 0 : 0,
        hits: hits.slice(0, 5),
        keys: result ? Object.keys(result).slice(0, 15) : [],
      }
    } catch (err) {
      report.sondas.vendas = { error: String(err).substring(0, 80) }
    }

    // ---- SONDA D: DocumentosAuxiliares / Movimentações? (fallback genérico) ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/LancamentosPublicAPI/ListarLancamentos' +
          '?pagina=1&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      const lista =
        (result && (result.Lancamentos || result.Lista)) || (Array.isArray(result) ? result : [])
      const hits = []
      achaNP(lista, NPS, 'lanc', hits)
      report.sondas.lancamentos = {
        http_status: res.statusCode || 0,
        quantidade: lista.length,
        hits: hits.slice(0, 5),
        keys: result ? Object.keys(result).slice(0, 15) : [],
      }
    } catch (err) {
      report.sondas.lancamentos = { error: String(err).substring(0, 80) }
    }

    return e.json(200, report)
  },
  $apis.requireAuth(),
)
