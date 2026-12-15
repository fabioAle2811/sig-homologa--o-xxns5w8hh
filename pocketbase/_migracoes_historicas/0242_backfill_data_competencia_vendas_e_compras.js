// pocketbase/migrations/0242_backfill_data_competencia_vendas_e_compras.js
migrate(
  (app) => {
    try {
      const loteProtegido = 'e3be6a3e-8c83-4cd0-b764-eae933993684'

      // (a) Lançamentos com lote_id contendo "dre-vendas-" OU "banco-vendas-" com data_competencia vazio/ausente:
      // preencher data_competencia = data (a data da venda já gravada no registro).
      let vendasAtualizadas = 0
      let hasMoreVendas = true

      while (hasMoreVendas) {
        const vendasRecs = app.findRecordsByFilter(
          'lancamentos',
          '(lote_id ~ "dre-vendas-" || lote_id ~ "banco-vendas-") && (data_competencia = "" || data_competencia = null)',
          '',
          500,
          0,
        )

        if (!vendasRecs || vendasRecs.length === 0) {
          hasMoreVendas = false
          break
        }

        for (let i = 0; i < vendasRecs.length; i++) {
          const rec = vendasRecs[i]
          const dataVenda = rec.get('data')
          if (dataVenda) {
            rec.set('data_competencia', dataVenda)
            app.save(rec)
            vendasAtualizadas++
          }
        }

        // Se retornou menos que 500 ou nenhum registro pôde ser atualizado para evitar loop infinito
        if (vendasRecs.length < 500) {
          hasMoreVendas = false
        }
      }

      console.log('Migration 0242: Lançamentos DRE/banco-vendas atualizados:', vendasAtualizadas)

      // (b) Parcelas de compras com data_competencia vazio (lotes parcelados "Mais de uma vez"):
      // preencher data_competencia = vencimento do próprio registro.
      // NÃO alterar os 2 registros sobreviventes originais nem as parcelas do lote e3be6a3e-8c83-4cd0-b764-eae933993684.
      let parcelasAtualizadas = 0
      let hasMoreParcelas = true

      while (hasMoreParcelas) {
        const parcelasRecs = app.findRecordsByFilter(
          'lancamentos',
          'recorrencia = "Mais de uma vez" && (data_competencia = "" || data_competencia = null) && (lote_id != "" && lote_id != null)',
          '',
          500,
          0,
        )

        if (!parcelasRecs || parcelasRecs.length === 0) {
          hasMoreParcelas = false
          break
        }

        for (let j = 0; j < parcelasRecs.length; j++) {
          const rec = parcelasRecs[j]
          const loteId = String(rec.get('lote_id') || '')

          // Exclusão explícita de segurança
          if (loteId === loteProtegido || loteId.indexOf('e3be6a3e') >= 0) {
            continue
          }

          const vencimento = rec.get('vencimento')
          if (vencimento) {
            rec.set('data_competencia', vencimento)
            app.save(rec)
            parcelasAtualizadas++
          }
        }

        if (parcelasRecs.length < 500) {
          hasMoreParcelas = false
        }
      }

      console.log('Migration 0242: Parcelas de compras atualizadas:', parcelasAtualizadas)
    } catch (err) {
      console.log('Migration 0242: erro na execução:', err)
      throw err
    }
  },
  (app) => {
    // Revert opcional/no-op pois backfill restaura campos que estavam nulos
  },
)
