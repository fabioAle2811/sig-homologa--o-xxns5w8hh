// pocketbase/migrations/0241_restore_lote_e3be6a3e.js
// Migration pontual para recriar as 10 parcelas faltantes do lote e3be6a3e-8c83-4cd0-b764-eae933993684
migrate(
  (app) => {
    try {
      const loteId = 'e3be6a3e-8c83-4cd0-b764-eae933993684'
      const existing = app.findRecordsByFilter(
        'lancamentos',
        'lote_id = {:loteId}',
        'parcela_atual',
        20,
        0,
        {
          loteId: loteId,
        },
      )

      console.log(
        'Migration 0241: registros existentes no lote antes da execucao:',
        existing ? existing.length : 0,
      )

      // Identificar quais parcelas já existem
      const existingParcelas = {}
      let templateRecord = null

      if (existing && existing.length > 0) {
        for (let i = 0; i < existing.length; i++) {
          const rec = existing[i]
          const pAtual = Number(rec.get('parcela_atual'))
          existingParcelas[pAtual] = rec.id
          if (!templateRecord) {
            templateRecord = rec
          }
        }
      }

      if (!templateRecord) {
        // Tenta buscar diretamente xgbgb1csi5dzcuc ou lsv0e1lk93ra74q
        try {
          templateRecord = app.findRecordById('lancamentos', 'xgbgb1csi5dzcuc')
        } catch (_) {
          try {
            templateRecord = app.findRecordById('lancamentos', 'lsv0e1lk93ra74q')
          } catch (e2) {
            console.log('Migration 0241: template record nao encontrado')
            return
          }
        }
      }

      const col = app.findCollectionByNameOrId('lancamentos')

      // Mapeamento exato das parcelas 1 a 10 com vencimento
      const parcelasDef = [
        { parcela: 1, vencimento: '2026-02-10 00:00:00.000Z' },
        { parcela: 2, vencimento: '2026-03-10 00:00:00.000Z' },
        { parcela: 3, vencimento: '2026-04-10 00:00:00.000Z' },
        { parcela: 4, vencimento: '2026-05-10 00:00:00.000Z' },
        { parcela: 5, vencimento: '2026-06-10 00:00:00.000Z' },
        { parcela: 6, vencimento: '2026-07-10 00:00:00.000Z' },
        { parcela: 7, vencimento: '2026-08-10 00:00:00.000Z' },
        { parcela: 8, vencimento: '2026-09-10 00:00:00.000Z' },
        { parcela: 9, vencimento: '2026-10-10 00:00:00.000Z' },
        { parcela: 10, vencimento: '2026-11-10 00:00:00.000Z' },
      ]

      let criados = 0

      for (let j = 0; j < parcelasDef.length; j++) {
        const item = parcelasDef[j]
        if (existingParcelas[item.parcela]) {
          console.log(
            'Migration 0241: parcela ' +
              item.parcela +
              ' ja existe (id=' +
              existingParcelas[item.parcela] +
              '), pulando.',
          )
          continue
        }

        const newRec = new Record(col)

        // Copiar todos os campos do templateRecord
        newRec.set('data', templateRecord.get('data'))
        newRec.set('conta', templateRecord.get('conta'))
        newRec.set('valor', templateRecord.get('valor'))
        newRec.set('tipo', templateRecord.get('tipo'))
        newRec.set('descricao', templateRecord.get('descricao'))
        newRec.set('documento', templateRecord.get('documento'))
        newRec.set('conciliado', false)
        newRec.set('compromisso_id', templateRecord.get('compromisso_id'))
        newRec.set('tipo_mov', templateRecord.get('tipo_mov'))
        newRec.set('favorecido', templateRecord.get('favorecido'))
        newRec.set('conta_pagamento', templateRecord.get('conta_pagamento'))
        newRec.set('unidade_medida', templateRecord.get('unidade_medida'))
        newRec.set('qtd', templateRecord.get('qtd'))
        newRec.set('peso_total', templateRecord.get('peso_total'))
        newRec.set('valor_unit', templateRecord.get('valor_unit'))
        newRec.set('valor_peso_kg', templateRecord.get('valor_peso_kg'))
        newRec.set('destino', templateRecord.get('destino'))
        newRec.set('transf_mogo', templateRecord.get('transf_mogo'))
        newRec.set('nf_assinada', templateRecord.get('nf_assinada'))
        newRec.set('conferente_id', templateRecord.get('conferente_id'))
        newRec.set('lote_id', loteId)
        newRec.set('recorrencia', templateRecord.get('recorrencia'))
        newRec.set('num_parcelas', templateRecord.get('num_parcelas'))
        newRec.set('tipo_pgto', templateRecord.get('tipo_pgto'))
        newRec.set('chave_acesso', templateRecord.get('chave_acesso'))
        newRec.set('natureza', templateRecord.get('natureza'))
        newRec.set('mogo_erro_motivo', templateRecord.get('mogo_erro_motivo'))
        newRec.set('recorrencia_id', templateRecord.get('recorrencia_id'))
        newRec.set('ativo', templateRecord.get('ativo'))
        newRec.set('filial', templateRecord.get('filial'))
        newRec.set('validado', false)
        newRec.set('liquidado', false)
        newRec.set('data_liquidacao', null)
        newRec.set('conta_liquidacao', null)
        newRec.set('valor_liquidacao', 0)
        newRec.set('multa', templateRecord.get('multa'))
        newRec.set('juros', templateRecord.get('juros'))
        newRec.set('outras_taxas', templateRecord.get('outras_taxas'))
        newRec.set('desconto', templateRecord.get('desconto'))
        newRec.set('liquidacao_id', '')
        newRec.set('tipo_origem', templateRecord.get('tipo_origem'))
        newRec.set('aguardando_aprovacao', false)
        newRec.set('origem_importacao', templateRecord.get('origem_importacao'))
        newRec.set('editado', templateRecord.get('editado'))
        newRec.set('transferencia_id', '')
        newRec.set('conciliado_mov_id', '')
        newRec.set('modalidade', templateRecord.get('modalidade'))
        newRec.set('sku', templateRecord.get('sku'))
        newRec.set('produto', templateRecord.get('produto'))

        // Campos específicos que mudam
        newRec.set('parcela_atual', item.parcela)
        newRec.set('vencimento', item.vencimento)
        newRec.set('data_competencia', item.vencimento)

        app.save(newRec)
        criados++
        console.log(
          'Migration 0241: parcela ' +
            item.parcela +
            ' criada com id=' +
            newRec.id +
            ' vencimento=' +
            item.vencimento,
        )
      }

      console.log('Migration 0241 concluida. Novos registros criados: ' + criados)
    } catch (err) {
      console.log('Migration 0241: erro na execucao:', err)
      throw err
    }
  },
  (app) => {
    // Revert: remove apenas as parcelas 1 a 10 criadas por esta migracao se necessario
  },
)
