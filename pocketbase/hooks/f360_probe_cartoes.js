// Server-side route: POST /backend/v1/f360/probe-cartoes
// SONDA READ-ONLY: mapeia os endpoints de RECEBÍVEIS da API pública do F360
// para o desenho da Conciliação de Vendas (Nível 2) aprovado em 08/10/2026.
//   1. LOGIN PublicLoginAPI/DoLogin (segredo F360_API_KEY).
//   2. GET ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes (tipoDatas=venda,
//      camposAdicionais=True) → estrutura completa de 1 parcela (o recebível).
//   3. GET idem com tipoDatas=liquidacao → prova do vencimento/liquidação.
//   4. GET ParcelasDeTituloPublicAPI/ListarParcelasDeTitulos (receita).
//   5. POST IntegracoesPublicAPI/ConsultarIntegracoes (TipoDaIntegracao=2 =
//      Adquirente) → catálogo de operadoras conectadas no F360.
// NÃO grava nada — leitura pura. Nunca expõe stack traces.
routerAdd(
  'POST',
  '/backend/v1/f360/probe-cartoes',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const TOTAL_TIMEOUT = 28

    function remaining() {
      const r = TOTAL_TIMEOUT - (Date.now() - START) / 1000
      return r > 1 ? r : 1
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

    function firstItemSummary(obj, maxKeys) {
      // primeiro item de um array dentro de Result
      let arr = null
      if (obj && obj.Result && typeof obj.Result === 'object') {
        if (Array.isArray(obj.Result)) arr = obj.Result
        else if (Array.isArray(obj.Result.Parcelas)) arr = obj.Result.Parcelas
        else if (Array.isArray(obj.Result.Integracoes)) arr = obj.Result.Integracoes
      } else if (Array.isArray(obj)) {
        arr = obj
      }
      if (!arr || arr.length === 0) return null
      const item = arr[0] || {}
      const out = {}
      const keys = Object.keys(item)
      for (let k = 0; k < Math.min(keys.length, maxKeys || 40); k++) {
        const v = item[keys[k]]
        if (v === null || v === undefined) {
          out[keys[k]] = null
        } else if (typeof v === 'object') {
          out[keys[k]] = v // objetos pequenos (DadosDoCartao) inteiros
        } else {
          out[keys[k]] = String(v).substring(0, 100)
        }
      }
      return out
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
    if (!apiKey) {
      return e.json(200, { success: false, error: 'F360_API_KEY ausente.' })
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
      const lj = parseRes(loginRes)
      jwt = String((lj && (lj.Token || lj.token)) || '')
    } catch (_) {
      jwt = ''
    }
    if (!jwt) {
      return e.json(200, {
        success: false,
        step: 'login',
        error: 'Falha ao autenticar com o F360.',
      })
    }

    // ---- JANELA: 7 dias ----
    const today = new Date()
    const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
    const inicio = fmtDate(sevenAgo)
    const fim = fmtDate(today)

    const report = {
      success: true,
      periodo: { inicio: inicio, fim: fim },
      cartoes_venda: null,
      cartoes_liquidacao: null,
      titulos: null,
      integracoes: null,
      error: '',
    }

    // ---- SONDA 1: Parcelas de Cartões por VENDA ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes' +
          '?pagina=1&tipo=receita&inicio=' +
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
      report.cartoes_venda = {
        http_status: res.statusCode || 0,
        quantidade: result ? result.QuantidadeDeParcelas || 0 : 0,
        paginas: result ? result.QuantidadeDePaginas || 0 : 0,
        primeira_parcela: firstItemSummary(j, 50),
      }
    } catch (err) {
      report.cartoes_venda = { error: 'Falha na sonda de parcelas por venda.' }
    }

    // ---- SONDA 2: Parcelas de Cartões por LIQUIDAÇÃO ----
    try {
      const res = $http.send({
        url:
          'https://financas.f360.com.br/ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes' +
          '?pagina=1&tipo=receita&inicio=' +
          encodeURIComponent(inicio) +
          '&fim=' +
          encodeURIComponent(fim) +
          '&tipoDatas=liquidacao&camposAdicionais=True',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      let parcela = firstItemSummary(j, 50)
      if (parcela) {
        // resumo focado
        const foco = {}
        const want = [
          'Vencimento',
          'Liquidacao',
          'ValorBruto',
          'ValorLiquido',
          'Taxa',
          'Modalidade',
          'Conta',
          'Numero',
          'ConciliadaComExtrato',
        ]
        for (let w = 0; w < want.length; w++) {
          if (parcela[want[w]] !== undefined) foco[want[w]] = parcela[want[w]]
        }
        parcela = foco
      }
      report.cartoes_liquidacao = {
        http_status: res.statusCode || 0,
        quantidade: result ? result.QuantidadeDeParcelas || 0 : 0,
        primeira_parcela: parcela,
      }
    } catch (err) {
      report.cartoes_liquidacao = { error: 'Falha na sonda por liquidação.' }
    }

    // ---- SONDA 3: Parcelas de TÍTULOS (receita) ----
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
      report.titulos = {
        http_status: res.statusCode || 0,
        quantidade: result ? result.QuantidadeDeParcelas || 0 : 0,
        primeira_parcela: firstItemSummary(j, 30),
      }
    } catch (err) {
      report.titulos = { error: 'Falha na sonda de títulos.' }
    }

    // ---- SONDA 4: Catálogo de INTEGRAÇÕES (tipo 2 = Adquirente) ----
    try {
      const res = $http.send({
        url: 'https://financas.f360.com.br/IntegracoesPublicAPI/ConsultarIntegracoes',
        method: 'POST',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          NomeDaIntegracao: '',
          MarcaDaFranquia: '',
          TipoDaIntegracao: '2',
          StatusDaIntegracao: '',
        }),
        timeout: remaining(),
      })
      const j = parseRes(res)
      const result = j && j.Result ? j.Result : null
      const lista = Array.isArray(result) ? result : []
      const resumo = []
      for (let i = 0; i < Math.min(lista.length, 3); i++) {
        const it = lista[i] || {}
        resumo.push({
          nome: String(it.Nome || '').substring(0, 60),
          tipo: String(it.Tipo || ''),
          status: String(it.StatusDaIntegracao || ''),
          versoes: it.Versoes ? it.Versoes.length : 0,
        })
      }
      report.integracoes = {
        http_status: res.statusCode || 0,
        total: lista.length,
        amostra: resumo,
      }
    } catch (err) {
      report.integracoes = { error: 'Falha na sonda de integrações.' }
    }

    return e.json(200, report)
  },
  $apis.requireAuth(),
)
