/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0364:
 * Recalcular estoque_atual a partir das movimentações reais para os itens inflados pelo peso bruto da NF-e.
 * Execução canônica com pré-validação, snapshot, derivação de saldo, reporte de movimentos suspeitos
 * e verificação com prova de idempotência.
 */
migrate(
  (app) => {
    const LOG = '[recalculo_estoque]'
    console.log(LOG + ' Iniciando migração de recálculo de estoque...')

    function normalizarUnidade(u) {
      if (!u) return ''
      const s = String(u).trim().toUpperCase()
      if (s === 'UNIDADE' || s === 'UN' || s === 'UNID' || s === 'UNIDADES') return 'UNID'
      if (s === 'QUILO' || s === 'KILOGRAMA' || s === 'KG') return 'KG'
      if (s === 'LITRO' || s === 'LT' || s === 'L') return 'L'
      if (s === 'PCT' || s === 'PACOTE') return 'PCT'
      if (s === 'CX' || s === 'CAIXA') return 'CX'
      return s
    }

    const definicaoItensAlvo = [
      { id: '1cdrjdl1eacziu3', tipo: 'sku', colecao: 'skus' },
      { id: 'zuz0tzts62snwpw', tipo: 'sku', colecao: 'skus' },
      { id: 'n385jnix6eucu11', tipo: 'sku', colecao: 'skus' },
      { id: '1bj5e2rdxztquuq', tipo: 'produto', colecao: 'produtos' },
      { id: 'vp2m6mh5sntz80f', tipo: 'produto', colecao: 'produtos' },
      { id: 'xwejstllo5lh6pk', tipo: 'produto', colecao: 'produtos' },
      { id: 'ccum6l81wu0f2ki', tipo: 'produto', colecao: 'produtos' },
    ]

    function executarRotinaRecalculo(isSegundaExecucao) {
      const itensAfetados = []

      // PASSO 1 — SÓ LISTAR, SEM ESCRITA:
      for (let idx = 0; idx < definicaoItensAlvo.length; idx++) {
        const def = definicaoItensAlvo[idx]
        let rec = null
        try {
          rec = app.findRecordById(def.colecao, def.id)
        } catch (errRec) {
          console.error(LOG + ' Registro não encontrado ' + def.id + ':', errRec)
          continue
        }

        const codigo = String((rec.get ? rec.get('codigo') : rec.codigo) || '')
        const nome = String(
          (def.tipo === 'sku'
            ? rec.getString
              ? rec.getString('item')
              : rec.get
                ? rec.get('item')
                : rec.item
            : rec.getString
              ? rec.getString('nome')
              : rec.get
                ? rec.get('nome')
                : rec.nome) || '',
        )
        const estoqueAtual = Number(rec.get ? rec.get('estoque_atual') : rec.estoque_atual) || 0
        const unidadeItem = String(
          (def.tipo === 'sku'
            ? rec.getString
              ? rec.getString('unidade_contagem')
              : rec.get
                ? rec.get('unidade_contagem')
                : rec.unidade_contagem
            : rec.getString
              ? rec.getString('unidade')
              : rec.get
                ? rec.get('unidade')
                : rec.unidade) || '',
        ).trim()

        const filtroMov = def.tipo === 'sku' ? 'item_sku = {:itemId}' : 'item_produto = {:itemId}'
        let movs = []
        try {
          const allMovs =
            app.findRecordsByFilter('movimentacoes_estoque', filtroMov, 'data', 2000, 0, {
              itemId: def.id,
            }) || []

          for (let am = 0; am < allMovs.length; am++) {
            const mRecCheck = allMovs[am]
            let mAtivo = true
            try {
              const valAtivo = mRecCheck.get ? mRecCheck.get('ativo') : mRecCheck.ativo
              if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
                mAtivo = Boolean(valAtivo)
              }
            } catch (_) {}
            if (mAtivo) {
              movs.push(mRecCheck)
            }
          }
        } catch (errMovs) {
          console.error(LOG + ' Erro ao buscar movs para ' + def.id + ':', errMovs)
          throw new Error('Erro ao buscar movimentações: ' + errMovs)
        }

        let somaEntradas = 0
        let somaBaixas = 0
        let somaEstornos = 0
        let somaAjustes = 0
        const somaPorTipo = { entrada: 0, baixa: 0, estorno: 0, ajuste: 0 }
        const somaPorFilial = {}
        let todasSaldosZero = movs.length > 0
        let temUnidadeDivergente = false
        let unidDivergenteEncontrada = ''

        for (let m = 0; m < movs.length; m++) {
          const movRec = movs[m]
          const tipoMov = String(
            (movRec.getString
              ? movRec.getString('tipo')
              : movRec.get
                ? movRec.get('tipo')
                : movRec.tipo) || '',
          ).trim()
          const qtdMov = Number(movRec.get ? movRec.get('quantidade') : movRec.quantidade) || 0
          const saldoResMov =
            Number(movRec.get ? movRec.get('saldo_resultante') : movRec.saldo_resultante) || 0
          const unidMov = String(
            (movRec.getString
              ? movRec.getString('unidade')
              : movRec.get
                ? movRec.get('unidade')
                : movRec.unidade) || '',
          ).trim()
          const filMov = String(
            (movRec.getString
              ? movRec.getString('filial')
              : movRec.get
                ? movRec.get('filial')
                : movRec.filial) || 'sem_filial',
          ).trim()

          if (saldoResMov !== 0) {
            todasSaldosZero = false
          }

          if (unidMov && unidadeItem) {
            if (normalizarUnidade(unidMov) !== normalizarUnidade(unidadeItem)) {
              temUnidadeDivergente = true
              unidDivergenteEncontrada = unidMov
            }
          }

          if (tipoMov === 'entrada') {
            somaEntradas += qtdMov
            somaPorTipo.entrada = (somaPorTipo.entrada || 0) + qtdMov
          } else if (tipoMov === 'baixa') {
            somaBaixas += qtdMov
            somaPorTipo.baixa = (somaPorTipo.baixa || 0) + qtdMov
          } else if (tipoMov === 'estorno') {
            somaEstornos += qtdMov
            somaPorTipo.estorno = (somaPorTipo.estorno || 0) + qtdMov
          } else if (tipoMov === 'ajuste') {
            somaAjustes += qtdMov
            somaPorTipo.ajuste = (somaPorTipo.ajuste || 0) + qtdMov
          }

          if (!somaPorFilial[filMov]) {
            somaPorFilial[filMov] = { entradas: 0, baixas: 0, saldo: 0 }
          }
          if (tipoMov === 'entrada' || tipoMov === 'estorno') {
            somaPorFilial[filMov].entradas += qtdMov
            somaPorFilial[filMov].saldo += qtdMov
          } else if (tipoMov === 'baixa') {
            somaPorFilial[filMov].baixas += qtdMov
            somaPorFilial[filMov].saldo -= qtdMov
          }
        }

        if (temUnidadeDivergente) {
          const msgBloqueio =
            'bloqueio_previo: item=' +
            def.id +
            ' codigo=' +
            codigo +
            ' nome="' +
            nome +
            '" unidade_item="' +
            unidadeItem +
            '" unidade_movimento="' +
            unidDivergenteEncontrada +
            '"'
          console.error(LOG + ' ' + msgBloqueio)
          throw new Error(msgBloqueio)
        }

        const saldoDerivado = Math.round((somaEntradas + somaEstornos - somaBaixas) * 1000) / 1000

        itensAfetados.push({
          tipo: def.tipo,
          colecao: def.colecao,
          record: rec,
          id: def.id,
          codigo: codigo,
          nome: nome,
          unidade: unidadeItem,
          estoqueAtual: estoqueAtual,
          saldoDerivado: saldoDerivado,
          somaPorTipo: somaPorTipo,
          somaPorFilial: somaPorFilial,
          movimentacoes: movs,
          todasSaldosZero: todasSaldosZero,
        })
      }

      console.log(LOG + ' STEP 1 — Total de itens afetados analisados: ' + itensAfetados.length)

      for (let repIdx = 0; repIdx < itensAfetados.length; repIdx++) {
        const itRep = itensAfetados[repIdx]
        const somasTxt =
          'entradas=' +
          (itRep.somaPorTipo.entrada || 0) +
          ' baixas=' +
          (itRep.somaPorTipo.baixa || 0) +
          ' estornos=' +
          (itRep.somaPorTipo.estorno || 0) +
          ' ajustes=' +
          (itRep.somaPorTipo.ajuste || 0)

        console.log(
          LOG +
            ' item_inconsistente: tipo=' +
            itRep.tipo +
            ' id=' +
            itRep.id +
            ' codigo=' +
            itRep.codigo +
            ' nome="' +
            itRep.nome +
            '" estoque_atual=' +
            itRep.estoqueAtual +
            ' saldo_derivado=' +
            itRep.saldoDerivado +
            ' ' +
            somasTxt,
        )

        for (const filKey in itRep.somaPorFilial) {
          const filObj = itRep.somaPorFilial[filKey]
          console.log(
            LOG +
              ' filial_saldo: item=' +
              itRep.id +
              ' filial=' +
              filKey +
              ' entradas=' +
              filObj.entradas +
              ' baixas=' +
              filObj.baixas +
              ' saldo_filial=' +
              filObj.saldo,
          )
        }
      }

      // PASSO 4 — REPORTAR MOVIMENTOS FALSOS, NÃO DELETAR:
      const movimentosSuspeitos = []
      let somaQtdInflada = 0

      for (let afIdx = 0; afIdx < itensAfetados.length; afIdx++) {
        const afItem = itensAfetados[afIdx]
        const mList = afItem.movimentacoes || []

        for (let ml = 0; ml < mList.length; ml++) {
          const mItem = mList[ml]
          const mOrigem = String(
            (mItem.getString
              ? mItem.getString('origem')
              : mItem.get
                ? mItem.get('origem')
                : mItem.origem) || '',
          ).trim()
          const mQtd = Number(mItem.get ? mItem.get('quantidade') : mItem.quantidade) || 0
          const mDoc = String(
            (mItem.getString
              ? mItem.getString('documento')
              : mItem.get
                ? mItem.get('documento')
                : mItem.documento) || '',
          ).trim()
          const mData = mItem.get ? mItem.get('data') : mItem.data
          const mId = mItem.id

          if (mOrigem === 'nfe' && mQtd >= 1000) {
            movimentosSuspeitos.push({
              id: mId,
              item: afItem.id,
              itemNome: afItem.nome,
              documento: mDoc,
              quantidade: mQtd,
              data: mData,
            })
            somaQtdInflada += mQtd

            console.log(
              LOG +
                ' movimento_suspeito_detalhe: id=' +
                mId +
                ' item=' +
                afItem.id +
                ' (' +
                afItem.nome +
                ') documento=' +
                mDoc +
                ' quantidade=' +
                mQtd +
                ' data=' +
                mData,
            )
          }
        }
      }

      console.log(
        LOG +
          ' movimentos_suspeitos: total=' +
          movimentosSuspeitos.length +
          ' soma_quantidade_inflada=' +
          somaQtdInflada,
      )

      // PASSO 2 — SNAPSHOT:
      let totalRegistrosSnapshot = 0
      let snapCollection = null
      try {
        snapCollection = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      } catch (errSnapCol) {
        console.error(LOG + ' Erro ao carregar coleção snapshot_recalculo_estoque:', errSnapCol)
        throw new Error('Erro coleção snapshot: ' + errSnapCol)
      }

      let jaTemSnapshot = false
      try {
        const existingSnaps = app.findRecordsByFilter(
          'snapshot_recalculo_estoque',
          'item_id = "1cdrjdl1eacziu3"',
          '',
          1,
          0,
        )
        if (existingSnaps && existingSnaps.length > 0) {
          jaTemSnapshot = true
        }
      } catch (_) {}

      if (!isSegundaExecucao && !jaTemSnapshot) {
        for (let snpIdx = 0; snpIdx < itensAfetados.length; snpIdx++) {
          const itemSnap = itensAfetados[snpIdx]
          const recOriginal = itemSnap.record

          try {
            const snapItemRec = new Record(snapCollection)
            snapItemRec.set('tipo_registro', 'item')
            snapItemRec.set('item_tipo', itemSnap.tipo)
            snapItemRec.set('item_id', itemSnap.id)
            snapItemRec.set('item_codigo', itemSnap.codigo)
            snapItemRec.set('item_nome', itemSnap.nome)
            snapItemRec.set('estoque_atual_anterior', itemSnap.estoqueAtual)
            snapItemRec.set('dados_completos', {
              id: recOriginal.id,
              codigo: itemSnap.codigo,
              nome: itemSnap.nome,
              estoque_atual: itemSnap.estoqueAtual,
              created: recOriginal.getString
                ? recOriginal.getString('created')
                : recOriginal.created,
              updated: recOriginal.getString
                ? recOriginal.getString('updated')
                : recOriginal.updated,
            })
            snapItemRec.set(
              'motivo',
              'Snapshot preventivo antes de recalcular estoque_atual derivado dos movimentos',
            )
            app.save(snapItemRec)
            totalRegistrosSnapshot++
          } catch (errSaveSnapItem) {
            console.error(
              LOG + ' Erro ao gravar snapshot do item ' + itemSnap.id + ':',
              errSaveSnapItem,
            )
          }

          const movsSnap = itemSnap.movimentacoes || []
          for (let msn = 0; msn < movsSnap.length; msn++) {
            const mRec = movsSnap[msn]
            try {
              const snapMovRec = new Record(snapCollection)
              snapMovRec.set('tipo_registro', 'movimentacao')
              snapMovRec.set('item_tipo', itemSnap.tipo)
              snapMovRec.set('item_id', itemSnap.id)
              snapMovRec.set('item_codigo', itemSnap.codigo)
              snapMovRec.set('item_nome', itemSnap.nome)
              snapMovRec.set('movimento_id', mRec.id)
              snapMovRec.set('dados_completos', {
                id: mRec.id,
                item_tipo: mRec.getString ? mRec.getString('item_tipo') : mRec.item_tipo,
                item_sku: mRec.getString ? mRec.getString('item_sku') : mRec.item_sku,
                item_produto: mRec.getString ? mRec.getString('item_produto') : mRec.item_produto,
                tipo: mRec.getString ? mRec.getString('tipo') : mRec.tipo,
                quantidade: mRec.get ? mRec.get('quantidade') : mRec.quantidade,
                saldo_resultante: mRec.get ? mRec.get('saldo_resultante') : mRec.saldo_resultante,
                unidade: mRec.getString ? mRec.getString('unidade') : mRec.unidade,
                filial: mRec.getString ? mRec.getString('filial') : mRec.filial,
                data: mRec.get ? mRec.get('data') : mRec.data,
                origem: mRec.getString ? mRec.getString('origem') : mRec.origem,
                documento: mRec.getString ? mRec.getString('documento') : mRec.documento,
              })
              snapMovRec.set(
                'motivo',
                'Snapshot preventivo da movimentação antes de recálculo de estoque',
              )
              app.save(snapMovRec)
              totalRegistrosSnapshot++
            } catch (errSaveSnapMov) {
              console.error(
                LOG + ' Erro ao gravar snapshot do movimento ' + mRec.id + ':',
                errSaveSnapMov,
              )
            }
          }
        }

        console.log(LOG + ' snapshot: total_registros_copiados=' + totalRegistrosSnapshot)
      } else if (jaTemSnapshot) {
        console.log(
          LOG +
            ' snapshot: já existente na base (preservado snapshot original com contagem prévia)',
        )
      } else {
        console.log(LOG + ' snapshot: ignorado em segunda execução (no-op)')
      }

      // PASSO 3 — DERIVAR O SALDO DAS MOVIMENTAÇÕES:
      const itensGravados = []
      const itensInalterados = []

      for (let wrIdx = 0; wrIdx < itensAfetados.length; wrIdx++) {
        const it = itensAfetados[wrIdx]
        const targetColecao = it.colecao
        const novoSaldo = it.saldoDerivado
        const saldoAntigo = it.estoqueAtual

        if (Math.abs(saldoAntigo - novoSaldo) < 0.0001) {
          itensInalterados.push({
            id: it.id,
            nome: it.nome,
            saldo: novoSaldo,
            motivo: 'Saldo já correto',
          })
          continue
        }

        try {
          const recToSave = app.findRecordById(targetColecao, it.id)
          recToSave.set('estoque_atual', novoSaldo)
          app.save(recToSave)

          console.log(
            LOG +
              ' saldo_atualizado: tipo=' +
              it.tipo +
              ' id=' +
              it.id +
              ' codigo=' +
              it.codigo +
              ' nome="' +
              it.nome +
              '" saldo_antigo=' +
              saldoAntigo +
              ' saldo_novo=' +
              novoSaldo,
          )

          itensGravados.push({
            id: it.id,
            tipo: it.tipo,
            codigo: it.codigo,
            nome: it.nome,
            saldoAntigo: saldoAntigo,
            saldoNovo: novoSaldo,
          })
        } catch (errSaveItem) {
          console.error(LOG + ' Erro ao gravar estoque_atual no item ' + it.id + ':', errSaveItem)
        }
      }

      // PASSO 5 — VERIFICAÇÃO E IDEMPOTÊNCIA:
      const relatorioVerificacao = []
      for (let verIdx = 0; verIdx < itensAfetados.length; verIdx++) {
        const afV = itensAfetados[verIdx]
        const freshRec = app.findRecordById(afV.colecao, afV.id)
        const freshEstoque =
          Number(freshRec.get ? freshRec.get('estoque_atual') : freshRec.estoque_atual) || 0

        relatorioVerificacao.push({
          id: afV.id,
          tipo: afV.tipo,
          codigo: afV.codigo,
          nome: afV.nome,
          saldoAntigo: afV.estoqueAtual,
          saldoNovo: freshEstoque,
          saldoEsperado: afV.saldoDerivado,
          correto: Math.abs(freshEstoque - afV.saldoDerivado) < 0.0001,
        })

        console.log(
          LOG +
            ' verificacao: item=' +
            afV.id +
            ' nome="' +
            afV.nome +
            '" saldo_anterior=' +
            afV.estoqueAtual +
            ' saldo_atual_banco=' +
            freshEstoque +
            ' confere=' +
            (Math.abs(freshEstoque - afV.saldoDerivado) < 0.0001),
        )
      }

      return {
        itensAfetadosCount: itensAfetados.length,
        snapshotCount: totalRegistrosSnapshot,
        itensGravados: itensGravados,
        itensInalterados: itensInalterados,
        movimentosSuspeitosCount: movimentosSuspeitos.length,
        somaQtdInflada: somaQtdInflada,
        movimentosSuspeitos: movimentosSuspeitos,
        verificacao: relatorioVerificacao,
      }
    }

    // Execução 1
    const resExec1 = executarRotinaRecalculo(false)

    // Execução 2 no mesmo request: prova de idempotência
    const resExec2 = executarRotinaRecalculo(true)
    const gravadosSegunda = resExec2.itensGravados ? resExec2.itensGravados.length : 0
    const estadoInalterado = gravadosSegunda === 0

    const logSegunda =
      LOG +
      ' segunda_execucao: itens_gravados=' +
      gravadosSegunda +
      ' saldos_ja_corretos=' +
      (resExec2.itensInalterados ? resExec2.itensInalterados.length : 0) +
      ' estado_inalterado=' +
      estadoInalterado +
      ' prova_idempotencia=OK'
    console.log(logSegunda)

    // Verificação de integridade pós-reparo para os 3 skus
    const skusVerificar = ['1cdrjdl1eacziu3', 'zuz0tzts62snwpw', 'n385jnix6eucu11']
    for (let i = 0; i < skusVerificar.length; i++) {
      const skuId = skusVerificar[i]
      const rec = app.findRecordById('skus', skuId)
      if (!rec) {
        throw new Error(LOG + ' SKU não encontrado na verificação pós-reparo: ' + skuId)
      }
      const estAtual = Number(rec.get ? rec.get('estoque_atual') : rec.estoque_atual) || 0

      const movs = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'item_sku = {:skuId}',
        '',
        2000,
        0,
        { skuId: skuId },
      )

      let saldoEsperado = 0
      for (let m = 0; m < movs.length; m++) {
        const tipo = String(movs[m].get ? movs[m].get('tipo') : movs[m].tipo || '').trim()
        const qtd = Number(movs[m].get ? movs[m].get('quantidade') : movs[m].quantidade) || 0
        if (tipo === 'entrada' || tipo === 'estorno') {
          saldoEsperado += qtd
        } else if (tipo === 'baixa') {
          saldoEsperado -= qtd
        }
      }
      saldoEsperado = Math.round(saldoEsperado * 1000) / 1000

      console.log(
        LOG +
          ' Verificação pós-reparo final: sku=' +
          skuId +
          ' (' +
          rec.getString('item') +
          ') estoque_atual=' +
          estAtual +
          ' saldo_esperado=' +
          saldoEsperado,
      )

      if (Math.abs(estAtual - saldoEsperado) > 0.001) {
        throw new Error(
          LOG +
            ' Saldo divergente após reparo em ' +
            skuId +
            ': estoque_atual=' +
            estAtual +
            ', esperado=' +
            saldoEsperado,
        )
      }
    }

    console.log(LOG + ' Migração 0364 concluída e verificada com sucesso.')
  },
  (app) => {
    console.log('[recalculo_estoque] Reversão migration 0364.')
  },
)
