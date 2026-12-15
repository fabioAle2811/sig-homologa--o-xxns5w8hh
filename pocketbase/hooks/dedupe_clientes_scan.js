// Server-side route: POST /backend/v1/dedupe-clientes/scan
// Detecção somente-leitura de cadastros duplicados de clientes (favorecidos).
//
// v4 (2026-10-27, noite) — FELLEGI-SUNTER calibrado na base real:
//   • Pesos m/u aprendidos OFFLINE (work/dedupe/fs_v2*.py) a partir dos
//     374 pares-ouro = unificações reais decididas pelo Fábio (inativos com
//     unificado_em). u é CONDICIONAL ao espaço de candidatos (pares que
//     compartilham token/telefone/doc), não aleatório — nome em comum dentro
//     do blocking não é evidência, é pré-requisito.
//   • P(match) = probabilidade real por PAR. "Confiança alta" volta a
//     significar algo: só telefone igual, documento igual ou nome idêntico
//     normalizado (ou combinações) chegam lá.
//   • Achado da calibragem: 70% dos ouro têm APENAS 1 token em comum e 90%
//     não têm telefone/doc — nome parecido sozinho não sustenta P alta.
//     "Gabriela × Gabriela" (190 pares) despenca para P≈0.01.
//   • Tier F preservado: mesmo telefone + primeiro nome diferente = mesmo
//     domicílio, pessoas distintas — informação, nunca sugestão de unificar.
// Auth: sessão de usuário (e.auth).

routerAdd('POST', '/backend/v1/dedupe-clientes/scan', (e) => {
  if (!e.auth) {
    return e.json(401, { error: 'Não autorizado' })
  }

  const VERSAO = 'dedupe-v4-fs-2026-10-27'

  function normalizaNomeDedupe(s) {
    var str = String(s || '').normalize('NFKD')
    str = str.replace(/[\u0300-\u036f]/g, '')
    str = str.replace(/\([^)]*\)/g, ' ')
    str = str.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
    str = str.replace(/\s+/g, ' ').trim()
    return str
  }

  var STOP = ' DE DA DO DOS DAS E LTDA ME EPP SA S A '.split(' ')
  function tokensSignificativos(norm) {
    var parts = String(norm || '').split(' ')
    var out = []
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i]
      if (!t || t.length < 3) continue
      if (STOP.indexOf(t) !== -1) continue
      if (out.indexOf(t) !== -1) continue
      out.push(t)
    }
    return out
  }

  function somenteDigitos(s) {
    return String(s || '').replace(/[^0-9]/g, '')
  }

  function calcularJaroWinkler(s1, s2) {
    if (s1 === s2) return 1.0
    var len1 = s1.length
    var len2 = s2.length
    if (len1 === 0 || len2 === 0) return 0.0

    var matchDistance = Math.floor(Math.max(len1, len2) / 2) - 1
    if (matchDistance < 0) matchDistance = 0

    var s1Matches = new Array(len1)
    var s2Matches = new Array(len2)
    for (var i = 0; i < len1; i++) s1Matches[i] = false
    for (var j = 0; j < len2; j++) s2Matches[j] = false

    var matches = 0
    for (var i1 = 0; i1 < len1; i1++) {
      var start = Math.max(0, i1 - matchDistance)
      var end = Math.min(i1 + matchDistance + 1, len2)
      for (var k = start; k < end; k++) {
        if (s2Matches[k]) continue
        if (s1.charAt(i1) !== s2.charAt(k)) continue
        s1Matches[i1] = true
        s2Matches[k] = true
        matches++
        break
      }
    }
    if (matches === 0) return 0.0

    var transpositions = 0
    var point = 0
    for (var i2 = 0; i2 < len1; i2++) {
      if (!s1Matches[i2]) continue
      while (!s2Matches[point]) point++
      if (s1.charAt(i2) !== s2.charAt(point)) transpositions++
      point++
    }
    var halfTranspositions = transpositions / 2
    var jaro = (matches / len1 + matches / len2 + (matches - halfTranspositions) / matches) / 3

    var prefixLength = 0
    var maxPrefix = Math.min(4, Math.min(len1, len2))
    for (var p = 0; p < maxPrefix; p++) {
      if (s1.charAt(p) === s2.charAt(p)) prefixLength++
      else break
    }
    var winkler = jaro + prefixLength * 0.1 * (1 - jaro)
    if (winkler > 1.0) winkler = 1.0
    return winkler
  }

  // ---------- Pesos FS (log2 m/u) calibrados offline (fs_v22 + ajuste nm0/1) ----------
  // m aprendido dos 374 pares-ouro (unificações reais); u condicional ao espaço
  // de candidatos. Ajuste manual: nm=0/1 (nome dissimilar/no-limite) recebe peso
  // levemente negativo/positivo — na calibragem pura o artefato de blocking
  // inflava esses níveis; nenhum ouro humano os tem como padrão dominante.
  var W_NM = { 0: -2.0, 1: 1.0, 2: 0.0, 3: 11.2 }
  var W_TEL = { 0: -0.08, 1: -2.15, 2: 12.7 }
  var W_DOC = { 0: -0.05, 1: -0.9, 2: 11.7 }
  var PRIOR = 0.02 // fração estimada de duplicatas entre candidatos

  try {
    // ---------- 1. Carregar clientes ativos (paginado) ----------
    var t0 = Date.now()
    var batchSize = 200
    var page = 1
    var totalRecordsScanned = 0
    var regs = []

    while (true) {
      var records = $app.findRecordsByFilter(
        'fornecedores',
        'ativo = true',
        'id',
        batchSize,
        (page - 1) * batchSize,
      )
      if (!records || records.length === 0) break
      totalRecordsScanned += records.length

      for (var r = 0; r < records.length; r++) {
        var rec = records[r]
        var isCliente = rec.get('isCliente') === true
        var tipoFavorecido = String(rec.getString('tipo_favorecido') || '').trim()
        var perfisDisplay = String(rec.getString('perfis_display') || '')
        var isClientRecord =
          isCliente ||
          tipoFavorecido === 'Cliente' ||
          tipoFavorecido === 'Ambos' ||
          perfisDisplay.indexOf('Cliente') !== -1
        if (!isClientRecord) continue

        var id = rec.id || ''
        var rawNome = String(rec.getString('nome') || '').trim()
        var normalized = normalizaNomeDedupe(rawNome)
        if (!id || !normalized) continue

        var doc = somenteDigitos(rec.getString('cnpj'))
        if (doc.length !== 11 && doc.length !== 14) doc = ''

        var tel = ''
        var telRaw = somenteDigitos(rec.getString('telefone'))
        if (telRaw.length >= 10) tel = telRaw.substring(telRaw.length - 11)
        if (!tel) {
          var celRaw = somenteDigitos(rec.getString('celular'))
          if (celRaw.length >= 10) tel = celRaw.substring(celRaw.length - 11)
        }

        regs.push({
          id: id,
          nome: rawNome,
          norm: normalized,
          toks: tokensSignificativos(normalized),
          primeiroNome: normalized.split(' ')[0] || '',
          doc: doc,
          tel: tel,
          ponte: String(rec.getString('origem_crm') || '').trim() === 'vendas-consolidar',
          criado: String(rec.getString('created') || ''),
          origemCadastro: String(rec.getString('origem_cadastro') || '').trim(),
        })
      }
      if (records.length < batchSize) break
      page++
    }
    var tLoadMs = Date.now() - t0

    // ---------- 2. Lançamentos por favorecido ----------
    var t1 = Date.now()
    var idsSet = {}
    for (var a0 = 0; a0 < regs.length; a0++) idsSet[regs[a0].id] = true
    var lancTotals = {}
    var lancPageSize = 500
    var lancPage = 0
    while (true) {
      var lanc = $app.findRecordsByFilter(
        'lancamentos',
        '',
        'id',
        lancPageSize,
        lancPage * lancPageSize,
      )
      if (!lanc || lanc.length === 0) break
      for (var li = 0; li < lanc.length; li++) {
        var favId = String(lanc[li].getString('favorecido') || '').trim()
        if (favId && idsSet[favId]) lancTotals[favId] = (lancTotals[favId] || 0) + 1
      }
      if (lanc.length < lancPageSize) break
      lancPage++
    }
    var tLancMs = Date.now() - t1

    // ---------- 2b. Raridade de token ----------
    var tokenCount = {}
    for (var rc = 0; rc < regs.length; rc++) {
      var toksR = regs[rc].toks
      var vistosR = {}
      for (var tr = 0; tr < toksR.length; tr++) {
        var tR = toksR[tr]
        if (tR.length < 4 || vistosR[tR]) continue
        vistosR[tR] = true
        tokenCount[tR] = (tokenCount[tR] || 0) + 1
      }
    }
    function tokenRaro(t) {
      return (tokenCount[t] || 0) <= 25
    }

    // ---------- 3. Comparação FS por par ----------
    // nm: 3 = nome idêntico normalizado · 2 = >=2 tokens em comum ou 1 token RARO
    //     em comum · 1 = jw>=0.93 com algum token em comum · 0 = sem evidência de nome
    function cmpNome(a, b) {
      if (a.norm === b.norm) return 3
      var comum = 0
      var raro = false
      for (var i = 0; i < a.toks.length; i++) {
        if (b.toks.indexOf(a.toks[i]) !== -1) {
          comum++
          if (tokenRaro(a.toks[i])) raro = true
        }
      }
      if (comum >= 2) return 2
      if (raro) return 2
      if (comum >= 1 && calcularJaroWinkler(a.norm, b.norm) >= 0.93) return 1
      return 0
    }
    function cmpTel(a, b) {
      if (a.tel && b.tel) return a.tel === b.tel ? 2 : 1
      return 0
    }
    function cmpDoc(a, b) {
      if (a.doc && b.doc) return a.doc === b.doc ? 2 : 1
      return 0
    }
    function probMatch(nm, tel, doc) {
      var score = W_NM[nm] + W_TEL[tel] + W_DOC[doc]
      var odds = (PRIOR / (1 - PRIOR)) * Math.pow(2, score)
      return odds / (1 + odds)
    }

    // ---------- 4. Blocking (token >=4 chars, telefone, documento) ----------
    var buckets = {}
    for (var d0 = 0; d0 < regs.length; d0++) {
      var rr = regs[d0]
      if (rr.tel) {
        var kt = 't' + rr.tel
        if (!buckets[kt]) buckets[kt] = []
        buckets[kt].push(rr)
      }
      if (rr.doc) {
        var kd = 'd' + rr.doc
        if (!buckets[kd]) buckets[kd] = []
        buckets[kd].push(rr)
      }
      for (var tk = 0; tk < rr.toks.length; tk++) {
        var t = rr.toks[tk]
        if (t.length < 4) continue
        var kn = 'k' + t
        if (!buckets[kn]) buckets[kn] = []
        buckets[kn].push(rr)
      }
    }

    var vistos = {}
    var resultados = []
    var bucketKeys = Object.keys(buckets)
    var contagem = { alta: 0, media: 0, baixa: 0, familia: 0 }

    for (var bk = 0; bk < bucketKeys.length; bk++) {
      var grupo = buckets[bucketKeys[bk]]
      if (!grupo || grupo.length < 2 || grupo.length > 400) continue
      for (var x = 0; x < grupo.length; x++) {
        for (var y = x + 1; y < grupo.length; y++) {
          var A = grupo[x]
          var B = grupo[y]
          var pk = A.id < B.id ? A.id + '::' + B.id : B.id + '::' + A.id
          if (vistos[pk]) continue
          vistos[pk] = true

          var nm = cmpNome(A, B)
          var tel = cmpTel(A, B)
          var doc = cmpDoc(A, B)
          var pr = probMatch(nm, tel, doc)
          if (pr < 0.02) continue // abaixo disso não é nem fila — é ruído

          // Tier F: mesmo telefone + primeiro nome diferente = domicílio,
          // pessoas distintas — informação, nunca unificar.
          var tier = 'D'
          var conf = 'Confiança baixa'
          if (tel === 2 && A.primeiroNome !== B.primeiroNome) {
            tier = 'F'
            conf = 'Confiança média'
            contagem.familia++
          } else if (pr >= 0.9) {
            tier = 'A'
            conf = 'Confiança alta'
            contagem.alta++
          } else if (pr >= 0.4) {
            tier = 'B'
            conf = 'Confiança média'
            contagem.media++
          } else {
            contagem.baixa++
          }

          var lA = lancTotals[A.id] || 0
          var lB = lancTotals[B.id] || 0
          var canonico = lA >= lB ? A : B
          var duplicado = lA >= lB ? B : A

          var evid = []
          if (nm === 3) evid.push('nome idêntico')
          else if (nm === 2) evid.push('nomes com tokens em comum')
          else if (nm === 1) evid.push('nomes muito parecidos')
          if (tel === 2) evid.push('mesmo telefone')
          else if (tel === 1) evid.push('telefones diferentes')
          if (doc === 2) evid.push('mesmo documento')
          else if (doc === 1) evid.push('documentos diferentes')

          resultados.push({
            idA: A.id,
            nomeA: A.nome,
            ponteA: A.ponte,
            criadoA: A.criado,
            origemCadastroA: A.origemCadastro,
            idB: B.id,
            nomeB: B.nome,
            ponteB: B.ponte,
            criadoB: B.criado,
            origemCadastroB: B.origemCadastro,
            confianca: conf,
            motivo: 'P(match)=' + Math.round(pr * 1000) / 10 + '% — ' + evid.join(', '),
            score: Math.round(pr * 100) / 100,
            lancamentosA: lA,
            lancamentosB: lB,
            tier: tier,
            evidencia: evid.join(' · '),
            grupoId: pk.substring(0, 20),
            canonicoSugerido: canonico.id,
            canonicoNome: canonico.nome,
            duplicadoSugerido: duplicado.id,
            tamanhoGrupo: 2,
            prob: Math.round(pr * 1000) / 1000,
          })
        }
      }
    }

    // ---------- 5. Ordenar: P desc; famílias (F) por último ----------
    resultados.sort(function (x1, y1) {
      if (x1.tier === 'F' && y1.tier !== 'F') return 1
      if (y1.tier === 'F' && x1.tier !== 'F') return -1
      if (y1.prob !== x1.prob) return y1.prob - x1.prob
      var mx = Math.max(x1.lancamentosA, x1.lancamentosB)
      var my = Math.max(y1.lancamentosA, y1.lancamentosB)
      return my - mx
    })

    var totalEncontrado = resultados.length
    var truncado = false
    var finais = resultados
    if (totalEncontrado > 1000) {
      truncado = true
      finais = resultados.slice(0, 1000)
    }
    for (var f1 = 0; f1 < finais.length; f1++) delete finais[f1].prob

    console.log(
      '[' +
        VERSAO +
        '] ' +
        totalRecordsScanned +
        ' ativos (' +
        regs.length +
        ' clientes) · pares>=2%: ' +
        totalEncontrado +
        ' · alta ' +
        contagem.alta +
        ' media ' +
        contagem.media +
        ' baixa ' +
        contagem.baixa +
        ' familia ' +
        contagem.familia +
        ' · load ' +
        tLoadMs +
        'ms lanc ' +
        tLancMs +
        'ms',
    )

    return e.json(200, {
      versao: VERSAO,
      total: totalEncontrado,
      truncado: truncado,
      gruposTotal: totalEncontrado,
      tiers: contagem,
      candidatos: finais,
    })
  } catch (err) {
    console.error('[dedupe-clientes] Erro ao escanear duplicados:', err)
    return e.json(500, { error: 'Falha ao processar detecção de duplicados: ' + String(err) })
  }
})
