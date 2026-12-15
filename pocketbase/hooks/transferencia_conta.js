// pocketbase/hooks/transferencia_conta.js
// Rota POST /backend/v1/transferencia-conta — cria o par débito/crédito de uma
// transferência entre contas (conta_pagamento origem → destino), com
// transferencia_id e liquidacao_id comuns ao par.
//
// REGRA DO FÁBIO (01/11/2026): a rubrica 99991006 "Transferência de Valores
// entre Contas" é EXCLUSIVA de transferência de Conta Corrente → Conta Cartão
// de Crédito (pagamento de fatura). As demais transferências (corrente→corrente)
// NÃO tocam nela — caem nos fallbacks (repique/caixinha têm rubrica própria e
// não passam por este hook: não criam transferencia_id).
//
// ROTA DE DIAGNÓSTICO no fim do arquivo:
// GET /backend/v1/debug-rubricas-transferencia — lista folhas 9999*/TRANSFER*
// do plano de contas (auth), para conferir o pool que o resolver usa.

routerAdd(
  'POST',
  '/backend/v1/transferencia-conta',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var parseDateString = function (raw) {
      if (!raw) return
      var s = String(raw).trim()
      if (!s) return
      var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) {
        var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
        return d.toISOString().slice(0, 10)
      }
      var m2 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
      if (m2) {
        return m2[3] + '-' + m2[2] + '-' + m2[1]
      }
      return s.slice(0, 10)
    }

    var generateTransferId = function () {
      return 'transf_' + Math.random().toString(36).slice(2, 10)
    }

    var transferencia_id_suffix = function (transferId) {
      // liq_<suffixo do transferencia_id> — conciliar um lado propaga ao outro
      return String(transferId).replace(/^transf_/, '')
    }

    // O vínculo conta↔filial vive no campo `filiais` (relation MULTI, pode ter
    // mais de uma) — NÃO existe campo `filial` no schema de contas_pagamento.
    // (A reescrita da v0.0.1530 trocou isso por getString('filial') e toda
    // transferência falhava com "Conta sem filial vinculada".)
    var mapNomeToCanonicalFilial = function (nomeStr) {
      if (!nomeStr) return ''
      var upper = String(nomeStr).toUpperCase()
      if (upper.indexOf('SPAZIO') !== -1) return 'Spazio'
      if (upper.indexOf('BSIDE') !== -1 || upper.indexOf('B-SIDE') !== -1) return 'BSide'
      if (upper.indexOf('SANTO DISCO') !== -1) return 'Santo Disco'
      return ''
    }

    var resolveFilialFromConta = function (contaRec) {
      if (!contaRec) return null
      var rawFiliaisRel = contaRec.get('filiais')
      var filialIdList = []
      if (Array.isArray(rawFiliaisRel)) {
        filialIdList = rawFiliaisRel
      } else if (typeof rawFiliaisRel === 'string' && rawFiliaisRel.trim() !== '') {
        var t = rawFiliaisRel.trim()
        if (t.charAt(0) === '[' && t.charAt(t.length - 1) === ']') {
          try {
            var parsed = JSON.parse(t)
            if (Array.isArray(parsed)) filialIdList = parsed
            else filialIdList = [t]
          } catch (_) {
            filialIdList = [t]
          }
        } else {
          filialIdList = [t]
        }
      }
      var validIds = []
      for (var i = 0; i < filialIdList.length; i++) {
        var item = filialIdList[i] != null ? String(filialIdList[i]).trim() : ''
        if (item) validIds.push(item)
      }
      if (validIds.length === 0) return null
      var filialId = validIds[0]
      var filialLabel = ''
      try {
        var fRec = $app.findRecordById('filiais', filialId)
        if (fRec) {
          filialLabel = mapNomeToCanonicalFilial(fRec.getString('nome')) || fRec.getString('nome')
        }
      } catch (_) {}
      return { id: filialId, label: filialLabel }
    }

    var contaOrigemId = ''
    var contaDestinoId = ''
    var valorFinal = 0
    var parsedDate = ''
    var contaOrigemRec = null
    var contaDestinoRec = null

    try {
      var body = e.requestInfo().body || {}
      contaOrigemId = toStr(body.contaOrigemId)
      contaDestinoId = toStr(body.contaDestinoId)
      var rawValor = body.valor
      var rawData = toStr(body.data)

      if (!contaOrigemId) {
        return e.json(400, {
          success: false,
          message: 'Conta de origem não informada.',
        })
      }

      if (!contaDestinoId) {
        return e.json(400, {
          success: false,
          message: 'Conta de destino não informada.',
        })
      }

      if (contaOrigemId === contaDestinoId) {
        return e.json(400, {
          success: false,
          message: 'A conta de origem e a conta de destino devem ser diferentes.',
        })
      }

      var valor = Number(rawValor)
      if (isNaN(valor) || valor <= 0) {
        return e.json(400, {
          success: false,
          message: 'Valor inválido para a transferência.',
        })
      }
      valorFinal = Math.round(valor * 100) / 100

      parsedDate =
        parseDateString(rawData) ||
        new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

      try {
        contaOrigemRec = $app.findRecordById('contas_pagamento', contaOrigemId)
      } catch (_) {
        contaOrigemRec = null
      }
      try {
        contaDestinoRec = $app.findRecordById('contas_pagamento', contaDestinoId)
      } catch (_) {
        contaDestinoRec = null
      }

      if (!contaOrigemRec || !contaOrigemRec.getBool('ativo')) {
        return e.json(400, {
          success: false,
          message: 'Conta de origem inexistente ou inativa.',
        })
      }
      if (!contaDestinoRec || !contaDestinoRec.getBool('ativo')) {
        return e.json(400, {
          success: false,
          message: 'Conta de destino inexistente ou inativa.',
        })
      }

      // Funções auxiliares do resolver de rubrica (restauradas na v0.0.1534 —
      // a reescrita da v0.0.1530 as cortou e o hook quebrava em runtime com
      // "hasActiveChildren is not defined").
      var hasActiveChildren = function (cId) {
        try {
          var children = $app.findRecordsByFilter(
            'plano_contas_itens',
            'conta_pai = {:parentId} && ativo = true',
            '',
            1,
            0,
            { parentId: cId },
          )
          return Array.isArray(children) && children.length > 0
        } catch (_) {
          return false
        }
      }

      var normalizeText = function (str) {
        if (!str) return ''
        return String(str)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toUpperCase()
      }

      // Resolução da rubrica contábil do par
      var contaRubricaId = ''
      try {
        var candidatas = $app.findRecordsByFilter(
          'plano_contas_itens',
          'ativo = true',
          'codigo',
          0,
          0,
        )

        if (Array.isArray(candidatas) && candidatas.length > 0) {
          // Filtra apenas contas folhas (sem subcontas ativas)
          var folhas = []
          for (var i = 0; i < candidatas.length; i++) {
            var cand = candidatas[i]
            if (!hasActiveChildren(cand.id)) {
              folhas.push(cand)
            }
          }

          var pool = folhas.length > 0 ? folhas : candidatas

          // REGRA DO FÁBIO (01/11/2026): a rubrica 99991006 "Transferência de
          // Valores entre Contas" é EXCLUSIVA de transferência de Conta
          // Corrente → Conta Cartão de Crédito (pagamento de fatura). As
          // demais transferências (corrente→corrente) NÃO tocam nela — caem
          // nos fallbacks (repique/caixinha têm rubrica própria e não passam
          // por este hook: não criam transferencia_id).
          var destinoTipo = String(contaDestinoRec.getString('tipo') || '')
          var origemTipo = String(contaOrigemRec.getString('tipo') || '')
          var isTransferenciaCartao =
            destinoTipo === 'Cartao Credito' && origemTipo !== 'Cartao Credito'

          if (isTransferenciaCartao) {
            // 1. Rubrica exclusiva: codigo 99991006 (chave_contabil é NUMBER
            // 9999; o código de 7 dígitos vive em `codigo` — lição mig 0347).
            for (var a0 = 0; a0 < pool.length; a0++) {
              if (Number(pool[a0].get('codigo')) === 99991006) {
                contaRubricaId = pool[a0].id
                break
              }
            }
            if (!contaRubricaId) {
              for (var a = 0; a < pool.length; a++) {
                var nmeNorm = normalizeText(pool[a].getString('nome'))
                var grpNorm = normalizeText(pool[a].getString('grupo'))
                var chvStr = String(pool[a].get('chave_contabil') || '')
                if (
                  nmeNorm === 'TRANSFERENCIA ENTRE CONTAS' &&
                  (chvStr === '9999' || grpNorm === 'TRANSITORIO')
                ) {
                  contaRubricaId = pool[a].id
                  break
                }
              }
            }
          }

          // 2. Fallback: conta transitória 9999 / grupo TRANSITORIO (corrente→corrente)
          if (!contaRubricaId) {
            for (var b = 0; b < pool.length; b++) {
              var chv = String(pool[b].get('chave_contabil') || '')
              var grp = normalizeText(pool[b].getString('grupo'))
              var nme = normalizeText(pool[b].getString('nome'))
              if (chv === '9999' || grp === 'TRANSITORIO' || nme.indexOf('TRANSIT') !== -1) {
                contaRubricaId = pool[b].id
                break
              }
            }
          }

          // 3. Fallback: primeira analítica disponível no pool
          if (!contaRubricaId) {
            for (var c = 0; c < pool.length; c++) {
              var tConta = String(pool[c].getString('tipo') || '').toLowerCase()
              if (tConta === 'analitica') {
                contaRubricaId = pool[c].id
                break
              }
            }
          }

          // 4. Último fallback: primeira folha
          if (!contaRubricaId && pool.length > 0) {
            contaRubricaId = pool[0].id
          }
        }
      } catch (errPlano) {
        console.error('[transferencia_conta] Erro ao resolver rubrica contábil:', errPlano)
      }

      if (!contaRubricaId) {
        return e.json(500, {
          success: false,
          message: 'Não foi possível resolver a conta contábil para a transferência.',
        })
      }

      // Resolução da filial a ser atribuída nos lançamentos:
      // Deve receber o ID do registro de filiais vinculado à conta_pagamento.
      var filialOrigemObj = resolveFilialFromConta(contaOrigemRec)
      if (!filialOrigemObj || !filialOrigemObj.id) {
        var nomeOrigemConta = contaOrigemRec.getString('nome') || contaOrigemId
        console.warn('[transferencia_conta] Conta sem filial vinculada: ' + nomeOrigemConta)
        return e.json(400, {
          success: false,
          message:
            'Conta sem filial vinculada: ' +
            nomeOrigemConta +
            '. Vincule a filial na conta antes de transferir.',
        })
      }

      var filialDestinoObj = resolveFilialFromConta(contaDestinoRec)
      if (!filialDestinoObj || !filialDestinoObj.id) {
        var nomeDestinoConta = contaDestinoRec.getString('nome') || contaDestinoId
        console.warn('[transferencia_conta] Conta sem filial vinculada: ' + nomeDestinoConta)
        return e.json(400, {
          success: false,
          message:
            'Conta sem filial vinculada: ' +
            nomeDestinoConta +
            '. Vincule a filial na conta antes de transferir.',
        })
      }

      var filialOrigemId = filialOrigemObj.id
      var filialDestinoId = filialDestinoObj.id
      var filialOrigem = filialOrigemObj.label
      var filialDestino = filialDestinoObj.label

      var nomeOrigem = contaOrigemRec.getString('nome') || 'Origem'
      var nomeDestino = contaDestinoRec.getString('nome') || 'Destino'

      // IDEMPOTÊNCIA (defeito 3, 12/12/2026).
      //
      // Antes, cada chamada gerava um `transf_<aleatório>` novo e gravava outro
      // par — mesma saída registrada duas vezes. Medido: 1 duplicata real de
      // R$ 12.000,00 em 16/11 (chaves 17/11 01:48 e 18/11 04:35), e no extrato
      // do print uma saída de R$ 5.500,00 lançada às 00:33 e de novo às 01:09.
      // Como as duas pernas caem na rubrica de transferência, o efeito se ANULA
      // no DRE e o erro passa invisível — só o extrato denuncia.
      //
      // Chave de idempotência: (conta de origem, conta de destino, valor, data).
      // Se já existe par ATIVO com essa assinatura, recusa. Transferência igual
      // duas vezes no mesmo dia é possível, mas tem de ser decisão consciente:
      // mude a data ou o valor, ou inative o par anterior.
      var jaExiste = null
      try {
        var candidatos = $app.findRecordsByFilter(
          'lancamentos',
          'transferencia_id != "" && conta_pagamento = {:origem} && valor = {:valor} && data = {:data} && ativo = true',
          '',
          20,
          0,
          {
            origem: contaOrigemId,
            valor: valorFinal,
            data: parsedDate + ' 00:00:00.000Z',
          },
        )
        for (var ci = 0; ci < candidatos.length; ci++) {
          var cand = candidatos[ci]
          var candTransf = toStr(cand.getString('transferencia_id'))
          if (!candTransf) continue
          // A perna de crédito do MESMO par precisa apontar para a conta de destino.
          var par = []
          try {
            par = $app.findRecordsByFilter(
              'lancamentos',
              'transferencia_id = {:tid} && id != {:cid}',
              '',
              5,
              0,
              { tid: candTransf, cid: cand.id },
            )
          } catch (_) {
            par = []
          }
          for (var pi = 0; pi < par.length; pi++) {
            if (toStr(par[pi].getString('conta_pagamento')) === contaDestinoId) {
              jaExiste = cand
              break
            }
          }
          if (jaExiste) break
        }
      } catch (idemErr) {
        console.error('[transferencia_conta] Falha ao checar duplicidade:', idemErr)
      }

      if (jaExiste) {
        return e.json(409, {
          success: false,
          duplicada: true,
          transferencia_existente: toStr(jaExiste.getString('transferencia_id')),
          message:
            'Já existe uma transferência de R$' +
            valorFinal.toFixed(2) +
            ' desta conta para a de destino em ' +
            parsedDate +
            '. Para lançar outra igual no mesmo dia, altere a data ou o valor, ou inative a anterior.',
        })
      }

      var transferenciaId = generateTransferId()

      var createdRecords = []

      // Executa criação em transação atômica
      $app.runInTransaction((txApp) => {
        var colLancamentos = txApp.findCollectionByNameOrId('lancamentos')

        // 1. Débito na conta de origem
        var recDebito = new Record(colLancamentos)
        recDebito.set('tipo', 'Debito')
        recDebito.set('natureza', 'Debito')
        recDebito.set('filial', filialOrigemId)
        recDebito.set('valor', valorFinal)
        recDebito.set('data', parsedDate)
        recDebito.set('data_competencia', parsedDate)
        recDebito.set('vencimento', parsedDate)
        recDebito.set('conta', contaRubricaId)
        recDebito.set('conta_pagamento', contaOrigemId)
        recDebito.set('conta_liquidacao', contaOrigemId)
        recDebito.set('liquidado', true)
        recDebito.set('data_liquidacao', parsedDate)
        recDebito.set('valor_liquidacao', valorFinal)
        recDebito.set('tipo_pgto', 'Transferencia')
        recDebito.set('transferencia_id', transferenciaId)
        // liquidacao_id comum ao PAR: conciliar um lado propaga para o outro
        // (o extrato traz o débito na origem E o crédito no destino — os dois
        // lados precisam conciliar em conjunto; auditoria 07/10)
        recDebito.set('liquidacao_id', 'liq_' + transferencia_id_suffix(transferenciaId))
        recDebito.set('descricao', 'Transferência para ' + nomeDestino)
        recDebito.set('conciliado', false)
        recDebito.set('ativo', true)
        recDebito.set('validado', true)
        recDebito.set('tipo_origem', 'lancamento')
        recDebito.set('tipo_mov', 'Nao Gera XML')
        recDebito.set('multa', 0)
        recDebito.set('juros', 0)
        recDebito.set('outras_taxas', 0)
        recDebito.set('desconto', 0)
        txApp.save(recDebito)

        // 2. Crédito na conta de destino
        var recCredito = new Record(colLancamentos)
        recCredito.set('tipo', 'Credito')
        recCredito.set('natureza', 'Credito')
        recCredito.set('filial', filialDestinoId)
        recCredito.set('valor', valorFinal)
        recCredito.set('data', parsedDate)
        recCredito.set('data_competencia', parsedDate)
        recCredito.set('vencimento', parsedDate)
        recCredito.set('conta', contaRubricaId)
        recCredito.set('conta_pagamento', contaDestinoId)
        recCredito.set('conta_liquidacao', contaDestinoId)
        recCredito.set('liquidado', true)
        recCredito.set('data_liquidacao', parsedDate)
        recCredito.set('valor_liquidacao', valorFinal)
        recCredito.set('tipo_pgto', 'Transferencia')
        recCredito.set('transferencia_id', transferenciaId)
        recCredito.set('liquidacao_id', 'liq_' + transferencia_id_suffix(transferenciaId))
        recCredito.set('descricao', 'Transferência de ' + nomeOrigem)
        recCredito.set('conciliado', false)
        recCredito.set('ativo', true)
        recCredito.set('validado', true)
        recCredito.set('tipo_origem', 'lancamento')
        recCredito.set('tipo_mov', 'Nao Gera XML')
        recCredito.set('multa', 0)
        recCredito.set('juros', 0)
        recCredito.set('outras_taxas', 0)
        recCredito.set('desconto', 0)
        txApp.save(recCredito)

        createdRecords.push(recDebito.id)
        createdRecords.push(recCredito.id)
      })

      return e.json(200, {
        success: true,
        message: 'Transferência criada.',
        transferenciaId: transferenciaId,
        lancamentos: createdRecords,
        rubrica: contaRubricaId,
        rubricaNome: (function () {
          try {
            var r = $app.findRecordById('plano_contas_itens', contaRubricaId)
            return r.getString('nome') || ''
          } catch (_) {
            return ''
          }
        })(),
        destinoTipo: String(contaDestinoRec.getString('tipo') || ''),
        origemTipo: String(contaOrigemRec.getString('tipo') || ''),
      })
    } catch (err) {
      console.error('[transferencia_conta] Erro:', err)
      return e.json(500, {
        success: false,
        message: 'Erro interno ao criar a transferência.',
      })
    }
  },
  $apis.requireAuth(),
)

// ROTA DE DIAGNÓSTICO — rubricas candidatas para transferência entre contas.
// GET /backend/v1/debug-rubricas-transferencia
// Lista as folhas de 99991000 e a 99991006, com chave_contabil/nome/tipo,
// para conferir o pool que o hook de transferência resolve. Sem mutação.
routerAdd(
  'GET',
  '/backend/v1/debug-rubricas-transferencia',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }
    try {
      var candidatas = $app.findRecordsByFilter(
        'plano_contas_itens',
        'ativo = true',
        'chave_contabil',
        0,
        0,
      )
      var folhas = []
      for (var i = 0; i < candidatas.length; i++) {
        var hasChildren = false
        for (var j = 0; j < candidatas.length; j++) {
          if (
            String(candidatas[j].get('conta_pai') || '') === String(candidatas[i].id) &&
            candidatas[j].getBool('ativo') === true
          ) {
            hasChildren = true
            break
          }
        }
        if (!hasChildren) folhas.push(candidatas[i])
      }
      var pool = folhas.length > 0 ? folhas : candidatas
      var out = []
      for (var k = 0; k < pool.length; k++) {
        var chv = String(pool[k].get('chave_contabil') || '')
        var nme = String(pool[k].get('nome') || '')
        var grp = String(pool[k].get('grupo') || '')
        var chvNome = String(pool[k].get('chave_nome') || '')
        if (
          chv.indexOf('9999') === 0 ||
          grp.toUpperCase().indexOf('TRANSFER') !== -1 ||
          nme.toUpperCase().indexOf('TRANSFER') !== -1 ||
          chvNome.toUpperCase().indexOf('TRANSFER') !== -1
        ) {
          out.push({
            id: pool[k].id,
            chave_contabil: chv,
            chave_nome: chvNome,
            nome: nme,
            grupo: grp,
            tipo: String(pool[k].get('tipo') || ''),
            nivel: pool[k].get('nivel'),
          })
        }
      }
      return e.json(200, { success: true, total: out.length, rubricas: out })
    } catch (err) {
      return e.json(500, { success: false, message: String(err) })
    }
  },
  $apis.requireAuth(),
)
