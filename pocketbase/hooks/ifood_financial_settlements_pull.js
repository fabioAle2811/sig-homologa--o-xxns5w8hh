// Server-side route: POST /backend/v1/ifood/financial-settlements-pull
//
// Família SETTLEMENTS do Financial v3 do iFood. Item 3 da prontidão (11/12/2026).
//
// Contrato medido na API (ver comentário da migração 1733000014):
//   GET /financial/v3.0/merchants/{merchantId}/settlements
//       ?beginPaymentDate=YYYY-MM-DD&endPaymentDate=YYYY-MM-DD
//   (também aceita beginCalculationDate/endCalculationDate; em TEST a API
//    devolve a mesma janela nos dois casos — mesmo defeito de Sales)
//
// ⚠️ DOIS PERIGOS, os dois medidos:
//   1. Somar TODOS os closingItems DOBRA o valor: os originDetails do REPASSE
//      são os mesmos saldos que aparecem como itens de topo (139,00 e -16,99,
//      com o MESMO id). Só type=REPASSE conta como repasse.
//   2. IDs repetidos entre REGISTRO_RECEBIVEIS e RENEGOCIADA são legítimos.
//      A chave única é (settlement_periodo | item_id | tipo), nunca o id só.
//
// LIÇÕES APLICADAS (custaram 4 builds em Sales):
//   - lógica INLINE no callback (JSVM roda cada callback em pool separado);
//   - try/catch externo (senão 200 com 0 bytes);
//   - nomes de contador declarados == nomes usados (undefined++ -> NaN);
//   - `filial` é RELAÇÃO para filiais (id).

routerAdd(
  'POST',
  '/backend/v1/ifood/financial-settlements-pull',
  function (e) {
    try {
      var IFOOD_BASE = 'https://merchant-api.ifood.com.br'

      var report = {
        success: true,
        versao: 'v1',
        familia: 'settlements',
        ambiente: '',
        homolog_header: false,
        periodo: { inicio: '', fim: '' },
        merchants: [],
        settlements: {
          periodos: 0,
          componentes: 0,
          repasses: 0,
          criados: 0,
          atualizados: 0,
          sem_filial: 0,
          erros: 0,
          erro_msg: '',
        },
        soma_repasse: 0,
        soma_todos_itens: 0,
        balance_declarado: 0,
        cobertura: [],
        error: '',
      }

      function getSecret(key) {
        try {
          var v = $secrets.get(key)
          if (v) return v
        } catch (_) {}
        try {
          var v2 = $os.getenv(key)
          if (v2) return v2
        } catch (_) {}
        return ''
      }

      function num(v) {
        if (v === null || v === undefined || v === '') return 0
        var n = parseFloat(String(v).replace(',', '.'))
        return isNaN(n) ? 0 : n
      }

      function fmtDate(d) {
        return (
          d.getFullYear() +
          '-' +
          String(d.getMonth() + 1).padStart(2, '0') +
          '-' +
          String(d.getDate()).padStart(2, '0')
        )
      }

      function dateOnly(s) {
        var m = String(s || '').match(/\d{4}-\d{2}-\d{2}/)
        return m ? m[0] : ''
      }

      function trunc(s, n) {
        var v = String(s || '')
        return v.length > n ? v.substring(0, n) : v
      }

      function decodeCharcodes(s) {
        if (!s || !/^[\d,\s]+$/.test(String(s).substring(0, 40))) return s
        try {
          var parts = String(s).split(',')
          var out = ''
          for (var i = 0; i < parts.length; i++) {
            if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
          }
          if (out.charCodeAt(0) === 0xfeff) out = out.substring(1)
          return out
        } catch (_) {
          return s
        }
      }

      function parseRes(res) {
        if (!res) return null
        try {
          if (res.json) return res.json
        } catch (_) {}
        var body = decodeCharcodes(String(res.body || ''))
        if (!body) return null
        try {
          return JSON.parse(body)
        } catch (_) {
          return null
        }
      }

      function normKey(s) {
        var out = ''
        var str = String(s || '').toLowerCase()
        for (var i = 0; i < str.length; i++) {
          var c = str.charCodeAt(i)
          if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) out += str[i]
        }
        return out
      }

      function stripAccents(s) {
        var acentos = {
          á: 'a',
          à: 'a',
          ã: 'a',
          â: 'a',
          ä: 'a',
          é: 'e',
          è: 'e',
          ê: 'e',
          ë: 'e',
          í: 'i',
          ì: 'i',
          î: 'i',
          ï: 'i',
          ó: 'o',
          ò: 'o',
          õ: 'o',
          ô: 'o',
          ö: 'o',
          ú: 'u',
          ù: 'u',
          û: 'u',
          ü: 'u',
          ç: 'c',
          ñ: 'n',
        }
        var str = String(s || '').toLowerCase()
        var out = ''
        for (var i = 0; i < str.length; i++) {
          var ch = str[i]
          out += acentos[ch] !== undefined ? acentos[ch] : ch
        }
        return out
      }

      function normFilialText(s) {
        return stripAccents(s).replace(/[^a-z0-9]/g, '')
      }

      var FILIAIS_CNPJ = {
        23875111000147: 'Santo Disco',
        26894096000172: 'Spazio',
        68073996000107: 'BSide',
      }

      function resolveFilialMerchant(name, cnpj) {
        var d = String(cnpj || '').replace(/\D/g, '')
        if (d && FILIAIS_CNPJ[d]) return FILIAIS_CNPJ[d]
        var n = normKey(name)
        if (n.indexOf('santodisco') >= 0) return 'Santo Disco'
        if (n.indexOf('spazio') >= 0) return 'Spazio'
        if (n.indexOf('bside') >= 0) return 'BSide'
        return ''
      }

      var IFOOD_ENV = 'test'
      try {
        var envRaw = String(getSecret('IFOOD_ENV') || '')
          .trim()
          .toLowerCase()
        if (envRaw === 'prod' || envRaw === 'production') IFOOD_ENV = 'prod'
      } catch (_) {}
      var HOMOLOG_HEADER = IFOOD_ENV !== 'prod'

      var START = Date.now()
      var BUDGET = 24000
      function outOfTime() {
        return Date.now() - START > BUDGET - 4000
      }

      var tRef = { t: '' }

      function invalidateToken() {
        try {
          var found = $app.findRecordsByFilter('ifood_token_cache', '', '', 1, 0)
          for (var i = 0; i < found.length; i++) {
            found[i].set('expires_at', '1970-01-01T00:00:00Z')
            $app.save(found[i])
          }
        } catch (_) {}
      }

      function getToken() {
        var clientId = getSecret('IFOOD_DEV_CLIENT_ID')
        var clientSecret = getSecret('IFOOD_DEV_CLIENT_SECRET')
        if (!clientId || !clientSecret) {
          return { error: 'IFOOD_DEV_CLIENT_ID/SECRET ausentes nos segredos.' }
        }
        var col = null
        try {
          col = $app.findCollectionByNameOrId('ifood_token_cache')
        } catch (_) {}
        if (!col) return { error: 'Coleção ifood_token_cache não existe (migração 0210).' }

        var now = new Date()
        var cached = null
        try {
          var found = $app.findRecordsByFilter('ifood_token_cache', '', '', 1, 0)
          if (found && found.length > 0) cached = found[0]
        } catch (_) {}
        if (cached) {
          var exp = cached.get('expires_at')
          if (exp && new Date(exp).getTime() > now.getTime() + 120000) {
            return { token: cached.get('token') }
          }
        }
        var res = null
        try {
          res = $http.send({
            url: IFOOD_BASE + '/authentication/v1.0/oauth/token',
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body:
              'grantType=client_credentials&clientId=' +
              encodeURIComponent(clientId) +
              '&clientSecret=' +
              encodeURIComponent(clientSecret),
            timeout: 10,
          })
        } catch (err) {
          return { error: 'Erro no token: ' + String(err) }
        }
        var j = parseRes(res)
        if (!res.statusCode || res.statusCode !== 200 || !j || !j.accessToken) {
          return {
            error:
              'Token HTTP ' +
              (res.statusCode || 0) +
              ': ' +
              String(res.body || '').substring(0, 200),
          }
        }
        var expiresIn = num(j.expiresIn) || 21599
        var expAt = new Date(now.getTime() + expiresIn * 1000)
        if (cached) {
          cached.set('token', j.accessToken)
          cached.set('expires_at', expAt.toISOString())
          $app.save(cached)
        } else {
          var rec = new Record(col)
          rec.set('token', j.accessToken)
          rec.set('expires_at', expAt.toISOString())
          $app.save(rec)
        }
        return { token: j.accessToken }
      }

      function sleepMs(ms) {
        var end = Date.now() + ms
        while (Date.now() < end) {}
      }

      function apiGet(path, query) {
        var url = IFOOD_BASE + path
        if (query) url += '?' + query
        var delays = [1000, 2000, 4000]
        var attempt = 0
        while (true) {
          if (outOfTime()) return { status: 0, json: null, error: 'budget' }
          var res = null
          try {
            res = $http.send({
              url: url,
              method: 'GET',
              headers: HOMOLOG_HEADER
                ? { Authorization: 'Bearer ' + tRef.t, 'x-request-homologation': 'true' }
                : { Authorization: 'Bearer ' + tRef.t },
              timeout: 12,
            })
          } catch (err) {
            return { status: 0, json: null, error: String(err) }
          }
          if (res.statusCode === 401) {
            invalidateToken()
            var t2 = getToken()
            if (t2.error) return { status: 401, json: null, error: t2.error }
            tRef.t = t2.token
            continue
          }
          if (res.statusCode === 429 && attempt < delays.length) {
            sleepMs(delays[attempt])
            attempt++
            continue
          }
          return { status: res.statusCode || 0, json: parseRes(res), vazio: res.statusCode === 204 }
        }
      }

      var authRecord = e.requestInfo().auth
      var isSuper = false
      try {
        isSuper = authRecord && authRecord.collectionName === '_superusers'
      } catch (_) {}
      var svc = getSecret('IFOOD_FIN_PULL_TOKEN')
      var tokenHdr = ''
      try {
        var h = e.requestInfo().headers
        for (var k in h) {
          if (String(k).toLowerCase() === 'x-iftoken') {
            var v = h[k]
            tokenHdr = String(Object.prototype.toString.call(v) === '[object Array]' ? v[0] : v)
          }
        }
      } catch (_) {}
      if (!tokenHdr) {
        try {
          tokenHdr = String((e.requestInfo().query || {})['token'] || '')
        } catch (_) {}
      }
      if (!authRecord && !isSuper && (!svc || tokenHdr !== svc)) {
        return e.json(401, { error: 'Token invalido' })
      }

      var body = e.requestInfo().body || {}
      var inicio = String(body.inicio || '').trim()
      var fim = String(body.fim || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
        var now2 = new Date()
        var ago = new Date(now2.getTime() - 7 * 24 * 60 * 60 * 1000)
        inicio = fmtDate(ago)
        fim = fmtDate(now2)
      }
      if (inicio > fim) {
        var tmp = inicio
        inicio = fim
        fim = tmp
      }
      report.ambiente = IFOOD_ENV
      report.homolog_header = HOMOLOG_HEADER
      report.periodo = { inicio: inicio, fim: fim }

      var filiaisLookup = []
      try {
        var rawFiliais = $app.findRecordsByFilter('filiais', '', '', 0, 0) || []
        for (var fi = 0; fi < rawFiliais.length; fi++) {
          var fRec = rawFiliais[fi]
          var fId = String(fRec.id || '').trim()
          if (!fId) continue
          filiaisLookup.push({
            id: fId,
            nome: String(fRec.getString('nome') || '').trim(),
            cnpjDigits: String(fRec.getString('cnpj') || '').replace(/\D/g, ''),
            normNome: normFilialText(fRec.getString('nome')),
          })
        }
      } catch (errFil) {
        console.log('[ifood_fin_settlements] Falha ao carregar filiais: ' + String(errFil))
      }

      function resolveFilialId(cnpj, label, merchantName) {
        var cnpjDigits = String(cnpj || '').replace(/\D/g, '')
        if (cnpjDigits) {
          for (var i = 0; i < filiaisLookup.length; i++) {
            if (filiaisLookup[i].cnpjDigits && filiaisLookup[i].cnpjDigits === cnpjDigits) {
              return filiaisLookup[i].id
            }
          }
        }
        var alvos = [normFilialText(label), normFilialText(merchantName)]
        for (var a = 0; a < alvos.length; a++) {
          var alvo = alvos[a]
          if (!alvo) continue
          for (var j = 0; j < filiaisLookup.length; j++) {
            var t = filiaisLookup[j].normNome
            if (t && (t === alvo || t.indexOf(alvo) >= 0 || alvo.indexOf(t) >= 0)) {
              return filiaisLookup[j].id
            }
          }
        }
        return ''
      }

      var homologFilialIdFallback = ''
      try {
        homologFilialIdFallback = String(getSecret('IFOOD_HOMOLOG_FILIAL_ID') || '').trim()
      } catch (_) {}

      var tk = getToken()
      if (tk.error) return e.json(200, { success: false, error: tk.error })
      tRef.t = tk.token

      var merchRes = apiGet('/merchant/v1.0/merchants', '')
      if (merchRes.status !== 200) {
        return e.json(200, {
          success: false,
          step: 'merchants',
          error: 'HTTP ' + merchRes.status + ': ' + String(merchRes.error || ''),
        })
      }
      var merchants = merchRes.json
      if (!Array.isArray(merchants)) merchants = []
      if (merchants.length === 0) {
        return e.json(200, { success: false, error: 'Nenhum merchant acessível ao app.' })
      }

      var colStl = null
      try {
        colStl = $app.findCollectionByNameOrId('ifood_fin_settlements')
      } catch (_) {
        return e.json(200, {
          success: false,
          error: 'Coleção ifood_fin_settlements não existe (migração 1733000014).',
        })
      }

      for (var mi = 0; mi < merchants.length; mi++) {
        if (outOfTime()) break
        var mc = merchants[mi]
        var mcName = String(mc.name || mc.corporateName || '')
        var mcCnpj = String(mc.cnpj || mc.document || '')
        var filialLabel = resolveFilialMerchant(mcName, mcCnpj)
        var mFilialId = resolveFilialId(mcCnpj, filialLabel, mcName)
        var mId = String(mc.id || '')
        if (!mFilialId && homologFilialIdFallback) mFilialId = homologFilialIdFallback
        report.merchants.push(
          mcName +
            ' → ' +
            (filialLabel || '?') +
            (mFilialId ? ' (' + mFilialId + ')' : ' (sem filial)'),
        )

        var q =
          'beginPaymentDate=' +
          encodeURIComponent(inicio) +
          '&endPaymentDate=' +
          encodeURIComponent(fim)
        var r = apiGet('/financial/v3.0/merchants/' + mId + '/settlements', q)

        if (r.vazio) {
          report.cobertura.push(mcName + ': janela vazia (204)')
          continue
        }
        if (r.status !== 200) {
          report.settlements.erros++
          report.settlements.erro_msg = 'HTTP ' + r.status + ' ' + String(r.error || '')
          report.cobertura.push(mcName + ': HTTP ' + r.status)
          continue
        }

        var j = r.json || {}
        var balancePeriodo = num(j.balance)
        report.balance_declarado = balancePeriodo
        var lista = j.settlements || []
        report.settlements.periodos += lista.length
        report.cobertura.push(
          mcName + ': ' + lista.length + ' período(s), balance ' + balancePeriodo,
        )

        for (var si = 0; si < lista.length; si++) {
          var st = lista[si]
          var calcIni = dateOnly(st.startDateCalculation)
          var calcFim = dateOnly(st.endDateCalculation)
          var itens = st.closingItems || []

          for (var ii = 0; ii < itens.length; ii++) {
            var it = itens[ii]
            var itemId = String(it.id || '')
            if (!itemId) {
              report.settlements.erros++
              continue
            }
            var tipo = String(it.type || '')
            var eRepasse = tipo === 'REPASSE'
            var valor = num(it.amount)

            // chave ÚNICA: período + item + tipo (ids se repetem por desenho)
            var skey = trunc(mId + '|' + calcIni + '|' + calcFim + '|' + itemId + '|' + tipo, 120)

            report.settlements.componentes++
            report.soma_todos_itens = report.soma_todos_itens + valor
            if (eRepasse) {
              report.settlements.repasses++
              report.soma_repasse = report.soma_repasse + valor
            }

            var existing = null
            try {
              var found2 = $app.findRecordsByFilter(
                'ifood_fin_settlements',
                'settlement_key = "' + skey.replace(/"/g, '') + '"',
                '',
                1,
                0,
              )
              if (found2 && found2.length > 0) existing = found2[0]
            } catch (_) {}

            if (!existing && !mFilialId) {
              report.settlements.sem_filial++
              continue
            }

            var acc = it.accountDetails || {}
            var origens = it.originDetails || []

            var rec = {
              merchant_id: trunc(mId, 64),
              filial: mFilialId,
              item_id: trunc(itemId, 64),
              tipo: trunc(tipo, 40),
              e_repasse: eRepasse,
              valor: valor,
              status: trunc(it.status, 40),
              transaction_id: trunc(it.transactionId, 64),
              data_pagamento: dateOnly(it.paymentDate),
              calculo_inicio: calcIni,
              calculo_fim: calcFim,
              banco: trunc(acc.bankName, 80),
              banco_codigo: trunc(acc.bankNumber, 10),
              agencia: trunc(acc.branchCode, 20),
              conta: trunc(acc.accountNumber, 30),
              conta_digito: trunc(acc.accountDigit, 5),
              documento: trunc(acc.documentNumber, 20),
              repasse_id: eRepasse ? '' : trunc(itemId, 64),
              id_saldo: trunc((origens[0] || {}).idSaldo || '', 40),
              origens: origens,
              balance_periodo: balancePeriodo,
              lote_id: 'ifood-stl-' + fmtDate(new Date(Date.now() - 3 * 3600 * 1000)),
            }

            // para componentes que NÃO são REPASSE, descobrir a qual repasse
            // pertencem: o REPASSE do mesmo período lista o id em originDetails
            if (!eRepasse) {
              for (var qi = 0; qi < itens.length; qi++) {
                var cand = itens[qi]
                if (String(cand.type) !== 'REPASSE') continue
                var od = cand.originDetails || []
                for (var oi = 0; oi < od.length; oi++) {
                  if (String(od[oi].id) === itemId) {
                    rec.repasse_id = trunc(String(cand.id || ''), 64)
                    break
                  }
                }
                if (rec.repasse_id) break
              }
            }

            var brutoStr = ''
            try {
              brutoStr = JSON.stringify(it)
            } catch (_) {}
            if (brutoStr) {
              rec.bruto = brutoStr.length > 5800 ? { _trunc: brutoStr.substring(0, 5800) } : it
            }

            try {
              if (existing) {
                for (var kk in rec) existing.set(kk, rec[kk])
                $app.save(existing)
                report.settlements.atualizados++
              } else {
                var novo = new Record(colStl)
                novo.set('settlement_key', skey)
                for (var k2 in rec) novo.set(k2, rec[k2])
                novo.set('ativo', true)
                $app.save(novo)
                report.settlements.criados++
              }
            } catch (errS) {
              report.settlements.erro_msg = String(errS).substring(0, 300)
              console.log('[ifood_fin_settlements] Erro ao salvar ' + skey + ': ' + String(errS))
              report.settlements.erros++
            }
          }
        }
      }

      // Conferência da armadilha: o que é repasse tem de casar com o balance.
      report.soma_repasse = Math.round(report.soma_repasse * 100) / 100
      report.soma_todos_itens = Math.round(report.soma_todos_itens * 100) / 100
      report.balance_declarado = Math.round(report.balance_declarado * 100) / 100

      console.log(
        '[ifood_fin_settlements] periodos=' +
          report.settlements.periodos +
          ' componentes=' +
          report.settlements.componentes +
          ' repasses=' +
          report.settlements.repasses +
          ' soma_repasse=' +
          report.soma_repasse +
          ' balance=' +
          report.balance_declarado,
      )
      return e.json(200, report)
    } catch (errFatal) {
      console.log('[ifood_fin_settlements] FATAL: ' + String(errFatal))
      try {
        return e.json(500, {
          success: false,
          error: 'FATAL: ' + String(errFatal).substring(0, 500),
        })
      } catch (_) {
        return null
      }
    }
  },
  $apis.requireAuth(),
)

cronAdd('ifood_financial_settlements_pull', '50 5,13 * * *', function () {
  try {
    var baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {}
    if (!baseUrl) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
    baseUrl = String(baseUrl).replace(/\/+$/, '')
    var suToken = ''
    try {
      suToken = $secrets.get('PB_SUPERUSER_TOKEN') || ''
    } catch (_) {}
    if (!suToken) {
      console.log('[ifood_fin_settlements cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }
    var res = $http.send({
      url: baseUrl + '/backend/v1/ifood/financial-settlements-pull',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: suToken },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[ifood_fin_settlements cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[ifood_fin_settlements cron] Erro: ' + String(err))
  }
})
