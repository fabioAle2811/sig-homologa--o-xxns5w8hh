// @deps pako@2.1.0
// Server-side route: POST /backend/v1/ifood/financial-reconciliation-pull
// Itens 5 e 6 do Financial v3 (11/12/2026). v5 com UTF-8 correto.
//
// CONTRATO MEDIDO:
//   GET  /reconciliation?competence=YYYY-MM  -> { downloadPath, createdAt }
//   POST /reconciliation/on-demand {competence} -> 202 { requestId }
//   GET  /reconciliation/on-demand/{requestId} -> created | processed | error
//
// O ARQUIVO: .csv.gz, separador ';', 32 colunas, UTF-8.
// Bateu ao centavo com o Blueprint: 271 lançamentos, 43 pedidos,
// SIM 977,63, NAO 245,29, total 1.222,92, 32 sem pedido.
//
// ARMADILHAS:
//  - CSV de verdade (pedido_detalhes tem ';' dentro do JSON);
//  - só `valor` é somável (valor_transacao se repete: soma 61.300,59);
//  - downloadPath é URL ASSINADA (sem Bearer, host validado);
//  - impacto vazio ≠ NAO;
//  - on-demand 202 é só aceite;
//  - pako exige Uint8Array (string rebenta "unknown compression method");
//  - o CSV é UTF-8: byte->char 1:1 vira 'CobranÃ§a' (corrigido na v5).

routerAdd(
  'POST',
  '/backend/v1/ifood/financial-reconciliation-pull',
  function (e) {
    try {
      var IFOOD_BASE = 'https://merchant-api.ifood.com.br'

      var report = {
        success: true,
        versao: 'v5',
        familia: 'reconciliation',
        ambiente: '',
        homolog_header: false,
        competencia: '',
        merchants: [],
        arquivo: {
          baixado: false,
          bytes_gz: 0,
          bytes: 0,
          linhas: 0,
          colunas: 0,
          hash: '',
          criados: 0,
          atualizados: 0,
          erros: 0,
          erro_msg: '',
        },
        on_demand: { solicitado: false, request_id: '', status: '', erro: '' },
        somas: { sim: 0, nao: 0, indeterminado: 0, total: 0, pedidos: 0, sem_pedido: 0 },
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

      function trunc(s, n) {
        var v = String(s || '')
        return v.length > n ? v.substring(0, n) : v
      }

      function dateOnly(s) {
        var m = String(s || '').match(/\d{4}-\d{2}-\d{2}/)
        return m ? m[0] : ''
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

      // Decodifica bytes UTF-8 em string JS. O JSVM nao tem TextDecoder e o
      // Buffer/`toString` do Node nao existe aqui. Sem isso, cada byte vira um
      // char e 'Cobrança' sai como 'CobranÃ§a' — o filtro e o grafico quebram.
      function utf8Decode(bytes) {
        var out = ''
        var i = 0
        var n = bytes.length
        while (i < n) {
          var b = bytes[i] & 0xff
          if (b < 0x80) {
            out += String.fromCharCode(b)
            i++
          } else if (b >= 0xc0 && b < 0xe0 && i + 1 < n) {
            var b1 = bytes[i + 1] & 0xff
            out += String.fromCharCode(((b & 0x1f) << 6) | (b1 & 0x3f))
            i += 2
          } else if (b >= 0xe0 && b < 0xf0 && i + 2 < n) {
            var b2 = bytes[i + 1] & 0xff
            var b3 = bytes[i + 2] & 0xff
            out += String.fromCharCode(((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f))
            i += 3
          } else if (b >= 0xf0 && i + 3 < n) {
            var b4 = bytes[i + 1] & 0xff
            var b5 = bytes[i + 2] & 0xff
            var b6 = bytes[i + 3] & 0xff
            var cp =
              (((b & 0x07) << 18) | ((b4 & 0x3f) << 12) | ((b5 & 0x3f) << 6) | (b6 & 0x3f)) -
              0x10000
            out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
            i += 4
          } else {
            out += String.fromCharCode(0xfffd)
            i++
          }
        }
        return out
      }

      function parseCsv(texto, sep) {
        var out = []
        var campo = ''
        var linha = []
        var aspas = false
        for (var i = 0; i < texto.length; i++) {
          var ch = texto[i]
          if (aspas) {
            if (ch === '"') {
              if (texto[i + 1] === '"') {
                campo += '"'
                i++
              } else {
                aspas = false
              }
            } else {
              campo += ch
            }
          } else {
            if (ch === '"') {
              aspas = true
            } else if (ch === sep) {
              linha.push(campo)
              campo = ''
            } else if (ch === '\n') {
              linha.push(campo)
              out.push(linha)
              linha = []
              campo = ''
            } else if (ch !== '\r') {
              campo += ch
            }
          }
        }
        if (campo !== '' || linha.length > 0) {
          linha.push(campo)
          out.push(linha)
        }
        return out
      }

      var IFOOD_ENV = 'test'
      try {
        var envRaw = String(getSecret('IFOOD_ENV') || '')
          .trim()
          .toLowerCase()
        if (envRaw === 'prod' || envRaw === 'production') IFOOD_ENV = 'prod'
      } catch (_) {}
      var HOMOLOG_HEADER = IFOOD_ENV !== 'prod'
      report.ambiente = IFOOD_ENV
      report.homolog_header = HOMOLOG_HEADER

      var START = Date.now()
      var BUDGET = 45000
      function outOfTime() {
        return Date.now() - START > BUDGET - 8000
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
          return { error: 'Token HTTP ' + (res.statusCode || 0) }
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

      function apiSend(path, method, bodyObj) {
        var url = IFOOD_BASE + path
        var delays = [1000, 2000, 4000]
        var attempt = 0
        while (true) {
          if (outOfTime()) return { status: 0, json: null, error: 'budget' }
          var headers = {}
          headers['Authorization'] = 'Bearer ' + tRef.t
          if (HOMOLOG_HEADER) headers['x-request-homologation'] = 'true'
          var payload = undefined
          if (bodyObj !== undefined && bodyObj !== null) {
            headers['Content-Type'] = 'application/json'
            payload = JSON.stringify(bodyObj)
          }
          var res = null
          try {
            res = $http.send({
              url: url,
              method: method,
              headers: headers,
              body: payload,
              timeout: 20,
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
          return { status: res.statusCode || 0, json: parseRes(res) }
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
      var comp = String(body.competencia || '').trim()
      if (!/^\d{4}-\d{2}$/.test(comp)) {
        var hoje = new Date(Date.now() - 3 * 3600 * 1000)
        var mesAnterior = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
        comp = mesAnterior.getFullYear() + '-' + String(mesAnterior.getMonth() + 1).padStart(2, '0')
      }
      report.competencia = comp

      var tk = getToken()
      if (tk.error) return e.json(200, { success: false, error: tk.error })
      tRef.t = tk.token

      var merchRes = apiSend('/merchant/v1.0/merchants', 'GET', null)
      if (merchRes.status !== 200) {
        return e.json(200, { success: false, step: 'merchants', error: 'HTTP ' + merchRes.status })
      }
      var merchants = merchRes.json
      if (!Array.isArray(merchants)) merchants = []
      if (merchants.length === 0) {
        return e.json(200, { success: false, error: 'Nenhum merchant acessível ao app.' })
      }

      var colRec = null
      try {
        colRec = $app.findCollectionByNameOrId('ifood_fin_reconciliation')
      } catch (_) {
        return e.json(200, {
          success: false,
          error: 'Coleção ifood_fin_reconciliation não existe (migração 1733000016).',
        })
      }

      var porCnpj = {}
      try {
        var fs = $app.findRecordsByFilter('filiais', '', '', 0, 0) || []
        for (var fi = 0; fi < fs.length; fi++) {
          var dg = String(fs[fi].getString('cnpj') || '').replace(/\D/g, '')
          if (dg) porCnpj[dg] = String(fs[fi].id)
        }
      } catch (_) {}
      var homologFilialIdFallback = ''
      try {
        homologFilialIdFallback = String(getSecret('IFOOD_HOMOLOG_FILIAL_ID') || '').trim()
      } catch (_) {}

      for (var mi = 0; mi < merchants.length; mi++) {
        if (outOfTime()) break
        var mc = merchants[mi]
        var mId = String(mc.id || '')
        var mcName = String(mc.name || mc.corporateName || '')
        report.merchants.push(mcName)

        var r = apiSend(
          '/financial/v3.0/merchants/' +
            mId +
            '/reconciliation?competence=' +
            encodeURIComponent(comp),
          'GET',
          null,
        )
        if (r.status !== 200 || !r.json || !r.json.downloadPath) {
          report.cobertura.push(mcName + ': sem arquivo para ' + comp + ' (HTTP ' + r.status + ')')
        } else {
          var link = String(r.json.downloadPath)
          var host = ''
          try {
            var mHost = link.match(/^https:\/\/([^\/]+)/)
            host = mHost ? mHost[1] : ''
          } catch (_) {}
          var hostOk =
            host === 'payout-platform-api-files-production.s3.amazonaws.com' ||
            /\.s3\.amazonaws\.com$/.test(host) ||
            /\.ifood\.com\.br$/.test(host)

          if (!hostOk) {
            report.cobertura.push(mcName + ': host do arquivo recusado (' + host + ')')
          } else if (outOfTime()) {
            report.cobertura.push(mcName + ': tempo esgotado antes do download')
          } else {
            var down = null
            try {
              down = $http.send({ url: link, method: 'GET', headers: {}, timeout: 45 })
            } catch (errD) {
              report.arquivo.erro_msg = 'download: ' + String(errD).substring(0, 200)
            }
            if (down && down.statusCode === 200) {
              var textoCsv = ''

              try {
                var arr = null

                if (down.bodyBytes && down.bodyBytes.length) {
                  arr = down.bodyBytes
                  report.arquivo.bytes_gz = arr.length
                } else if (down.body) {
                  var bb = down.body
                  report.arquivo.bytes_gz = String(bb).length
                  if (typeof bb === 'string') {
                    if (/^[0-9,\s]+$/.test(bb.substring(0, 30))) {
                      var partes = bb.split(',')
                      arr = new Array(partes.length)
                      for (var pi = 0; pi < partes.length; pi++) {
                        arr[pi] = parseInt(partes[pi], 10)
                      }
                    } else {
                      arr = new Array(bb.length)
                      for (var si = 0; si < bb.length; si++) {
                        arr[si] = bb.charCodeAt(si) & 0xff
                      }
                    }
                  } else {
                    arr = bb
                  }
                }

                if (arr && arr.length > 2) {
                  var isGz = arr[0] === 0x1f && arr[1] === 0x8b
                  if (isGz) {
                    var pako = require('pako')
                    // pako PRECISA de Uint8Array: com string ele lê cada char
                    // como UTF-16 e rebenta com "unknown compression method".
                    var u8 = new Uint8Array(arr.length)
                    for (var bi = 0; bi < arr.length; bi++) u8[bi] = arr[bi] & 0xff
                    textoCsv = utf8Decode(pako.inflate(u8))
                  } else {
                    var u82 = new Uint8Array(arr.length)
                    for (var si3 = 0; si3 < arr.length; si3++) u82[si3] = arr[si3] & 0xff
                    textoCsv = utf8Decode(u82)
                  }
                }
              } catch (errG) {
                report.arquivo.erro_msg = 'gzip: ' + String(errG).substring(0, 250)
              }

              if (textoCsv) {
                report.arquivo.baixado = true
                report.arquivo.bytes = textoCsv.length

                var linhas = parseCsv(textoCsv, ';')
                if (linhas.length > 0 && linhas[0] && linhas[0].length > 0) {
                  var cab = linhas[0]
                  report.arquivo.colunas = cab.length
                  report.arquivo.linhas = linhas.length - 1
                  if (cab[0] && cab[0].charCodeAt(0) === 0xfeff) cab[0] = cab[0].substring(1)

                  var hsum = 0
                  for (var hi = 0; hi < textoCsv.length; hi++) {
                    hsum = (hsum * 31 + textoCsv.charCodeAt(hi)) % 2147483647
                  }
                  report.arquivo.hash = 'h' + hsum

                  var idx = {}
                  for (var ci = 0; ci < cab.length; ci++) idx[cab[ci].trim()] = ci

                  var loteId = 'ifood-rec-' + comp + '-' + new Date().toISOString().substring(0, 10)
                  var pedidosSet = {}
                  var somasSim = 0
                  var somasNao = 0
                  var somasInd = 0
                  var somasTot = 0
                  var semPedido = 0

                  for (var li = 1; li < linhas.length; li++) {
                    if (outOfTime() && li < linhas.length - 1) {
                      report.cobertura.push(
                        mcName + ': tempo esgotado na linha ' + li + ' de ' + (linhas.length - 1),
                      )
                      break
                    }
                    var L = linhas[li]
                    if (!L || L.length < 5) continue

                    var g = function (nome) {
                      var p = idx[nome]
                      return p === undefined ? '' : String(L[p] || '').trim()
                    }

                    var pedido = g('pedido_associado_ifood')
                    var valor = num(g('valor'))
                    var impacto = g('impacto_no_repasse').toUpperCase()
                    var cnpjLinha = g('cnpj').replace(/\D/g, '')

                    somasTot = somasTot + valor
                    if (impacto === 'SIM') somasSim = somasSim + valor
                    else if (impacto === 'NAO') somasNao = somasNao + valor
                    else somasInd = somasInd + valor

                    if (pedido) pedidosSet[pedido] = 1
                    else semPedido++

                    var linhaKey = trunc(
                      mId +
                        '|' +
                        comp +
                        '|' +
                        li +
                        '|' +
                        pedido +
                        '|' +
                        g('fato_gerador') +
                        '|' +
                        valor.toFixed(2),
                      160,
                    )

                    var existing = null
                    try {
                      var f2 = $app.findRecordsByFilter(
                        'ifood_fin_reconciliation',
                        'linha_key = "' + linhaKey.replace(/"/g, '') + '"',
                        '',
                        1,
                        0,
                      )
                      if (f2 && f2.length > 0) existing = f2[0]
                    } catch (_) {}

                    var filialId = porCnpj[cnpjLinha] || ''
                    if (!filialId && homologFilialIdFallback) filialId = homologFilialIdFallback

                    var rec = {
                      competencia: comp,
                      merchant_id: trunc(mId, 64),
                      data_fato_gerador: trunc(g('data_fato_gerador'), 30),
                      fato_gerador: trunc(g('fato_gerador'), 80),
                      tipo_lancamento: trunc(g('tipo_lancamento'), 80),
                      descricao_lancamento: trunc(g('descricao_lancamento'), 300),
                      valor: valor,
                      base_calculo: num(g('base_calculo')),
                      percentual_taxa: num(g('percentual_taxa')),
                      valor_transacao: num(g('valor_transacao')),
                      valor_cesta_inicial: num(g('valor_cesta_inicial')),
                      valor_cesta_final: num(g('valor_cesta_final')),
                      pedido_ifood: trunc(pedido, 64),
                      pedido_curto: trunc(g('pedido_associado_ifood_curto'), 20),
                      pedido_externo: trunc(g('pedido_associado_externo'), 64),
                      data_criacao_pedido: trunc(g('data_criacao_pedido_associado'), 30),
                      data_repasse_esperada: dateOnly(g('data_repasse_esperada')),
                      data_faturamento: trunc(g('data_faturamento'), 30),
                      apuracao_inicio: dateOnly(g('data_apuracao_inicio')),
                      apuracao_fim: dateOnly(g('data_apuracao_fim')),
                      loja_id: trunc(g('loja_id'), 64),
                      loja_id_curto: trunc(g('loja_id_curto'), 40),
                      cnpj: trunc(cnpjLinha, 20),
                      titulo: trunc(g('titulo'), 40),
                      id_saldo: trunc(g('id_saldo'), 40),
                      responsavel_transacao: trunc(g('responsavel_transacao'), 40),
                      canal_vendas: trunc(g('canal_vendas'), 40),
                      impacto_no_repasse: trunc(impacto, 10),
                      parcela_pagamento: trunc(g('parcela_pagamento'), 40),
                      arquivo_hash: report.arquivo.hash,
                      arquivo_linhas: linhas.length - 1,
                      lote_id: loteId,
                    }

                    try {
                      if (existing) {
                        for (var kk in rec) existing.set(kk, rec[kk])
                        $app.save(existing)
                        report.arquivo.atualizados++
                      } else {
                        var novo = new Record(colRec)
                        novo.set('linha_key', linhaKey)
                        if (filialId) novo.set('filial', filialId)
                        for (var k2 in rec) novo.set(k2, rec[k2])
                        novo.set('ativo', true)
                        $app.save(novo)
                        report.arquivo.criados++
                      }
                    } catch (errS) {
                      report.arquivo.erro_msg = String(errS).substring(0, 300)
                      report.arquivo.erros++
                    }
                  }

                  report.somas.sim = Math.round(somasSim * 100) / 100
                  report.somas.nao = Math.round(somasNao * 100) / 100
                  report.somas.indeterminado = Math.round(somasInd * 100) / 100
                  report.somas.total = Math.round(somasTot * 100) / 100
                  report.somas.pedidos = Object.keys(pedidosSet).length
                  report.somas.sem_pedido = semPedido
                  report.cobertura.push(
                    mcName +
                      ': ' +
                      (linhas.length - 1) +
                      ' lançamentos · ' +
                      report.somas.pedidos +
                      ' pedidos · SIM ' +
                      report.somas.sim +
                      ' · NAO ' +
                      report.somas.nao,
                  )
                }
              }
            } else {
              report.cobertura.push(mcName + ': download HTTP ' + (down ? down.statusCode : 0))
            }
          }
        }

        if (body.on_demand === true && !outOfTime()) {
          var rq = apiSend(
            '/financial/v3.0/merchants/' + mId + '/reconciliation/on-demand',
            'POST',
            { competence: comp },
          )
          report.on_demand.solicitado = true
          if (rq.status === 202 && rq.json && rq.json.requestId) {
            report.on_demand.request_id = String(rq.json.requestId)
            try {
              var colReq = $app.findCollectionByNameOrId('ifood_fin_recon_requests')
              var nr = new Record(colReq)
              nr.set('merchant_id', mId)
              nr.set('competencia', comp)
              nr.set('request_id', report.on_demand.request_id)
              nr.set('status', 'accepted')
              nr.set('http_status', 202)
              nr.set('resposta', rq.json)
              nr.set('lote_id', 'ifood-rec-req-' + comp)
              nr.set('ativo', true)
              $app.save(nr)
            } catch (_) {}

            var tent = 0
            var rc = null
            while (tent < 3 && !outOfTime()) {
              sleepMs(3000)
              rc = apiSend(
                '/financial/v3.0/merchants/' +
                  mId +
                  '/reconciliation/on-demand/' +
                  report.on_demand.request_id,
                'GET',
                null,
              )
              var stt = rc.json ? String(rc.json.status || '') : ''
              report.on_demand.status = stt
              if (stt === 'processed' || stt === 'error') break
              tent++
            }
            if (report.on_demand.status === 'error') {
              report.on_demand.erro = String(
                (rc && rc.json ? rc.json.message : '') || 'erro sem mensagem',
              )
              report.cobertura.push(
                mcName + ': on-demand terminou em error: ' + report.on_demand.erro,
              )
            } else if (report.on_demand.status === 'processed') {
              report.cobertura.push(mcName + ': on-demand PROCESSED — arquivo gerado')
            } else {
              report.cobertura.push(
                mcName + ': on-demand em "' + report.on_demand.status + '" (segue processando)',
              )
            }
          } else {
            report.cobertura.push(mcName + ': on-demand recusado (HTTP ' + rq.status + ')')
          }
        }
      }

      console.log(
        '[ifood_fin_reconciliation] comp=' +
          comp +
          ' linhas=' +
          report.arquivo.linhas +
          ' criados=' +
          report.arquivo.criados +
          ' atualizados=' +
          report.arquivo.atualizados +
          ' sim=' +
          report.somas.sim,
      )
      return e.json(200, report)
    } catch (errFatal) {
      console.log('[ifood_fin_reconciliation] FATAL: ' + String(errFatal))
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
