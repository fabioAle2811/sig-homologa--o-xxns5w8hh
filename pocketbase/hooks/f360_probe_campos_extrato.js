routerAdd(
  'POST',
  '/backend/v1/f360/probe-campos-extrato',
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
    if (!apiKey) return e.json(200, { error: 'sem key' })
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
      const lj = JSON.parse(body)
      jwt = String(lj.Token || lj.token || '')
    } catch (err) {
      return e.json(200, { error: 'login ' + String(err).substring(0, 60) })
    }
    try {
      const res = $http.send({
        url: 'https://financas.f360.com.br/ExtratoBancarioPublicAPI/ObterExtratoBancario',
        method: 'POST',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          DataInicio: '2026-10-15',
          DataFim: '2026-10-15',
          Status: 'Todos',
          ModeloRelatorio: 'Sintetico',
          ExibirDetalhesConciliacao: false,
          Contas: ['6042730227a80c2eac45a5e9'],
          Pagina: 1,
        }),
        timeout: 15,
      })
      let body = String(res.body || '')
      if (/^[\d,\s]+$/.test(body.substring(0, 40))) {
        const parts = body.split(',')
        let out = ''
        for (let i = 0; i < parts.length; i++)
          if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
        body = out
      }
      const j = JSON.parse(body)
      const rows = (j.Result && j.Result.Extratos) || []
      const tania = rows.filter((r) => String(r.Historico || '').indexOf('TANIA') >= 0)
      return e.json(200, {
        total: rows.length,
        chaves: rows.length ? Object.keys(rows[0]) : [],
        tania: tania,
      })
    } catch (err) {
      return e.json(200, { error: String(err).substring(0, 80) })
    }
  },
  $apis.requireAuth(),
)
