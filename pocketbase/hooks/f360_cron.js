// Cron job: */10 * * * * (a cada 10 minutos)
// Executa a mesma lógica do endpoint /backend/v1/f360/check-pending:
// lê F360_API_KEY, faz login no F360, consulta f360_syncs por registros
// "Aguardando" (created asc, limite 20), tenta baixar cada relatório e
// atualiza os registros. Nunca lança exceções não capturadas.
cronAdd('f360_check_pending', '*/10 * * * *', () => {
  try {
    const START = Date.now()
    const TOTAL_TIMEOUT = 28 // segundos

    function remaining() {
      const elapsed = (Date.now() - START) / 1000
      const r = TOTAL_TIMEOUT - elapsed
      return r > 1 ? r : 1
    }

    // ---- Lê F360_API_KEY ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (_) {
      apiKey = ''
    }

    // ---- Login ----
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
        console.log('[f360_cron] Falha ao autenticar com o F360.')
        return
      }
    } catch (err) {
      console.log('[f360_cron] Erro no login: ' + String(err))
      return
    }

    // ---- Consulta pendentes ----
    let records = []
    try {
      records = $app.findRecordsByFilter('f360_syncs', "status = 'Aguardando'", 'created', 20, 0)
    } catch (err) {
      console.log('[f360_cron] Erro ao consultar pendentes: ' + String(err))
      return
    }

    // ---- Loop de download ----
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const rid = rec.getString('report_id') || ''

      try {
        const dlRes = $http.send({
          url:
            'https://financas.f360.com.br/PublicRelatorioAPI/Download?id=' +
            encodeURIComponent(rid),
          method: 'GET',
          headers: { Authorization: 'Bearer ' + jwt },
          timeout: remaining(),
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
          const tent = (rec.getInt('tentativas') || 0) + 1
          rec.set('dados', dados)
          rec.set('status', 'Concluido')
          rec.set('tentativas', tent)
          rec.set('erro', '')
          $app.save(rec)
          continue
        }

        if (status === 404 || bodyStr.indexOf('Aguardando') !== -1) {
          const tent = (rec.getInt('tentativas') || 0) + 1
          rec.set('tentativas', tent)
          if (tent > 10) {
            rec.set('status', 'Erro')
            rec.set('erro', 'Excedido o limite de tentativas de download.')
          }
          $app.save(rec)
          continue
        }

        const tent = (rec.getInt('tentativas') || 0) + 1
        rec.set('tentativas', tent)
        rec.set('erro', 'Erro ao baixar relatório (HTTP ' + status + ').')
        $app.save(rec)
        continue
      } catch (err) {
        try {
          const tent = (rec.getInt('tentativas') || 0) + 1
          rec.set('tentativas', tent)
          rec.set('erro', 'Erro inesperado ao baixar o relatório.')
          $app.save(rec)
        } catch (_) {}
        continue
      }
    }
  } catch (err) {
    console.log('[f360_cron] Erro geral: ' + String(err))
  }
})
