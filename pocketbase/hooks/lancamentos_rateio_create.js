// Server-side route: POST /backend/v1/lancamentos/rateio
// Cria lançamento rateado entre filiais (registro mestre + parcelas por filial) em transação única.
// Requer autenticação ($apis.requireAuth()).
//
// Regras JSVM do PocketBase:
// - Toda a lógica auxiliar deve viver inline no callback (nenhuma função auxiliar top-level pode ser referenciada dentro do callback).
// - Atomicidade com $app.runInTransaction.
// - Mensagens de erro em PT-BR sem detalhes técnicos vazados.

routerAdd(
  'POST',
  '/backend/v1/lancamentos/rateio',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var round2 = function (val) {
      return Math.round((Number(val) || 0) * 100) / 100
    }

    try {
      var body = e.requestInfo().body || {}
      var rawNatureza = toStr(body.natureza)
      var contaId = toStr(body.conta)
      var valorTotal = Number(body.valorTotal)
      var dataStr = toStr(body.data)
      var descricao = toStr(body.descricao)
      var contaPagamento = toStr(body.contaPagamento)
      var observacao = toStr(body.observacao)
      var rawParcelas = body.parcelas

      var favorecido = toStr(body.favorecido)
      var formaPgto = toStr(body.formaPgto || body.forma_pgto || body.tipo_pgto)
      var vencimentoStr = toStr(body.vencimento || body.vencimento_lote)
      var documento = toStr(body.documento)
      var unidadeMedida = toStr(body.unidadeMedida || body.unidade_medida)

      var rawQtd =
        body.qtd !== undefined && body.qtd !== null && String(body.qtd).trim() !== ''
          ? Number(body.qtd)
          : null
      var qtd = rawQtd !== null && !isNaN(rawQtd) ? rawQtd : null

      var rawPeso =
        body.pesoTotal !== undefined &&
        body.pesoTotal !== null &&
        String(body.pesoTotal).trim() !== ''
          ? Number(body.pesoTotal)
          : body.peso_total !== undefined &&
              body.peso_total !== null &&
              String(body.peso_total).trim() !== ''
            ? Number(body.peso_total)
            : null
      var pesoTotal = rawPeso !== null && !isNaN(rawPeso) ? rawPeso : null

      var rawValorUnit =
        body.valorUnit !== undefined && body.valorUnit !== null
          ? Number(body.valorUnit)
          : body.valor_unit !== undefined && body.valor_unit !== null
            ? Number(body.valor_unit)
            : null
      var valorUnit =
        rawValorUnit !== null && !isNaN(rawValorUnit) && rawValorUnit > 0 ? rawValorUnit : null

      var rawValorPesoKg =
        body.valorPesoKg !== undefined && body.valorPesoKg !== null
          ? Number(body.valorPesoKg)
          : body.valor_peso_kg !== undefined && body.valor_peso_kg !== null
            ? Number(body.valor_peso_kg)
            : null
      var valorPesoKg =
        rawValorPesoKg !== null && !isNaN(rawValorPesoKg) && rawValorPesoKg > 0
          ? rawValorPesoKg
          : null

      // Validação da natureza: aceita Débito/Debito e Crédito/Credito
      var normNatureza = ''
      if (rawNatureza === 'Débito' || rawNatureza === 'Debito') {
        normNatureza = 'Debito'
      } else if (rawNatureza === 'Crédito' || rawNatureza === 'Credito') {
        normNatureza = 'Credito'
      }

      if (!normNatureza) {
        return e.json(400, {
          success: false,
          message: 'A natureza informada é inválida',
        })
      }

      // Valor a persistir na collection lancamentos (select Debito/Credito)
      var dbNatureza = normNatureza

      // 1. Validações básicas
      if (!contaId) {
        return e.json(400, {
          success: false,
          message: 'Selecione uma conta do plano de contas.',
        })
      }

      if (isNaN(valorTotal) || valorTotal <= 0) {
        return e.json(400, {
          success: false,
          message: 'O valor total deve ser maior que zero.',
        })
      }
      valorTotal = round2(valorTotal)

      if (!dataStr) {
        return e.json(400, {
          success: false,
          message: 'Informe a data do lançamento.',
        })
      }

      if (!descricao) {
        return e.json(400, {
          success: false,
          message: 'Informe a descrição do lançamento.',
        })
      }

      if (!favorecido) {
        return e.json(400, {
          success: false,
          message: 'Favorecido é obrigatório.',
        })
      }

      if (!formaPgto) {
        return e.json(400, {
          success: false,
          message: 'Forma de pagamento é obrigatória.',
        })
      }

      if (!vencimentoStr) {
        return e.json(400, {
          success: false,
          message: 'Data de vencimento é obrigatória.',
        })
      }

      var vencPart = vencimentoStr.split(' ')[0].split('T')[0]
      if (!vencPart || !/^\d{4}-\d{2}-\d{2}$/.test(vencPart)) {
        return e.json(400, {
          success: false,
          message: 'A data de vencimento informada é inválida.',
        })
      }
      var vencIso = vencPart + ' 00:00:00.000Z'

      var favRec = null
      try {
        favRec = $app.findRecordById('fornecedores', favorecido)
      } catch (_) {
        favRec = null
      }
      if (!favRec) {
        return e.json(400, {
          success: false,
          message: 'O favorecido informado não foi encontrado.',
        })
      }

      if (!Array.isArray(rawParcelas) || rawParcelas.length < 2) {
        return e.json(400, {
          success: false,
          message: 'O rateio deve conter no mínimo duas parcelas.',
        })
      }

      // 2. Validar conta: deve existir e ser analítica sem filhos ativos
      var contaRec = null
      try {
        contaRec = $app.findRecordById('plano_contas_itens', contaId)
      } catch (_) {
        contaRec = null
      }

      if (!contaRec) {
        return e.json(400, {
          success: false,
          message: 'A conta informada não foi encontrada no plano de contas.',
        })
      }

      var activeChildrenCount = 0
      try {
        var safeId = String(contaRec.id).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
        var filterChildren = 'conta_pai = "' + safeId + '" && ativo = true'
        if (typeof $app.countRecords === 'function') {
          activeChildrenCount = Number($app.countRecords('plano_contas_itens', filterChildren) || 0)
        } else {
          var childrenList = $app.findRecordsByFilter(
            'plano_contas_itens',
            filterChildren,
            '',
            1,
            0,
          )
          activeChildrenCount = childrenList ? childrenList.length : 0
        }
      } catch (countErr) {
        activeChildrenCount = 0
      }

      if (activeChildrenCount > 0) {
        return e.json(400, {
          success: false,
          message:
            'Conta totalizadora (possui subcontas ativas) não pode receber valores. Selecione uma conta analítica.',
        })
      }

      // Obter tipo (Debito/Credito) e natureza da conta caso aplicável
      var contaTipo = toStr(contaRec.getString ? contaRec.getString('tipo') : contaRec.get('tipo'))
      var contaNatureza = toStr(
        contaRec.getString ? contaRec.getString('natureza') : contaRec.get('natureza'),
      )
      // Se não vier especificado, assume Debito padrão de despesa administrativa
      var tipoLancamento = 'Debito'
      if (contaNatureza === 'Receita') {
        tipoLancamento = 'Credito'
      }

      // 3. Validar filiais e percentuais das parcelas
      var VALID_FILIAIS = {
        'Santo Disco': true,
        Spazio: true,
        BSide: true,
      }

      var sumPerc = 0
      var parcelasLimpos = []

      for (var p = 0; p < rawParcelas.length; p++) {
        var item = rawParcelas[p] || {}
        var fil = toStr(item.filial)
        var perc = round2(Number(item.percentual))

        if (!VALID_FILIAIS[fil]) {
          return e.json(400, {
            success: false,
            message:
              'Filial inválida: ' +
              (fil || 'vazia') +
              '. As filiais válidas são Santo Disco, Spazio e BSide.',
          })
        }

        if (isNaN(perc) || perc < 0 || perc > 100) {
          return e.json(400, {
            success: false,
            message: 'O percentual de cada parcela deve ser entre 0 e 100.',
          })
        }

        // Apenas inclui filiais com percentual positivo (> 0) na persistência de lançamentos
        if (perc > 0) {
          sumPerc = round2(sumPerc + perc)
          parcelasLimpos.push({
            filial: fil,
            percentual: perc,
          })
        }
      }

      if (parcelasLimpos.length < 2) {
        return e.json(400, {
          success: false,
          message: 'O rateio deve conter no mínimo duas parcelas com percentual maior que zero.',
        })
      }

      if (round2(sumPerc) !== 100) {
        return e.json(400, {
          success: false,
          message:
            'A soma dos percentuais deve ser exatamente 100%. Soma informada: ' + sumPerc + '%.',
        })
      }

      // 4. Cálculo dos valores de cada parcela com resíduo absorvido na última parcela positiva
      // Filiais com 0% foram filtradas e nunca recebem centavos residuais.
      var totalCentavos = Math.round(valorTotal * 100)
      var parcelasCalculadas = []
      var centavosDistribuidos = 0

      for (var k = 0; k < parcelasLimpos.length; k++) {
        var itemP = parcelasLimpos[k]
        var centavosParcela = 0
        if (k === parcelasLimpos.length - 1) {
          centavosParcela = totalCentavos - centavosDistribuidos
        } else {
          var valCalculado = round2(valorTotal * (itemP.percentual / 100))
          centavosParcela = Math.round(valCalculado * 100)
          centavosDistribuidos += centavosParcela
        }

        var valorParcela = centavosParcela / 100
        parcelasCalculadas.push({
          filial: itemP.filial,
          percentual: itemP.percentual,
          valor: valorParcela,
        })
      }

      // 5. Normalizar data do formato ISO para gravação PocketBase
      var datePart = dataStr.split(' ')[0].split('T')[0]
      var dateIso = datePart + ' 00:00:00.000Z'

      // 6. Resolução de filiais: rótulo -> nome oficial -> id na coleção filiais (ativos)
      // Mapeamento canônico idêntico ao frontend (src/services/lancamentosRateio.ts)
      var FILIAIS_RATEIO_MAPEAMENTO = {
        'Santo Disco': 'Santo Disco',
        Spazio: 'Spazio Santo Disco',
        BSide: 'BSide',
      }

      // Buscar filiais ativas para resolução por correspondência EXATA de nome
      var activeFiliais = []
      try {
        activeFiliais = $app.findRecordsByFilter('filiais', 'ativa != false', 'nome', 0, 0) || []
      } catch (filialErr) {
        console.warn('[lancamentos-rateio] Erro ao buscar filiais ativas:', filialErr)
        activeFiliais = []
      }

      var resolveFilialIdFromLabel = function (rotulo) {
        if (!rotulo) return ''
        var nomeOficial = FILIAIS_RATEIO_MAPEAMENTO[rotulo]
        if (!nomeOficial) {
          // Sem correspondência aproximada ou parcial
          return ''
        }
        for (var f = 0; f < activeFiliais.length; f++) {
          var rec = activeFiliais[f]
          var nomeRec = toStr(rec.getString ? rec.getString('nome') : rec.get('nome'))
          if (nomeRec === nomeOficial) {
            return rec.id || ''
          }
        }
        return ''
      }

      var anyFilialUnresolved = false

      // 7. Persistir mestre e parcelas em transação única
      var colLancamentos = $app.findCollectionByNameOrId('lancamentos')
      var masterRecordId = ''
      var parcelasCriadas = []

      $app.runInTransaction((txApp) => {
        // Criar registro mestre
        var masterRotulo = parcelasCalculadas[0] ? parcelasCalculadas[0].filial : ''
        var masterFilialId = resolveFilialIdFromLabel(masterRotulo)
        if (!masterFilialId) {
          anyFilialUnresolved = true
        }

        var masterRec = new Record(colLancamentos)
        masterRec.set('is_rateio_master', true)
        masterRec.set('ativo', true)
        if (masterFilialId) {
          masterRec.set('filial', masterFilialId)
        }
        masterRec.set('natureza', dbNatureza)
        masterRec.set('valor', valorTotal)
        masterRec.set('conta', contaId)
        masterRec.set('data', dateIso)
        masterRec.set('data_competencia', dateIso)
        masterRec.set('vencimento', vencIso)
        masterRec.set('descricao', descricao)
        masterRec.set('tipo', tipoLancamento)
        masterRec.set('tipo_pgto', formaPgto)
        masterRec.set('favorecido', favorecido)
        masterRec.set('destino', masterRotulo)
        masterRec.set('tipo_mov', 'Nao Gera XML')
        if (qtd !== null) {
          masterRec.set('qtd', qtd)
        }
        if (pesoTotal !== null) {
          masterRec.set('peso_total', pesoTotal)
        }
        if (valorUnit !== null) {
          masterRec.set('valor_unit', valorUnit)
        }
        if (valorPesoKg !== null) {
          masterRec.set('valor_peso_kg', valorPesoKg)
        }
        if (unidadeMedida) {
          masterRec.set('unidade_medida', unidadeMedida)
        }
        if (documento) {
          masterRec.set('documento', documento)
        }
        if (observacao) {
          masterRec.set('observacao', observacao)
        }
        if (contaPagamento) {
          masterRec.set('conta_pagamento', contaPagamento)
        }

        txApp.save(masterRec)
        masterRecordId = masterRec.id

        // Criar registros de parcela
        for (var idx = 0; idx < parcelasCalculadas.length; idx++) {
          var pData = parcelasCalculadas[idx]
          var parcelaRotulo = pData.filial
          var parcelaFilialId = resolveFilialIdFromLabel(parcelaRotulo)
          if (!parcelaFilialId) {
            anyFilialUnresolved = true
          }

          var parcelaRec = new Record(colLancamentos)
          parcelaRec.set('is_rateio_master', false)
          parcelaRec.set('origem_rateio', masterRecordId)
          parcelaRec.set('ativo', true)
          if (parcelaFilialId) {
            parcelaRec.set('filial', parcelaFilialId)
          }
          parcelaRec.set('natureza', dbNatureza)
          parcelaRec.set('valor', pData.valor)
          parcelaRec.set('conta', contaId)
          parcelaRec.set('data', dateIso)
          parcelaRec.set('data_competencia', dateIso)
          parcelaRec.set('vencimento', vencIso)
          parcelaRec.set('descricao', descricao)
          parcelaRec.set('tipo', tipoLancamento)
          parcelaRec.set('tipo_pgto', formaPgto)
          parcelaRec.set('favorecido', favorecido)
          parcelaRec.set('destino', parcelaRotulo)
          parcelaRec.set('tipo_mov', 'Nao Gera XML')
          if (qtd !== null) {
            parcelaRec.set('qtd', qtd)
          }
          if (pesoTotal !== null) {
            parcelaRec.set('peso_total', pesoTotal)
          }
          if (valorUnit !== null) {
            parcelaRec.set('valor_unit', valorUnit)
          }
          if (valorPesoKg !== null) {
            parcelaRec.set('valor_peso_kg', valorPesoKg)
          }
          if (unidadeMedida) {
            parcelaRec.set('unidade_medida', unidadeMedida)
          }
          if (documento) {
            parcelaRec.set('documento', documento)
          }
          if (observacao) {
            parcelaRec.set('observacao', observacao)
          }
          if (contaPagamento) {
            parcelaRec.set('conta_pagamento', contaPagamento)
          }

          txApp.save(parcelaRec)
          parcelasCriadas.push({
            id: parcelaRec.id,
            filial: pData.filial,
            percentual: pData.percentual,
            valor: pData.valor,
          })
        }
      })

      console.log(
        '[lancamentos-rateio] Rateio criado com sucesso: mestre=' +
          masterRecordId +
          ', parcelas=' +
          parcelasCriadas.length,
      )

      var responseData = {
        success: true,
        message: 'Lançamento rateado criado com sucesso.',
        mestreId: masterRecordId,
        parcelas: parcelasCriadas,
      }
      if (anyFilialUnresolved) {
        responseData.filiais_nao_resolvidas = true
      }

      return e.json(200, responseData)
    } catch (err) {
      console.error('[lancamentos-rateio] Erro ao criar rateio:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível criar o lançamento rateado.',
      })
    }
  },
  $apis.requireAuth(),
)
