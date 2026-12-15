// Server-side route: POST /backend/v1/f360/extrato-test
// Teste SOMENTE-LEITURA da API pública do F360 para extrato bancário:
//   1. LOGIN em PublicLoginAPI/DoLogin (segredo F360_API_KEY) — padrão provado
//      do f360_test_connection (res.json primeiro, body como fallback).
//   2. GET ContaBancariaPublicAPI/ListarContasBancarias (ids/nomes das contas).
//   3. POST ExtratoBancarioPublicAPI/ObterExtratoBancario (janela curta, Sintetico).
// Não grava nada. Serve para confirmar formato real (charcodes, nomes de campo,
// paginação, formato de Contas) antes do hook de pull definitivo.
routerAdd(
  'POST',
  '/backend/v1/f360/extrato-test',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const report = {
      success: false,
      apikey_len: 0,
      login_status: 0,
      login: '',
      contas_status: 0,
      contas: null,
      contas_raw: '',
      extrato_status: 0,
      extrato: null,
      extrato_raw: '',
      error: '',
    }

    // Decifra corpo que veio como string de charcodes ("13,10,60,...") com BOM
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

    // Padrão provado: res.json primeiro; fallback decodeCharcodes + JSON.parse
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

    try {
      // ---- API KEY ----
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
      report.apikey_len = apiKey.length
      if (!apiKey) {
        report.error = 'F360_API_KEY ausente.'
        return e.json(200, report)
      }

      // ---- LOGIN (padrão f360_test_connection) ----
      let jwt = ''
      try {
        const loginRes = $http.send({
          url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: apiKey }),
          timeout: 28,
        })
        report.login_status = loginRes.statusCode || 0
        const loginJson = parseRes(loginRes)
        jwt = String((loginJson && (loginJson.Token || loginJson.token)) || '')
      } catch (err) {
        report.error = 'Exceção no login F360: ' + String(err).substring(0, 200)
        return e.json(200, report)
      }
      if (!jwt) {
        report.error = 'Login F360 sem token na resposta (status ' + report.login_status + ').'
        return e.json(200, report)
      }
      report.login = 'ok'

      // ---- CONTAS BANCÁRIAS ----
      try {
        const contasRes = $http.send({
          url: 'https://financas.f360.com.br/ContaBancariaPublicAPI/ListarContasBancarias',
          method: 'GET',
          headers: {
            Authorization: 'Bearer ' + jwt,
            'Content-Type': 'application/json',
          },
          timeout: 28,
        })
        report.contas_status = contasRes.statusCode || 0
        const cj = parseRes(contasRes)
        report.contas = cj && cj.Result ? cj.Result : cj
        report.contas_raw = decodeCharcodes(String(contasRes.body || '')).substring(0, 2500)
      } catch (err) {
        report.error = 'Falha ao listar contas: ' + String(err).substring(0, 200)
        return e.json(200, report)
      }

      // ---- EXTRATO (janela de 3 dias, Sintetico, via CNPJs das 3 empresas) ----
      try {
        const today = new Date()
        const tresAtras = new Date(today.getTime() - 3 * 24 * 60 * 60 * 1000)
        function fmt(d) {
          return (
            d.getFullYear() +
            '-' +
            String(d.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(d.getDate()).padStart(2, '0')
          )
        }
        const body = {
          DataInicio: fmt(tresAtras),
          DataFim: fmt(today),
          Status: 'Todos',
          ModeloRelatorio: 'Sintetico',
          ExibirDetalhesConciliacao: false,
          CNPJEmpresas: ['23875111000147', '26894096000172', '68073996000107'],
        }
        const exRes = $http.send({
          url: 'https://financas.f360.com.br/ExtratoBancarioPublicAPI/ObterExtratoBancario',
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + jwt,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          timeout: 28,
        })
        report.extrato_status = exRes.statusCode || 0
        const ej = parseRes(exRes)
        report.extrato = ej && ej.Result ? ej.Result : ej
        report.extrato_raw = decodeCharcodes(String(exRes.body || '')).substring(0, 6000)
      } catch (err) {
        report.error = 'Falha ao obter extrato: ' + String(err).substring(0, 200)
        return e.json(200, report)
      }

      report.success = true
      return e.json(200, report)
    } catch (errGeral) {
      report.error = 'Erro inesperado: ' + String(errGeral).substring(0, 200)
      return e.json(200, report)
    }
  },
  $apis.requireAuth(),
)
