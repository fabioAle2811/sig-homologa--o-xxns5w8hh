// Server-side route: POST /backend/v1/f360/webhook
// Recebe notificações do F360 quando um relatório está pronto para download.
// Sempre retorna HTTP 200 (para o F360 não reenviar).
//   1. Extrai o report ID do corpo (JSON: Result/Id/ReportId/reportId/id,
//      ou URL-encoded: id/report_id).
//   2. Busca registro em f360_syncs com report_id correspondente e
//      status "Aguardando".
//   3. Marca webhook_recebido=true e tenta baixar o relatório.
//   4. Atualiza o registro com status "Concluido" ou mantém "Aguardando".
// Nunca expõe stack traces.
routerAdd('POST', '/backend/v1/f360/webhook', (e) => {
  try {
    // ---- Step 1: extrair report ID ----
    let reportId = ''
    const rawBody = e.requestInfo().body

    // Tenta JSON
    let parsed = null
    try {
      parsed = JSON.parse(rawBody)
    } catch (_) {
      parsed = null
    }

    if (parsed && typeof parsed === 'object') {
      const candidates = ['Result', 'Id', 'ReportId', 'reportId', 'id']
      for (let i = 0; i < candidates.length; i++) {
        const v = parsed[candidates[i]]
        if (v !== undefined && v !== null && String(v) !== '') {
          reportId = String(v)
          break
        }
      }
    }

    // Tenta URL-encoded se nada encontrado
    if (!reportId && typeof rawBody === 'string') {
      try {
        const params = rawBody.split('&')
        for (let i = 0; i < params.length; i++) {
          const eq = params[i].split('=')
          const key = decodeURIComponent(eq[0].replace(/\+/g, ' '))
          const val =
            eq.length > 1 ? decodeURIComponent(eq.slice(1).join('=').replace(/\+/g, ' ')) : ''
          if (key === 'id' || key === 'report_id') {
            reportId = val
            break
          }
        }
      } catch (_) {}
    }

    if (!reportId) {
      return e.json(200, { received: true, processed: false })
    }

    // ---- Step 2: buscar sync correspondente ----
    let syncRecord = null
    try {
      syncRecord = $app.findFirstRecordByFilter(
        'f360_syncs',
        "report_id = {:rid} && status = 'Aguardando'",
        { rid: reportId },
      )
    } catch (_) {
      syncRecord = null
    }

    if (!syncRecord) {
      return e.json(200, {
        received: true,
        processed: false,
        reason: 'No matching sync record found.',
      })
    }

    // ---- Step 3: marcar webhook recebido ----
    try {
      syncRecord.set('webhook_recebido', true)
      $app.save(syncRecord)
    } catch (_) {}

    // ---- Step 4: baixar o relatório ----
    try {
      let apiKey = ''
      try {
        apiKey = $os.getenv('F360_API_KEY') || ''
      } catch (_) {
        apiKey = ''
      }

      // Login
      let jwt = ''
      const loginRes = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: 28,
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
        const tent = (syncRecord.getInt('tentativas') || 0) + 1
        syncRecord.set('tentativas', tent)
        syncRecord.set('erro', 'Falha ao autenticar com o F360 para download.')
        $app.save(syncRecord)
        return e.json(200, { received: true, processed: true, status: 'Aguardando' })
      }

      // Download
      const rid = syncRecord.getString('report_id') || reportId
      const dlRes = $http.send({
        url:
          'https://financas.f360.com.br/PublicRelatorioAPI/Download?id=' + encodeURIComponent(rid),
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt },
        timeout: 28,
      })

      const status = dlRes.statusCode || 0
      const bodyStr = dlRes.body ? String(dlRes.body) : ''

      if (status === 200) {
        let dados = null
        try {
          dados = JSON.parse(bodyStr)
        } catch (_) {
          dados = bodyStr
        }
        const tent = (syncRecord.getInt('tentativas') || 0) + 1
        syncRecord.set('dados', dados)
        syncRecord.set('status', 'Concluido')
        syncRecord.set('tentativas', tent)
        syncRecord.set('erro', '')
        $app.save(syncRecord)
        return e.json(200, { received: true, processed: true, status: 'Concluido' })
      }

      if (status === 404 || bodyStr.indexOf('Aguardando') !== -1) {
        const tent = (syncRecord.getInt('tentativas') || 0) + 1
        syncRecord.set('tentativas', tent)
        $app.save(syncRecord)
        return e.json(200, { received: true, processed: true, status: 'Aguardando' })
      }

      // Outro erro HTTP
      const tent = (syncRecord.getInt('tentativas') || 0) + 1
      syncRecord.set('tentativas', tent)
      syncRecord.set('erro', 'Erro ao baixar relatório (HTTP ' + status + ').')
      $app.save(syncRecord)
      return e.json(200, { received: true, processed: true, status: 'Aguardando' })
    } catch (err) {
      try {
        const tent = (syncRecord.getInt('tentativas') || 0) + 1
        syncRecord.set('tentativas', tent)
        syncRecord.set('erro', 'Erro inesperado ao processar o webhook.')
        $app.save(syncRecord)
      } catch (_) {}
      return e.json(200, { received: true, processed: true, status: 'Aguardando' })
    }
  } catch (err) {
    return e.json(200, { received: true, processed: false })
  }
})
