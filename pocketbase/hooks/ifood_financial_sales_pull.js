// Server-side route: POST /backend/v1/ifood/financial-sales-pull
//
// Família SALES do Financial v3 do iFood (merchant-api.ifood.com.br).
// Item 2 da prontidão Financial (11/12/2026).
//
// CONTRATO (doc oficial, verificado 11/12/2026):
//   GET /financial/v3.0/merchants/{merchantId}/sales
//       ?beginSalesDate=YYYY-MM-DD&endSalesDate=YYYY-MM-DD&page=N
//   - páginas ZERO-INDEXED (começa em 0). financial-events, settlements e
//     anticipations são one-indexed — trocar pula a primeira página calado.
//   - `size` FIXO em 100 (não configurável).
//   - janela máxima de 90 dias.
//   - `total` e `pageCount` conferem a cobertura.
//   - 204 No Content = janela vazia (não é erro).
//
// DEFEITO DO AMBIENTE TEST (medido 11/12/2026): a API ignora
// beginSalesDate/endSalesDate (devolve sempre a janela de 01/08/2025) e
// declara total=2 entregando 1 venda. Cada linha guarda `cobertura` e o
// relatório expõe a lacuna — homologação exige declarar, nunca esconder.
//
// LIÇÕES DE BUILD (11/12/2026):
//   - Toda a lógica fica INLINE no callback: o JSVM do PocketBase executa
//     cada callback num pool separado, então função declarada no topo do
//     arquivo dá ReferenceError em runtime ("Hook scoping error" no QA).
//   - `filial` é RELAÇÃO para `filiais` (id), não select com o nome.
//   - Sem try/catch externo, uma exceção no meio devolve HTTP 200 com 0 bytes.
//   - `undefined++` vira NaN e o e.json falha ao serializar ("cannot marshal
//     from Go float64 ... NaN"). Contadores: nome declarado == nome usado.

routerAdd(
  'POST',
  '/backend/v1/ifood/financial-sales-pull',
  function (e) {
    try {
      var IFOOD_BASE = 'https://merchant-api.ifood.com.br'

      var report = {
        success: true,
        versao: 'v2',
        familia: 'sales',
        ambiente: '',
        homolog_header: false,
        periodo: { inicio: '', fim: '' },
        merchants: [],
        sales: {
          recebidas: 0,
          criadas: 0,
          atualizadas: 0,
          sem_filial: 0,
          erros: 0,
          paginas: 0,
          erro_msg: '',
        },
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
        console.log('[ifood_fin_sales] Falha ao carregar filiais: ' + String(errFil))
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

      var colSales = null
      try {
        colSales = $app.findCollectionByNameOrId('ifood_fin_sales')
      } catch (_) {
        return e.json(200, {
          success: false,
          error: 'Coleção ifood_fin_sales não existe (migração 1733000012).',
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
        report.merchants.push(
          mcName +
            ' → ' +
            (filialLabel || '?') +
            (mFilialId ? ' (' + mFilialId + ')' : ' (sem filial)'),
        )

        var page = 0
        var pageCount = 1
        var totalDeclarado = 0
        var coletadas = 0

        while (page < pageCount) {
          if (outOfTime()) break
          var q =
            'beginSalesDate=' +
            encodeURIComponent(inicio) +
            '&endSalesDate=' +
            encodeURIComponent(fim) +
            '&page=' +
            page
          var r = apiGet('/financial/v3.0/merchants/' + mId + '/sales', q)

          if (r.vazio) {
            report.cobertura.push(mcName + ': janela vazia (204)')
            break
          }
          if (r.status !== 200) {
            report.sales.erros++
            report.sales.erro_msg = 'HTTP ' + r.status + ' ' + String(r.error || '')
            report.cobertura.push(mcName + ': HTTP ' + r.status + ' na página ' + page)
            break
          }

          var j = r.json || {}
          if (page === 0) {
            totalDeclarado = num(j.total)
            pageCount = num(j.pageCount) || 1
          }

          var vendas = j.sales || []
          for (var vi = 0; vi < vendas.length; vi++) {
            var sale = vendas[vi]
            var sid = String(sale.id || '')
            if (!sid) {
              report.sales.erros++
              continue
            }

            var resolvedFilialId = mFilialId || resolveFilialId(mcCnpj, filialLabel, mcName)
            if (!resolvedFilialId && homologFilialIdFallback) {
              resolvedFilialId = homologFilialIdFallback
            }

            var existing = null
            try {
              var found2 = $app.findRecordsByFilter(
                'ifood_fin_sales',
                'sale_id = "' + sid.replace(/"/g, '') + '"',
                '',
                1,
                0,
              )
              if (found2 && found2.length > 0) existing = found2[0]
            } catch (_) {}

            if (!existing && !resolvedFilialId) {
              report.sales.sem_filial++
              continue
            }

            var gv = sale.saleGrossValue || {}
            var cesta = num(gv.bag)
            var entrega = num(gv.deliveryFee)
            var taxaServicoVenda = num(gv.serviceFee)
            var bruto = cesta + entrega

            var ben = sale.benefits || {}
            var benIfood = 0
            var benLoja = 0
            var benExt = 0
            var benChain = 0
            var listaBen = ben.benefits || []
            for (var bi = 0; bi < listaBen.length; bi++) {
              var sp = (listaBen[bi] || {}).sponsorships || []
              for (var si = 0; si < sp.length; si++) {
                var nomeSp = String(sp[si].name || '').toUpperCase()
                var valSp = num(sp[si].value)
                if (nomeSp === 'IFOOD') benIfood += valSp
                else if (nomeSp === 'MERCHANT') benLoja += valSp
                else if (nomeSp === 'EXTERNAL') benExt += valSp
                else if (nomeSp === 'CHAIN') benChain += valSp
              }
            }

            var bs = sale.billingSummary || {}
            var entradas = bs.billingEntries || []
            var comissao = 0
            var taxaTransacao = 0
            var taxaServico = 0
            var subsidio = 0
            for (var ei = 0; ei < entradas.length; ei++) {
              var nm = String(entradas[ei].name || '')
              var vl = num(entradas[ei].value)
              if (nm === 'ORDER_COMMISSION') comissao += vl
              else if (nm === 'PAYMENT_TRANSACTION_FEE') taxaTransacao += vl
              else if (nm === 'SERVICE_FEE') taxaServico += vl
              else if (nm === 'IFOOD_SUBSIDY') subsidio += vl
            }

            var pay = sale.payments || {}
            var metodos = pay.methods || []
            var m0 = metodos.length > 0 ? metodos[0] : {}

            var rec = {
              short_id: trunc(sale.shortId, 16),
              merchant_id: trunc(mId, 64),
              merchant_ref_id: trunc(String((sale.merchant || {}).id || ''), 64),
              filial: resolvedFilialId,
              status: trunc(sale.currentStatus, 40),
              tipo: trunc(sale.type, 40),
              categoria: trunc(sale.category, 40),
              canal: trunc(sale.salesChannel, 40),
              criado_em: String(sale.createdAt || ''),
              data_venda: dateOnly(sale.createdAt),
              valor_cesta: cesta,
              valor_entrega: entrega,
              valor_taxa_servico: taxaServicoVenda,
              valor_bruto: bruto,
              valor_beneficios: num(ben.totalValue),
              beneficio_ifood: benIfood,
              beneficio_loja: benLoja,
              beneficio_externo: benExt,
              beneficio_chain: benChain,
              saldo_venda: num(bs.saleBalance),
              comissao: comissao,
              taxa_transacao: taxaTransacao,
              taxa_servico: taxaServico,
              subsidio: subsidio,
              pgto_metodo: trunc(m0.method, 60),
              pgto_tipo: trunc(m0.type, 40),
              pgto_valor: num(m0.value),
              pgto_responsavel: trunc(m0.liability, 40),
              lote_id: 'ifood-sales-' + fmtDate(new Date(Date.now() - 3 * 3600 * 1000)),
            }

            var brutoStr = ''
            try {
              brutoStr = JSON.stringify(sale)
            } catch (_) {}
            if (brutoStr) {
              rec.bruto = brutoStr.length > 5800 ? { _trunc: brutoStr.substring(0, 5800) } : sale
            }

            try {
              if (existing) {
                if (!String(existing.get('filial') || '').trim() && resolvedFilialId) {
                  existing.set('filial', resolvedFilialId)
                }
                for (var kk in rec) existing.set(kk, rec[kk])
                $app.save(existing)
                report.sales.atualizadas++
              } else {
                var novo = new Record(colSales)
                novo.set('sale_id', sid)
                for (var k2 in rec) novo.set(k2, rec[k2])
                novo.set('ativo', true)
                $app.save(novo)
                report.sales.criadas++
              }
            } catch (errS) {
              report.sales.erro_msg = String(errS).substring(0, 300)
              console.log('[ifood_fin_sales] Erro ao salvar ' + sid + ': ' + String(errS))
              try {
                var nb = new Record(colSales)
                nb.set('sale_id', sid)
                for (var k3 in rec) {
                  if (k3 !== 'bruto') nb.set(k3, rec[k3])
                }
                nb.set('ativo', true)
                $app.save(nb)
                report.sales.criadas++
              } catch (errS2) {
                console.log('[ifood_fin_sales] Erro no fallback ' + sid + ': ' + String(errS2))
                report.sales.erros++
              }
            }

            report.sales.recebidas++
            coletadas++
          }
          report.sales.paginas++
          if (vendas.length === 0) break
          page++
        }

        var cob = 'completa'
        if (totalDeclarado > coletadas) {
          cob = 'parcial: ' + coletadas + ' de ' + totalDeclarado
          report.cobertura.push(
            mcName + ': COBERTURA PARCIAL — ' + coletadas + ' de ' + totalDeclarado,
          )
        } else {
          report.cobertura.push(mcName + ': ' + coletadas + ' de ' + totalDeclarado)
        }

        try {
          var todasDoMerchant = $app.findRecordsByFilter(
            'ifood_fin_sales',
            'merchant_id = "' + mId.replace(/"/g, '') + '" && ativo = true',
            '',
            500,
            0,
          )
          for (var pi = 0; pi < todasDoMerchant.length; pi++) {
            todasDoMerchant[pi].set('cobertura', cob)
            $app.save(todasDoMerchant[pi])
          }
        } catch (_) {}
      }

      console.log(
        '[ifood_fin_sales] recebidas=' +
          report.sales.recebidas +
          ' criadas=' +
          report.sales.criadas +
          ' atualizadas=' +
          report.sales.atualizadas +
          ' erros=' +
          report.sales.erros,
      )
      return e.json(200, report)
    } catch (errFatal) {
      console.log('[ifood_fin_sales] FATAL: ' + String(errFatal))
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

cronAdd('ifood_financial_sales_pull', '45 5,13 * * *', function () {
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
      console.log('[ifood_fin_sales cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }
    var res = $http.send({
      url: baseUrl + '/backend/v1/ifood/financial-sales-pull',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: suToken },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[ifood_fin_sales cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[ifood_fin_sales cron] Erro: ' + String(err))
  }
})
