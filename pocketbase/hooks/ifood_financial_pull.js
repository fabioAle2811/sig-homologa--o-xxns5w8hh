// Server-side route: POST /backend/v1/ifood/financial-pull
// Camada Financial — API oficial iFood (merchant-api.ifood.com.br).
// v4: helpers DENTRO do handler (lição ifGetSecret) + parseRes com
// decodeCharcodes (lição f360: res.body volta como charcodes).
// Token c/ cache (nunca regenerar antes de expirar — regra de homologação).
// Cron: 10h30 e 02h30 BRT. Orçamento: 24s.

routerAdd(
  'POST',
  '/backend/v1/ifood/financial-pull',
  function (e) {
    var IFOOD_BASE = 'https://merchant-api.ifood.com.br'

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

    // Ambiente da API: homologação (TEST) ou produção.
    // O header x-request-homologation SÓ pode ir em TEST — o blueprint é
    // explícito: conferir sua ausência nos requests de produção antes de
    // qualquer ativação. Secret IFOOD_ENV: 'prod' desliga; qualquer outro
    // valor (ou ausente) mantém TEST, que é o estado atual do app.
    var IFOOD_ENV = 'test'
    try {
      var envRaw = String(getSecret('IFOOD_ENV') || '')
        .trim()
        .toLowerCase()
      if (envRaw === 'prod' || envRaw === 'production') IFOOD_ENV = 'prod'
    } catch (_) {}
    var HOMOLOG_HEADER = IFOOD_ENV !== 'prod'

    function normKey(s) {
      var out = ''
      var str = String(s || '').toLowerCase()
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i)
        if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) out += str[i]
      }
      return out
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

    var homologFilialIdFallback = ''
    try {
      homologFilialIdFallback = String($os.getenv('IFOOD_HOMOLOG_FILIAL_ID') || '').trim()
    } catch (_) {}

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
      if (!col) {
        return { error: 'Coleção ifood_token_cache não existe (rodar migração 0210).' }
      }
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
            'Token HTTP ' + (res.statusCode || 0) + ': ' + String(res.body || '').substring(0, 200),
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

    function invalidateToken() {
      try {
        var found = $app.findRecordsByFilter('ifood_token_cache', '', '', 1, 0)
        for (var i = 0; i < found.length; i++) {
          found[i].set('expires_at', '1970-01-01T00:00:00Z')
          $app.save(found[i])
        }
      } catch (_) {}
    }

    // sleep p/ backoff (JSVM nao tem timers — busy-wait curto, caminho raro)
    function sleepMs(ms) {
      var end = Date.now() + ms
      while (Date.now() < end) {}
    }
    // GET com Bearer + homologation header, renovação em 401 (1x) e
    // BACKOFF EXPONENCIAL em 429 (critério de homologação): 1s → 2s → 4s.
    function apiGet(path, query, tokenRef) {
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
              ? {
                  Authorization: 'Bearer ' + tokenRef.t,
                  'x-request-homologation': 'true',
                }
              : { Authorization: 'Bearer ' + tokenRef.t },
            timeout: 12,
          })
        } catch (err) {
          return { status: 0, json: null, error: String(err) }
        }
        if (res.statusCode === 401) {
          invalidateToken()
          var t2 = getToken()
          if (t2.error) return { status: 401, json: null, error: t2.error }
          tokenRef.t = t2.token
          continue
        }
        if (res.statusCode === 429 && attempt < delays.length) {
          try {
            report.rateLimit429 = (report.rateLimit429 || 0) + 1
          } catch (_) {}
          sleepMs(delays[attempt])
          attempt++
          continue
        }
        return { status: res.statusCode || 0, json: parseRes(res) }
      }
    }

    // ---- AUTH: superuser OU token de serviço ----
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
        var q = e.requestInfo().query || {}
        tokenHdr = String(q['token'] || '')
      } catch (_) {}
    }
    if (!authRecord && !isSuper && (!svc || tokenHdr !== svc)) {
      return e.json(401, { error: 'Token invalido' })
    }

    var START = Date.now()
    var BUDGET = 24000
    function outOfTime() {
      return Date.now() - START > BUDGET - 4000
    }

    var body = e.requestInfo().body || {}
    // settlements OPT-IN: repasses JÁ chegam no financial-events (categoria
    // Repasse iFood = crédito) — sintéticos por padrão DUPLICARIAM.
    var wantSettlements = body.settlements === true

    var inicio = String(body.inicio || '').trim()
    var fim = String(body.fim || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      var now2 = new Date()
      var ago = new Date(now2.getTime() - 7 * 24 * 60 * 60 * 1000)
      inicio = fmtDate(ago)
      fim = fmtDate(now2)
    }

    var report = {
      success: true,
      versao: 'v5',
      ambiente: IFOOD_ENV,
      homolog_header: HOMOLOG_HEADER,
      periodo: { inicio: inicio, fim: fim },
      merchants: [],
      events: { recebidos: 0, criados: 0, atualizados: 0, sem_filial: 0, erros: 0, paginas: 0 },
      settlements: { recebidos: 0, erros: 0 },
      error: '',
    }

    // Lookup de filiais carregado uma vez por run
    function stripAccents(s) {
      var map = {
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
        out += map[ch] !== undefined ? map[ch] : ch
      }
      return out
    }

    function normFilialText(s) {
      var noAcc = stripAccents(s)
      return noAcc.replace(/[^a-z0-9]/g, '')
    }

    var filiaisLookup = []
    try {
      var rawFiliais = $app.findRecordsByFilter('filiais', '', '', 0, 0) || []
      for (var fi = 0; fi < rawFiliais.length; fi++) {
        var fRec = rawFiliais[fi]
        var fId = String(fRec.id || '').trim()
        if (!fId) continue
        var fCnpjDigits = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
        var fNome = String(fRec.getString('nome') || '').trim()
        filiaisLookup.push({
          id: fId,
          nome: fNome,
          cnpjDigits: fCnpjDigits,
          normNome: normFilialText(fNome),
        })
      }
    } catch (errFil) {
      console.log('[ifood_fin_pull] Falha ao carregar filiais para lookup: ' + String(errFil))
    }

    function resolveFilialId(cnpj, label, merchantName) {
      var cnpjDigits = String(cnpj || '').replace(/\D/g, '')
      var exactLabel = String(label || '').trim()
      var exactName = String(merchantName || '').trim()

      // Prioridade 1: casamento de CNPJ contra o campo cnpj dos registros de filiais
      if (cnpjDigits) {
        for (var i = 0; i < filiaisLookup.length; i++) {
          if (filiaisLookup[i].cnpjDigits && filiaisLookup[i].cnpjDigits === cnpjDigits) {
            return filiaisLookup[i].id
          }
        }
      }

      // Prioridade 2: casamento exato do rótulo resolvido ou do nome do merchant contra o campo nome
      if (exactLabel) {
        for (var j = 0; j < filiaisLookup.length; j++) {
          if (filiaisLookup[j].nome === exactLabel) {
            return filiaisLookup[j].id
          }
        }
      }
      if (exactName) {
        for (var k = 0; k < filiaisLookup.length; k++) {
          if (filiaisLookup[k].nome === exactName) {
            return filiaisLookup[k].id
          }
        }
      }

      // Prioridade 3: formas normalizadas de ambas as strings (ignorar maiúsculas/minúsculas, acentos e espaços extras)
      var normLabel = normFilialText(exactLabel)
      var normMerchant = normFilialText(exactName)

      if (normLabel) {
        for (var l = 0; l < filiaisLookup.length; l++) {
          var targetNorm = filiaisLookup[l].normNome
          if (
            targetNorm &&
            (targetNorm === normLabel ||
              targetNorm.indexOf(normLabel) >= 0 ||
              normLabel.indexOf(targetNorm) >= 0)
          ) {
            return filiaisLookup[l].id
          }
        }
      }

      if (normMerchant) {
        for (var m = 0; m < filiaisLookup.length; m++) {
          var targetNorm2 = filiaisLookup[m].normNome
          if (
            targetNorm2 &&
            (targetNorm2 === normMerchant ||
              targetNorm2.indexOf(normMerchant) >= 0 ||
              normMerchant.indexOf(targetNorm2) >= 0)
          ) {
            return filiaisLookup[m].id
          }
        }
      }

      return ''
    }

    var tRef = { t: '' }
    var tk = getToken()
    if (tk.error) {
      return e.json(200, { success: false, error: tk.error })
    }
    tRef.t = tk.token

    var merchRes = apiGet('/merchant/v1.0/merchants', '', tRef)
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

    var merchantList = []
    for (var m = 0; m < merchants.length; m++) {
      var mc = merchants[m]
      var mcName = String(mc.name || mc.corporateName || '')
      var mcCnpj = String(mc.cnpj || mc.document || '')
      var filialLabel = resolveFilialMerchant(mcName, mcCnpj)
      var filialId = resolveFilialId(mcCnpj, filialLabel, mcName)
      merchantList.push({
        id: String(mc.id || ''),
        name: mcName,
        cnpj: mcCnpj,
        filialLabel: filialLabel,
        filialId: filialId,
      })
      report.merchants.push(
        mcName +
          ' → ' +
          (filialLabel || '?') +
          (filialId ? ' (' + filialId + ')' : ' (sem filial)'),
      )
    }

    var colEv = null
    try {
      colEv = $app.findCollectionByNameOrId('ifood_fin_events')
    } catch (err) {
      return e.json(200, {
        success: false,
        error: 'Coleção ifood_fin_events não existe (rodar migração 0209).',
      })
    }

    function upsertEvento(ev, merchantInfo) {
      // SCHEMA REAL financial-events (E2E 2026-10-10, loja de teste):
      // SEM id — identidade = reference.id || name|beginDate|valor|expectedDate
      // amount = OBJETO {value} (sinal: negativo=débito) | competence (não competencia)
      var amtObj = ev.amount
      var amtVal = amtObj && typeof amtObj === 'object' ? num(amtObj.value) : num(amtObj)
      var ref = ev.reference || {}
      var per = ev.period || {}
      var stl = ev.settlement || {}
      // E2E 2026-10-10: reference.id (GUID do pedido) NAO e unico por evento —
      // pagamento/comissao/subsidio do MESMO pedido compartilham o GUID e
      // colapsavam 28 eventos em 8 (perda de granularidade = criterio de
      // homologacao). Chave provada unica 28/28: id|categoria|valor
      // (fallback sem reference: name|beginDate|valor|expectedDate).
      // Item 1a (11/12/2026): a chave do fallback FICA em
      // name|beginDate|valor|expectedDate. Uma tentativa de incluir
      // period.idSaldo foi revertida: nesta massa os 3 "Cobrança Pacote
      // Anúncios" compartilham idSaldo (190190415) e diferem só no valor e no
      // beginDate — incluir idSaldo mudava a chave dos registros existentes e
      // criava 3 duplicatas a cada pull (provado 11/12/2026). A unicidade
      // desta massa vem do valor, que é diferente nos 3.
      var eid = String(ref.id || '')
        ? trunc(String(ref.id) + '|' + String(ev.name || '') + '|' + amtVal.toFixed(2), 64)
        : trunc(
            String(ev.name || 'ev') +
              '|' +
              String(per.beginDate || '') +
              '|' +
              amtVal.toFixed(2) +
              '|' +
              String(stl.expectedDate || ''),
            64,
          )
      if (!eid) {
        report.events.erros++
        return
      }

      var existing = null
      try {
        var found2 = $app.findRecordsByFilter(
          'ifood_fin_events',
          'evento_id = "' + eid.replace(/"/g, '') + '"',
          '',
          1,
          0,
        )
        if (found2 && found2.length > 0) existing = found2[0]
      } catch (_) {}

      // Se não existir (caminho de create), valida filial resolvida antes de criar
      var resolvedFilialId = ''
      if (!existing) {
        resolvedFilialId =
          merchantInfo.filialId ||
          resolveFilialId(merchantInfo.cnpj, merchantInfo.filialLabel, merchantInfo.name)
        if (!resolvedFilialId && homologFilialIdFallback) {
          resolvedFilialId = homologFilialIdFallback
          console.log(
            '[ifood_fin_pull] Fallback homologação aplicado: evento="' +
              eid +
              '", merchant="' +
              merchantInfo.name +
              '", cnpj="' +
              merchantInfo.cnpj +
              '" → filial=' +
              resolvedFilialId,
          )
        }
        if (!resolvedFilialId) {
          report.events.sem_filial++
          console.log(
            '[ifood_fin_pull] Falha na resolução de filial: merchant="' +
              merchantInfo.name +
              '", cnpj="' +
              merchantInfo.cnpj +
              '", rotulo="' +
              merchantInfo.filialLabel +
              '" — registro não criado.',
          )
          return
        }
      }

      var dir = amtVal < 0 ? 'DEBIT' : 'CREDIT'
      var cat = ev.category || {}
      var catName = String((cat && cat.name) || ev.name || ev.categoryName || '')
      var brutoStr = ''
      try {
        brutoStr = JSON.stringify(ev)
      } catch (_) {}
      var rec = {
        evento_id: trunc(eid, 64),
        merchant_id: trunc(merchantInfo.id, 64),
        filial: resolvedFilialId,
        direcao: dir,
        amount: Math.abs(amtVal),
        category_id: trunc(String(cat.id || ref.type || ''), 64),
        category_name: trunc(catName, 120),
        description: trunc(String(ev.description || ''), 300),
        created_at_event: trunc(String(ref.date || per.beginDate || ''), 40),
        payment_date: dateOnly(stl.expectedDate || ev.paymentDate),
        competencia: trunc(String(ev.competence || ev.competencia || ''), 7),
        order_id: trunc(String(ref.type === 'ORDER' ? ref.id : ''), 64),
        // Vocábulo do arquivo oficial: SIM / NAO (vazio = indeterminado).
        // Antes gravava 'true'/'false' e a tela, que filtra SIM/NAO, nao
        // achava nada — os 28 eventos apareciam como indeterminados.
        impacto_repasse: trunc(
          ev.hasTransferImpact === true ? 'SIM' : ev.hasTransferImpact === false ? 'NAO' : '',
          8,
        ),
        bruto: brutoStr && brutoStr.length > 3800 ? { _trunc: brutoStr.substring(0, 3800) } : ev,
        lote_id: 'ifood-fin-' + fmtDate(new Date(Date.now() - 3 * 3600 * 1000)),
      }

      try {
        if (existing) {
          var existingFilial = String(existing.get('filial') || '').trim()
          if (!existingFilial) {
            var resolvedFilialUpdate =
              merchantInfo.filialId ||
              resolveFilialId(merchantInfo.cnpj, merchantInfo.filialLabel, merchantInfo.name)
            if (!resolvedFilialUpdate && homologFilialIdFallback) {
              resolvedFilialUpdate = homologFilialIdFallback
              console.log(
                '[ifood_fin_pull] Fallback homologação aplicado: evento="' +
                  eid +
                  '", merchant="' +
                  merchantInfo.name +
                  '", cnpj="' +
                  merchantInfo.cnpj +
                  '" → filial=' +
                  resolvedFilialUpdate,
              )
            }
            if (!resolvedFilialUpdate) {
              report.events.sem_filial++
              console.log(
                '[ifood_fin_pull] Falha na resolução de filial (update): evento="' +
                  eid +
                  '", merchant="' +
                  merchantInfo.name +
                  '", cnpj="' +
                  merchantInfo.cnpj +
                  '", rotulo="' +
                  merchantInfo.filialLabel +
                  '" — registro não atualizado.',
              )
              return
            }
            existing.set('filial', resolvedFilialUpdate)
          }

          existing.set('amount', rec.amount)
          existing.set('payment_date', rec.payment_date)
          existing.set('competencia', rec.competencia)
          existing.set('bruto', rec.bruto)
          $app.save(existing)
          report.events.atualizados++
        } else {
          var novo = new Record(colEv)
          for (var kk in rec) novo.set(kk, rec[kk])
          novo.set('conciliado', false)
          novo.set('ativo', true)
          $app.save(novo)
          report.events.criados++
        }
      } catch (err) {
        console.log('[ifood_fin_pull] Erro no save do evento "' + eid + '": ' + String(err))
        // fallback: grava SEM bruto (json pode estourar maxSize) e com data normalizada
        try {
          if (existing) {
            existing.set('bruto', null)
            $app.save(existing)
            report.events.atualizados++
          } else {
            var nb = new Record(colEv)
            for (var k3 in rec) if (k3 !== 'bruto') nb.set(k3, rec[k3])
            nb.set('conciliado', false)
            nb.set('ativo', true)
            $app.save(nb)
            report.events.criados++
          }
        } catch (err2) {
          console.log('[ifood_fin_pull] Erro no fallback do evento "' + eid + '": ' + String(err2))
          report.events.erros++
        }
      }
    }

    for (var mi = 0; mi < merchantList.length; mi++) {
      if (outOfTime()) break
      var md = merchantList[mi]
      var page = 1
      var totalPages = 1
      while (page <= totalPages) {
        if (outOfTime()) break
        var q2 =
          'beginDateTime=' +
          encodeURIComponent(inicio + 'T00:00:00-03:00') +
          '&endDateTime=' +
          encodeURIComponent(fim + 'T23:59:59-03:00') +
          '&page=' +
          page +
          '&size=100'
        var r2 = apiGet('/financial/v3.0/merchants/' + md.id + '/financial-events', q2, tRef)
        if (r2.status !== 200) {
          report.events.erros++
          break
        }
        var j2 = r2.json
        if (!j2) break
        if (Array.isArray(j2)) j2 = { events: j2 }
        // API real: hasNextPage (sem totalPages; size limitado a 100)
        if (j2.hasNextPage === true) totalPages = page + 1
        else totalPages = page
        var events = j2.financialEvents || j2.events || j2.items || j2.data || []
        for (var ei = 0; ei < events.length; ei++) {
          upsertEvento(events[ei], md)
          report.events.recebidos++
        }
        page++
        if (events.length === 0) break
      }
    }

    if (wantSettlements && !outOfTime()) {
      for (var si = 0; si < merchantList.length; si++) {
        var sd = merchantList[si]
        var qs = 'beginPaymentDate=' + inicio + '&endPaymentDate=' + fim
        var rs = apiGet('/financial/v3.0/merchants/' + sd.id + '/settlements', qs, tRef)
        if (rs.status !== 200) {
          report.settlements.erros++
          continue
        }
        var js = rs.json
        if (js && js.settlements && js.settlements.length > 0) {
          report.settlements.recebidos += js.settlements.length
          for (var z = 0; z < js.settlements.length; z++) {
            var st = js.settlements[z]
            var stId =
              'stl-' +
              String(st.id || st.settlementId || sd.id + '-' + dateOnly(st.paymentDate || ''))
            upsertEvento(
              {
                id: stId,
                balanceType: 'CREDIT',
                amount: num(st.amount || st.value),
                description: 'Repasse iFood (settlement)',
                paymentDate: st.paymentDate || st.date || '',
                category: { id: 'SETTLEMENT', name: 'Repasse iFood' },
              },
              sd,
            )
          }
        }
      }
    }

    console.log(
      '[ifood_fin_pull] events=' +
        report.events.recebidos +
        ' (+' +
        report.events.criados +
        '/~' +
        report.events.atualizados +
        ')' +
        ' settlements=' +
        report.settlements.recebidos +
        ' erros=' +
        (report.events.erros + report.settlements.erros),
    )
    return e.json(200, report)
  },
  $apis.requireAuth(),
)

cronAdd('ifood_financial_pull', '30 5,13 * * *', function () {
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
      console.log('[ifood_fin_pull cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }
    var res = $http.send({
      url: baseUrl + '/backend/v1/ifood/financial-pull',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: suToken,
      },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[ifood_fin_pull cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[ifood_fin_pull cron] Erro: ' + String(err))
  }
})
