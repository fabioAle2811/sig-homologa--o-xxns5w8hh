// Server-side route: POST /backend/v1/f360/test-report
// Gera e baixa um relatório de teste na API pública do F360:
//   1. LOGIN  — PublicLoginAPI/DoLogin usando o segredo F360_API_KEY.
//   2. GENERATE — PublicRelatorioAPI/GerarRelatorio com o JWT (Bearer).
//   3. DOWNLOAD — aguarda 3s e chama PublicRelatorioAPI/Download?id=...
//   4. RETURN  — JSON com step, success, loginSuccess, reportId, reportOk,
//                downloadStatus, downloadPreview e error.
//
// Sem corpo de requisição necessário. Exige usuário autenticado.
// Tempo total máximo da operação: 28 segundos.
routerAdd(
  'POST',
  '/backend/v1/f360/test-report',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const TOTAL_TIMEOUT = 28 // segundos

    function remaining() {
      const elapsed = (Date.now() - START) / 1000
      const r = TOTAL_TIMEOUT - elapsed
      return r > 1 ? r : 1
    }

    function fmtDate(d) {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return y + '-' + m + '-' + day
    }

    // ---- Lê o segredo F360_API_KEY ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (err) {
      return e.json(200, {
        step: 'login',
        success: false,
        loginSuccess: false,
        reportId: '',
        reportOk: false,
        downloadStatus: 0,
        downloadPreview: '',
        error: 'Falha ao autenticar com o F360.',
      })
    }

    // ---- Step 1: LOGIN ----
    let jwt = ''
    try {
      const loginRes = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: remaining(),
      })

      let loginJson = null
      try {
        loginJson = loginRes.json
      } catch (_) {
        try {
          loginJson = JSON.parse(loginRes.body)
        } catch (__) {
          loginJson = null
        }
      }

      const tokenField =
        loginJson && loginJson.Token
          ? loginJson.Token
          : loginJson && loginJson.token
            ? loginJson.token
            : ''

      if (tokenField) {
        jwt = String(tokenField)
      } else {
        return e.json(200, {
          step: 'login',
          success: false,
          loginSuccess: false,
          reportId: '',
          reportOk: false,
          downloadStatus: 0,
          downloadPreview: '',
          error: 'Falha ao autenticar com o F360.',
        })
      }
    } catch (err) {
      return e.json(200, {
        step: 'login',
        success: false,
        loginSuccess: false,
        reportId: '',
        reportOk: false,
        downloadStatus: 0,
        downloadPreview: '',
        error: 'Falha ao autenticar com o F360.',
      })
    }

    // ---- Step 2: GENERATE REPORT ----
    const today = new Date()
    const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
    let reportId = ''
    let reportOk = false

    try {
      const genRes = $http.send({
        url: 'https://financas.f360.com.br/PublicRelatorioAPI/GerarRelatorio',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + jwt,
        },
        body: JSON.stringify({
          Data: fmtDate(sevenAgo),
          Fim: fmtDate(today),
          ModeloContabil: 'provisao',
          ModeloRelatorio: 'gerencial',
          ExtensaoDeArquivo: 'json',
          EnviarNotificacaoPorWebhook: false,
          URLNotificacao: '',
          Contas: '',
          CNPJEmpresas: [],
        }),
        timeout: remaining(),
      })

      let genJson = null
      try {
        genJson = genRes.json
      } catch (_) {
        try {
          genJson = JSON.parse(genRes.body)
        } catch (__) {
          genJson = null
        }
      }

      const resultField = genJson && genJson.Result ? genJson.Result : ''
      const okField = !!(genJson && genJson.Ok)

      if (!resultField || !okField) {
        return e.json(200, {
          step: 'generate',
          success: false,
          loginSuccess: true,
          reportId: '',
          reportOk: false,
          downloadStatus: 0,
          downloadPreview: '',
          error: 'Falha ao gerar relatório no F360.',
        })
      }

      reportId = String(resultField)
      reportOk = okField
    } catch (err) {
      return e.json(200, {
        step: 'generate',
        success: false,
        loginSuccess: true,
        reportId: '',
        reportOk: false,
        downloadStatus: 0,
        downloadPreview: '',
        error: 'Falha ao gerar relatório no F360.',
      })
    }

    // ---- Step 3: WAIT + DOWNLOAD ----
    // O JSVM do PocketBase (goja) é síncrono e não expõe setTimeout/Promise,
    // portanto o aguardo de 3s é feito de forma síncrona antes do download.
    const waitUntil = Date.now() + 3000
    while (Date.now() < waitUntil) {
      /* aguarda 3s antes de baixar o relatório */
    }

    let downloadStatus = 0
    let downloadPreview = ''

    try {
      const dlRes = $http.send({
        url:
          'https://financas.f360.com.br/PublicRelatorioAPI/Download?id=' +
          encodeURIComponent(reportId),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt },
        timeout: remaining(),
      })

      downloadStatus = dlRes.statusCode || 0

      if (downloadStatus === 204) {
        downloadPreview = 'Relatório ainda processando'
      } else {
        const bodyStr = dlRes.body ? String(dlRes.body) : ''
        let parsed = null
        try {
          parsed = JSON.parse(bodyStr)
        } catch (_) {
          parsed = null
        }
        if (parsed !== null) {
          downloadPreview = JSON.stringify(parsed).substring(0, 2000)
        } else {
          downloadPreview = bodyStr.substring(0, 2000)
        }
      }
    } catch (err) {
      downloadStatus = 0
      downloadPreview = 'Falha ao baixar o relatório.'
    }

    // ---- Step 4: RETURN ----
    return e.json(200, {
      step: 'complete',
      success: true,
      loginSuccess: true,
      reportId: reportId,
      reportOk: reportOk,
      downloadStatus: downloadStatus,
      downloadPreview: downloadPreview,
      error: '',
    })
  },
  $apis.requireAuth(),
)
