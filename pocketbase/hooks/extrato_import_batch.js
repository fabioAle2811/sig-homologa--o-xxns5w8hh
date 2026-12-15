// Server-side route: POST /backend/v1/import-extrato
// Importação de extratos bancários com deduplicação determinística por hash.
// Recebe: { conta_id: "...", origem: "OFX" | "CSV" | "XLSX", movements: [ ... ] }
// Retorna: { totalReceived: N, created: N, ignored: N, errors: [ { rowIndex, reason } ] }
// Regras JSVM:
// 1. Todas as funções auxiliares definidas DENTRO do callback (scoping estrito).
// 2. Wrap try/catch sem expor detalhes técnicos para o cliente em caso de erro não tratado.
// 3. Aplica deadline de 28s.

routerAdd(
  'POST',
  '/backend/v1/import-extrato',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    var deadline = Date.now() + 28000
    var body = e.requestInfo().body || {}
    var contaId = body.conta_id ? String(body.conta_id).trim() : ''
    var origem = body.origem ? String(body.origem).trim().toUpperCase() : ''
    var movements = body.movements && Array.isArray(body.movements) ? body.movements : []

    // CSV do Portal iFood: a UI detecta (coluna "categoria") e chama a rota dedicada
    // /backend/v1/import/extrato-ifood — nunca deve chegar aqui.
    if (body.ifood_csv === true) {
      return e.json(400, {
        error:
          'CSV do Portal iFood deve ser importado pela rota dedicada /backend/v1/import/extrato-ifood.',
      })
    }

    // ---- VALIDAÇÃO DE TITULARIDADE (Fábio 11/10: "o validador deve ser o número da conta") ----
    // OFX traz BANKID (compensação) + ACCTID (número da conta) no cabeçalho BANKACCTFROM.
    // Sem isso, um extrato do Sicredi subido na conta errada (ou em banco trocado) entra
    // como se estivesse correto. Regra: se o arquivo IDENTIFICA a conta e ela divergir
    // da conta selecionada → recusa 422 com os números visíveis.
    var ofxIdent = body.ofx_identificador || {}
    var ofxAcctId = String(ofxIdent.acctId || '').trim()
    var ofxBankId = String(ofxIdent.bankId || '').trim()

    function digitsOnly(s) {
      return String(s || '').replace(/\D+/g, '')
    }

    function contaDiverge(acctIdArquivo) {
      try {
        var contaRec = $app.findRecordById('contas_pagamento', contaId)
        var numConta = digitsOnly(contaRec.getString('conta'))
        var numArq = digitsOnly(acctIdArquivo)
        if (!numConta || !numArq) return false
        if (numArq === numConta) return false
        // Sicredi (provado em produção, 11/10): ACCTID = agência + zeros + conta com DV
        // ("7260000000423738" p/ conta "42373-8") — a conta é SUFIXO do ACCTID.
        if (numArq.length > numConta.length && numArq.slice(-numConta.length) === numConta)
          return false
        // ACCTID sem dígito verificador: casa ignorando o último dígito do cadastro
        if (
          numConta.length > 3 &&
          numArq.length >= numConta.length - 1 &&
          numArq.slice(-(numConta.length - 1)) === numConta.slice(0, -1)
        )
          return false
        // Alguns bancos colocam a conta no INÍCIO do ACCTID
        if (numArq.length > numConta.length && numArq.slice(0, numConta.length) === numConta)
          return false
        return true
      } catch (errC) {
        return false
      }
    }

    if (ofxAcctId && contaDiverge(ofxAcctId)) {
      return e.json(422, {
        error:
          'Conta divergente: o extrato identifica a conta ' +
          ofxBankId +
          ' / ' +
          ofxAcctId +
          ', que NÃO corresponde à conta selecionada. Confira a conta de destino.',
      })
    }

    // Valida conta bancária
    if (!contaId) {
      return e.json(400, { error: 'Conta bancária não informada.' })
    }

    try {
      var contaRecord = $app.findRecordById('contas_pagamento', contaId)
      var tipoConta = contaRecord.getString('tipo')
      var ativoConta = contaRecord.getBool ? contaRecord.getBool('ativo') : contaRecord.get('ativo')
      if (tipoConta !== 'Conta Corrente' || !ativoConta) {
        return e.json(400, {
          error: 'A conta selecionada deve ser uma Conta Corrente ativa.',
        })
      }
    } catch (_) {
      return e.json(404, { error: 'Conta bancária não encontrada.' })
    }

    // Valida origem
    if (origem !== 'OFX' && origem !== 'CSV' && origem !== 'XLSX') {
      return e.json(400, {
        error: 'Origem inválida. Formatos aceitos: OFX, CSV, XLSX.',
      })
    }

    // Valida movements
    if (movements.length === 0) {
      return e.json(400, {
        error: 'Nenhum movimento informado para importação.',
      })
    }

    // Helpers internos ao callback (JSVM rule)
    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var normalizeDate = function (v) {
      if (!v) return null
      var s = toStr(v)
      // Esperado: YYYY-MM-DD
      var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) {
        var y = Number(m[1])
        var mon = Number(m[2])
        var d = Number(m[3])
        if (mon >= 1 && mon <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100) {
          return m[1] + '-' + m[2] + '-' + m[3]
        }
      }
      return null
    }

    var normalizeNum = function (v) {
      if (v === null || v === undefined || v === '') return null
      var n = Number(v)
      if (isNaN(n)) return null
      return Math.round(n * 100) / 100
    }

    // Normaliza descrição: uppercase, sem acentos, colapsa espaços
    var normalizeDescricao = function (d) {
      var s = toStr(d).toUpperCase()
      if (typeof s.normalize === 'function') {
        s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      }
      return s.replace(/\s+/g, ' ').trim()
    }

    var computeHash = function (cId, dtStr, valNum, tip, desc, doc) {
      // Concatenação determinística normalizada:
      // - conta_id: id da conta
      // - data: YYYY-MM-DD
      // - valor: Math.abs(valNum).toFixed(2) -> valor ABSOLUTO para colidir transações OFX (-186.72) e F360 (+186.72)
      // - tipo: tipo normalizado (Credito ou Debito) mantendo distinção entre entradas e saídas no mesmo dia
      // - descricao: uppercase, sem acentos, colapsando espaços múltiplos
      // - doc: documento com trim
      var valAbs = Math.abs(valNum).toFixed(2)
      var descNorm = normalizeDescricao(desc)
      var docClean = toStr(doc)
      var rawString = [cId, dtStr, valAbs, tip, descNorm, docClean].join('|')

      if (typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
        return $security.sha256(rawString)
      }
      if (typeof $security !== 'undefined' && typeof $security.createHash === 'function') {
        return $security.createHash(rawString)
      }
      if (typeof $security !== 'undefined' && typeof $security.md5 === 'function') {
        return $security.md5(rawString)
      }
      return rawString
    }

    var batchId = 'batch_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)
    var extratoCol = $app.findCollectionByNameOrId('movimentos_extrato')

    // Carrega hashes já existentes para esta conta para otimizar detecção de duplicados
    var existingHashes = {}
    try {
      // Busca movimentos existentes desta conta
      var existingRecords = $app.findRecordsByFilter(
        'movimentos_extrato',
        'conta = {:conta}',
        '',
        10000,
        0,
        { conta: contaId },
      )
      if (Array.isArray(existingRecords)) {
        for (var h = 0; h < existingRecords.length; h++) {
          var eh = existingRecords[h].getString('hash')
          if (eh) {
            existingHashes[eh] = true
          }
        }
      }
    } catch (_) {}

    // Data corrente em formato YYYY-MM-DD (fuso horário America/Sao_Paulo: UTC-3)
    var getTodayStr = function () {
      var spOffsetMs = 3 * 60 * 60 * 1000
      var spDate = new Date(Date.now() - spOffsetMs)
      var y = spDate.getUTCFullYear()
      var m = String(spDate.getUTCMonth() + 1)
      if (m.length < 2) m = '0' + m
      var d = String(spDate.getUTCDate())
      if (d.length < 2) d = '0' + d
      return y + '-' + m + '-' + d
    }
    var todayStr = getTodayStr()

    var seenInBatch = {}
    var created = 0
    var ignored = 0
    var errors = []

    for (var i = 0; i < movements.length; i++) {
      var rowIndex = i + 1

      if (Date.now() > deadline) {
        errors.push({
          rowIndex: rowIndex,
          reason: 'Tempo limite de processamento excedido para o lote (28s).',
        })
        continue
      }

      var mov = movements[i] || {}
      var rawData = mov.data
      var rawValor = mov.valor
      var rawTipo = toStr(mov.tipo)
      var rawDesc = toStr(mov.descricao)
      var rawDoc = toStr(mov.num_documento)

      var cleanData = normalizeDate(rawData)
      var cleanValor = normalizeNum(rawValor)

      if (!cleanData || cleanValor === null) {
        errors.push({
          rowIndex: rowIndex,
          reason: 'data ou valor ausentes',
        })
        continue
      }

      // D0 Filter: ignora movimentos cuja data é o dia corrente (mesmo dia / D0)
      if (cleanData === todayStr) {
        ignored++
        errors.push({
          rowIndex: rowIndex,
          reason: 'Movimento do dia corrente ignorado',
        })
        continue
      }

      // Valida tipo
      var cleanTipo = ''
      if (rawTipo === 'Credito' || rawTipo === 'Debito') {
        cleanTipo = rawTipo
      } else if (rawTipo.toLowerCase() === 'credito' || rawTipo.toLowerCase() === 'crédito') {
        cleanTipo = 'Credito'
      } else if (rawTipo.toLowerCase() === 'debito' || rawTipo.toLowerCase() === 'débito') {
        cleanTipo = 'Debito'
      } else {
        errors.push({
          rowIndex: rowIndex,
          reason: 'tipo invalido',
        })
        continue
      }

      var hash = computeHash(contaId, cleanData, cleanValor, cleanTipo, rawDesc, rawDoc)

      // Deduplicação: se já existe na base ou já apareceu neste lote
      if (existingHashes[hash] || seenInBatch[hash]) {
        ignored++
        errors.push({
          rowIndex: rowIndex,
          reason: 'duplicado',
        })
        continue
      }

      seenInBatch[hash] = true

      try {
        var rec = new Record(extratoCol)
        rec.set('conta', contaId)
        // O campo data pode aceitar formato 'YYYY-MM-DD 00:00:00.000Z' ou 'YYYY-MM-DD'
        rec.set('data', cleanData + ' 00:00:00.000Z')
        rec.set('valor', cleanValor)
        rec.set('tipo', cleanTipo)
        rec.set('descricao', rawDesc)
        rec.set('num_documento', rawDoc)
        rec.set('origem', origem)
        rec.set('hash', hash)
        rec.set('import_batch_id', batchId)

        $app.save(rec)
        existingHashes[hash] = true
        created++
      } catch (err) {
        var reasonMsg = 'Falha ao salvar registro'
        var errStr = err && err.message ? String(err.message).toLowerCase() : ''
        if (errStr.includes('unique') || errStr.includes('hash')) {
          ignored++
          reasonMsg = 'duplicado'
        } else if (errStr.includes('valor')) {
          reasonMsg = 'valor invalido'
        } else if (errStr.includes('data')) {
          reasonMsg = 'data ou valor ausentes'
        }
        errors.push({
          rowIndex: rowIndex,
          reason: reasonMsg,
        })
      }
    }

    return e.json(200, {
      totalReceived: movements.length,
      created: created,
      ignored: ignored,
      errors: errors,
    })
  },
  $apis.requireAuth(),
)
