// Sonda read-only: POST /backend/v1/f360/probe-extrato
// Diagnóstico: o que o ObterExtratoBancario do F360 retorna para a janela informada —
// linhas CRUAS (Data, Valor, Historico, Complemento, Documento, Status) para provar
// se os "PIX de domingo" são movimentos de banco ou liquidações de vendas do F360.
// Auth: usuário autenticado OU ?token= com VENDAS_INGEST_TOKEN (padrão das rotas).
routerAdd('POST', '/backend/v1/f360/probe-extrato', (e) => {
  const authRecord = e.requestInfo().auth
  let qtok = ''
  try {
    qtok = String((e.requestInfo().query || {}).token || '')
  } catch (_) {
    qtok = ''
  }
  let svc = ''
  try {
    svc = $secrets.get('VENDAS_INGEST_TOKEN') || ''
  } catch (_) {
    svc = ''
  }
  if (!authRecord && (!svc || qtok !== svc)) {
    return e.json(401, { error: 'Não autenticado' })
  }

  let body = {}
  try {
    body = e.requestInfo().body || {}
  } catch (_) {
    body = {}
  }
  const inicio = String(body.inicio || '2026-10-10')
  const fim = String(body.fim || '2026-10-12')

  function parseRes(r) {
    // Padrão provado (f360_test_notas.js): r.json primeiro, depois r.body;
    // corpo pode vir como string de charcodes ("123,34,...") — decifra.
    try {
      if (r && r.statusCode && r.statusCode >= 300) return null
      let obj = null
      try {
        obj = r.json
      } catch (_) {
        obj = null
      }
      if (!obj) {
        let txt = ''
        try {
          txt = String(r.body || '')
        } catch (_) {
          txt = ''
        }
        if (/^[\d,\s]+$/.test(txt.substring(0, 40))) {
          const parts = txt.split(',')
          let out = ''
          for (let i = 0; i < parts.length; i++) {
            if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
          }
          txt = out
        }
        try {
          obj = JSON.parse(txt)
        } catch (_) {
          obj = null
        }
      }
      return obj
    } catch (_) {
      return null
    }
  }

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
  if (!apiKey) return e.json(200, { success: false, error: 'F360_API_KEY ausente' })
  let jwt = ''
  try {
    const loginRes = $http.send({
      url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: apiKey }),
      timeout: 20,
    })
    const lj = parseRes(loginRes)
    jwt = String((lj && (lj.Token || lj.token)) || '')
  } catch (err) {
    return e.json(200, { success: false, error: 'login F360 falhou: ' + String(err) })
  }
  if (!jwt) return e.json(200, { success: false, error: 'jwt vazio' })

  const out = { success: true, inicio: inicio, fim: fim, contas: [], linhas: [] }
  try {
    const contasRes = $http.send({
      url: 'https://financas.f360.com.br/ContaBancariaPublicAPI/ListarContasBancarias',
      method: 'GET',
      headers: { Authorization: 'Bearer ' + jwt },
      timeout: 15,
    })
    const cj = parseRes(contasRes)
    const contas = (cj && cj.Result) || []
    for (let i = 0; i < contas.length; i++) {
      const cc = contas[i] || {}
      out.contas.push({
        id: cc.Id,
        nome: cc.Nome || cc.Descricao || '',
        numero: cc.Numero || cc.NumeroConta || '',
        tipo: cc.Tipo || '',
      })
    }
  } catch (errC) {
    out.contas_erro = String(errC)
  }

  // Extrato por conta (todas as Conta Corrente encontradas)
  for (let i2 = 0; i2 < out.contas.length && i2 < 12; i2++) {
    const cc2 = out.contas[i2]
    try {
      const exRes = $http.send({
        url: 'https://financas.f360.com.br/ExtratoBancarioPublicAPI/ObterExtratoBancario',
        method: 'POST',
        headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          DataInicio: inicio,
          DataFim: fim,
          Status: 'Todos',
          ModeloRelatorio: 'Sintetico',
          ExibirDetalhesConciliacao: false,
          Contas: [String(cc2.id || '')],
          Pagina: 1,
        }),
        timeout: 15,
      })
      const ej = parseRes(exRes)
      const result = ej && ej.Result ? ej.Result : null
      const rows = result && Array.isArray(result.Extratos) ? result.Extratos : []
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || {}
        out.linhas.push({
          conta: cc2.nome || cc2.numero,
          data: String(row.Data || '').substring(0, 10),
          valor: row.Valor,
          historico: String(row.Historico || '').substring(0, 60),
          complemento: String(row.Complemento || '').substring(0, 40),
          documento: String(row.Documento || '').substring(0, 30),
          status: String(row.Status || ''),
        })
      }
    } catch (errE) {
      out.linhas.push({ conta: cc2.nome, erro: String(errE) })
    }
  }

  return e.json(200, out)
})
