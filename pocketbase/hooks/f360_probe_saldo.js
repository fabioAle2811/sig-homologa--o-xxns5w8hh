routerAdd(
  'POST',
  '/backend/v1/f360/probe-saldo',
  (e) => {
    const auth = e.requestInfo().auth
    if (!auth) return e.json(401, { error: 'auth' })
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (_) {}
    if (!apiKey) {
      try {
        apiKey = $secrets.get('F360_API_KEY') || ''
      } catch (_) {}
    }
    let jwt = ''
    try {
      const lr = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: 10,
      })
      let body = String(lr.body || '')
      if (/^[\d,\s]+$/.test(body.substring(0, 40))) {
        const parts = body.split(',')
        let out = ''
        for (let i = 0; i < parts.length; i++)
          if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
        body = out
      }
      jwt = String(JSON.parse(body).Token || '')
    } catch (err) {
      return e.json(200, { error: 'login' })
    }
    const out = {}
    try {
      const r1 = $http.send({
        url: 'https://financas.f360.com.br/ExtratoBancarioPublicAPI/ObterExtratoBancario',
        method: 'POST',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          DataInicio: '2026-10-15',
          DataFim: '2026-10-15',
          Status: 'Todos',
          ModeloRelatorio: 'Analitico',
          ExibirDetalhesConciliacao: true,
          Contas: ['6042730227a80c2eac45a5e9'],
          Pagina: 1,
        }),
        timeout: 12,
      })
      let b1 = String(r1.body || '')
      if (/^[\d,\s]+$/.test(b1.substring(0, 40))) {
        const p = b1.split(',')
        let o = ''
        for (let i = 0; i < p.length; i++)
          if (p[i] !== '') o += String.fromCharCode(parseInt(p[i], 10))
        b1 = o
      }
      const j1 = JSON.parse(b1)
      const rows1 = (j1.Result && j1.Result.Extratos) || []
      out.analitico_campos = rows1.length ? Object.keys(rows1[0]) : []
      out.analitico_resultKeys = j1.Result ? Object.keys(j1.Result) : []
      out.analitico_ultimo = rows1.length ? rows1[rows1.length - 1] : null
    } catch (err) {
      out.analitico_erro = String(err).substring(0, 60)
    }
    try {
      const r2 = $http.send({
        url: 'https://financas.f360.com.br/ContaBancariaPublicAPI/ObterContaBancaria/6042730227a80c2eac45a5e9',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: 10,
      })
      let b2 = String(r2.body || '')
      if (/^[\d,\s]+$/.test(b2.substring(0, 40))) {
        const p = b2.split(',')
        let o = ''
        for (let i = 0; i < p.length; i++)
          if (p[i] !== '') o += String.fromCharCode(parseInt(p[i], 10))
        b2 = o
      }
      const j2 = JSON.parse(b2)
      const det = j2 && j2.Result !== undefined ? j2.Result : j2
      out.conta_campos = det && typeof det === 'object' ? Object.keys(det) : []
      out.conta_saldo_like = {}
      if (det && typeof det === 'object') {
        for (const k of Object.keys(det)) {
          if (/saldo|balance/i.test(k)) out.conta_saldo_like[k] = det[k]
        }
      }
    } catch (err) {
      out.conta_erro = String(err).substring(0, 60)
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
