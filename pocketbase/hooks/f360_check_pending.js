// Server-side route: POST /backend/v1/f360/check-pending
// Verifica sincronizações pendentes (status "Aguardando") e tenta baixá-las.
// Serve como gatilho manual e também é usado pela cron.
//   1. Lê F360_API_KEY e faz login no F360.
//   2. Consulta f360_syncs por registros "Aguardando" (created asc, limite 20).
//   3. Para cada um, tenta o download e atualiza o registro.
//   4. Retorna checked, completed, failed, remaining.
// Tempo total máximo: 28 segundos. Nunca expõe stack traces.
routerAdd(
  'POST',
  '/backend/v1/f360/check-pending',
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

    try {
      // ---- Step 1: login ----
      let apiKey = ''
      try {
        apiKey = $os.getenv('F360_API_KEY') || ''
      } catch (_) {
        apiKey = ''
      }

      let pendingCount = 0
      try {
        pendingCount = $app.countRecords('f360_syncs', "status = 'Aguardando'")
      } catch (_) {
        pendingCount = 0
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
            checked: 0,
            completed: 0,
            failed: 0,
            remaining: pendingCount,
            error: 'Falha ao autenticar com o F360.',
          })
        }
      } catch (err) {
        return e.json(200, {
          checked: 0,
          completed: 0,
          failed: 0,
          remaining: pendingCount,
          error: 'Falha ao autenticar com o F360.',
        })
      }

      // ---- Step 2: consultar pendentes ----
      let records = []
      try {
        records = $app.findRecordsByFilter('f360_syncs', "status = 'Aguardando'", 'created', 20, 0)
      } catch (_) {
        records = []
      }

      let checked = 0
      let completed = 0
      let failed = 0

      // ---- Step 3: loop de download ----
      for (let i = 0; i < records.length; i++) {
        checked++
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
            completed++
            continue
          }

          if (status === 404 || bodyStr.indexOf('Aguardando') !== -1) {
            const tent = (rec.getInt('tentativas') || 0) + 1
            rec.set('tentativas', tent)
            if (tent > 10) {
              rec.set('status', 'Erro')
              rec.set('erro', 'Excedido o limite de tentativas de download.')
              failed++
            }
            $app.save(rec)
            continue
          }

          // Outro erro HTTP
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

      // ---- Step 4: retornar ----
      let remainingCount = 0
      try {
        remainingCount = $app.countRecords('f360_syncs', "status = 'Aguardando'")
      } catch (_) {
        remainingCount = 0
      }

      return e.json(200, {
        checked: checked,
        completed: completed,
        failed: failed,
        remaining: remainingCount,
      })
    } catch (err) {
      return e.json(200, {
        checked: 0,
        completed: 0,
        failed: 0,
        remaining: 0,
        error: 'Erro inesperado ao verificar sincronizações pendentes.',
      })
    }
  },
  $apis.requireAuth(),
)
