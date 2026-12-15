// Server-side route: POST /backend/v1/f360/saldos
// Retorna o SALDO ATUAL de cada conta bancária F360 (Conta Corrente).
// A listagem não traz saldo — busca no detalhe (ObterContaBancaria/{id}),
// procurando qualquer campo *Saldo*.
// Usado pelo painel de Conciliação para exibir "Saldo no extrato" por conta.
// Read-only; requer autenticação.
routerAdd(
  'POST',
  '/backend/v1/f360/saldos',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (_) {}
    if (!apiKey) {
      try {
        apiKey = $secrets.get('F360_API_KEY') || ''
      } catch (_) {}
    }
    if (!apiKey) return e.json(200, { success: false, error: 'F360_API_KEY ausente.' })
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
      return e.json(200, { success: false, error: 'Falha de login F360.' })
    }
    if (!jwt) return e.json(200, { success: false, error: 'Login sem token.' })
    try {
      const cr = $http.send({
        url: 'https://financas.f360.com.br/ContaBancariaPublicAPI/ListarContasBancarias',
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        timeout: 12,
      })
      let cb = String(cr.body || '')
      if (/^[\d,\s]+$/.test(cb.substring(0, 40))) {
        const parts = cb.split(',')
        let out = ''
        for (let i = 0; i < parts.length; i++)
          if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
        cb = out
      }
      const cj = JSON.parse(cb)
      const raw = cj && cj.Result !== undefined ? cj.Result : cj
      const contas = Array.isArray(raw) ? raw : []
      const saldos = []
      for (const c of contas) {
        if (String(c.TipoDeConta || '') !== 'Conta Corrente') continue
        const numF = String(c.Conta || '').replace(/\D/g, '')
        if (!numF) continue
        let saldo =
          c.SaldoAtual !== undefined && c.SaldoAtual !== null
            ? Number(c.SaldoAtual)
            : c.Saldo !== undefined && c.Saldo !== null
              ? Number(c.Saldo)
              : null
        if (saldo === null && c.Id) {
          try {
            const dr = $http.send({
              url:
                'https://financas.f360.com.br/ContaBancariaPublicAPI/ObterContaBancaria/' +
                String(c.Id),
              method: 'GET',
              headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
              timeout: 8,
            })
            let db = String(dr.body || '')
            if (/^[\d,\s]+$/.test(db.substring(0, 40))) {
              const parts = db.split(',')
              let out = ''
              for (let i = 0; i < parts.length; i++)
                if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
              db = out
            }
            const dj = JSON.parse(db)
            const det = dj && dj.Result !== undefined ? dj.Result : dj
            if (det && typeof det === 'object') {
              for (const k of Object.keys(det)) {
                if (/saldo/i.test(k) && det[k] !== null && typeof det[k] !== 'object') {
                  saldo = Number(det[k])
                  break
                }
              }
            }
          } catch (errD) {}
        }
        saldos.push({
          f360_id: String(c.Id || ''),
          f360_nome: String(c.Nome || ''),
          numero: numF,
          saldo: saldo,
        })
      }
      return e.json(200, { success: true, saldos: saldos })
    } catch (err) {
      return e.json(200, { success: false, error: String(err).substring(0, 80) })
    }
  },
  $apis.requireAuth(),
)
