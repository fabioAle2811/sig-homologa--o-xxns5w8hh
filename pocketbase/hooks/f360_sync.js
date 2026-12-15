// Server-side route: POST /backend/v1/f360/sync
// Dispara uma nova operação de sincronização de relatório gerencial do F360:
//   1. Lê F360_API_KEY e F360_WEBHOOK_URL dos segredos.
//   2. LOGIN em PublicLoginAPI/DoLogin (token = F360_API_KEY).
//   3. GENERATE em PublicRelatorioAPI/GerarRelatorio (Bearer JWT).
//   4. Cria um registro em f360_syncs com status "Aguardando".
//   5. Retorna success, sync_id, report_id, report_ok, webhook_enabled.
// Tempo total máximo: 28 segundos. Sem expor stack traces.
routerAdd(
  'POST',
  '/backend/v1/f360/sync',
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

    // ---- Step 1: ler segredos ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (err) {
      return e.json(200, { success: false, error: 'Falha ao autenticar com o F360.' })
    }

    let webhookUrl = ''
    try {
      webhookUrl = $os.getenv('F360_WEBHOOK_URL') || ''
    } catch (err) {
      webhookUrl = ''
    }
    const webhookEnabled = !!webhookUrl

    // ---- Step 2: LOGIN ----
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
        return e.json(200, { success: false, error: 'Falha ao autenticar com o F360.' })
      }
    } catch (err) {
      return e.json(200, { success: false, error: 'Falha ao autenticar com o F360.' })
    }

    // ---- Step 3: GENERATE REPORT ----
    const today = new Date()
    const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
    const dataInicio = fmtDate(sevenAgo)
    const dataFim = fmtDate(today)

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
          Data: dataInicio,
          Fim: dataFim,
          ModeloContabil: 'provisao',
          ModeloRelatorio: 'gerencial',
          ExtensaoDeArquivo: 'json',
          EnviarNotificacaoPorWebhook: webhookEnabled,
          URLNotificacao: webhookEnabled ? webhookUrl : '',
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

      if (!resultField) {
        return e.json(200, { success: false, error: 'Falha ao gerar relatório no F360.' })
      }

      reportId = String(resultField)
      reportOk = okField
    } catch (err) {
      return e.json(200, { success: false, error: 'Falha ao gerar relatório no F360.' })
    }

    // ---- Step 4: criar registro em f360_syncs ----
    let syncId = ''
    try {
      const col = $app.findCollectionByNameOrId('f360_syncs')
      const record = new Record(col)
      record.set('tipo', 'Relatorio Gerencial')
      record.set('status', 'Aguardando')
      record.set('report_id', reportId)
      record.set('data_inicio', dataInicio)
      record.set('data_fim', dataFim)
      record.set('tentativas', 0)
      record.set('webhook_recebido', false)
      $app.save(record)
      syncId = record.getId()
    } catch (err) {
      return e.json(200, { success: false, error: 'Falha ao registrar a sincronização.' })
    }

    // ---- Step 5: retornar ----
    return e.json(200, {
      success: true,
      sync_id: syncId,
      report_id: reportId,
      report_ok: reportOk,
      webhook_enabled: webhookEnabled,
    })
  },
  $apis.requireAuth(),
)
