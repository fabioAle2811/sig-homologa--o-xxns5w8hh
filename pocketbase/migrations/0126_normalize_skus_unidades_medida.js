migrate(
  (app) => {
    // 1. Carrega todas as unidades de medida cadastradas
    let unidades = []
    try {
      unidades = app.findRecordsByFilter('unidades_medida', '1=1', '', 500, 0)
    } catch (e) {
      console.log('[0126_normalize_skus_unidades_medida] Erro ao buscar unidades_medida:', e)
      return
    }

    if (!unidades || unidades.length === 0) {
      console.log('[0126_normalize_skus_unidades_medida] Nenhuma unidade_medida encontrada.')
      return
    }

    // 2. Para cada unidade de medida oficial, atualiza os campos na tabela skus quando
    // TRIM(LOWER(col)) == LOWER(sigla) e col != sigla.
    // Isso garante idempotência e cobre todas as unidades cadastradas (ex: "UNID" -> "Unid", "kg" -> "KG").
    for (let i = 0; i < unidades.length; i++) {
      const u = unidades[i]
      const sigla = (u.getString ? u.getString('sigla') : u.get('sigla')) || ''
      const siglaTrimmed = sigla.trim()
      if (!siglaTrimmed) continue

      const lowerSigla = siglaTrimmed.toLowerCase()

      // Executa UPDATE nos três campos de skus
      // SQLite: TRIM(LOWER(col)) = :lower AND col != :official
      const sqlCompra = `
        UPDATE skus
        SET unidade_compra = {:official}
        WHERE unidade_compra IS NOT NULL
          AND TRIM(LOWER(unidade_compra)) = {:lower}
          AND unidade_compra != {:official}
      `
      app.db().newQuery(sqlCompra).bind({ official: siglaTrimmed, lower: lowerSigla }).execute()

      const sqlConsumo = `
        UPDATE skus
        SET unidade_consumo = {:official}
        WHERE unidade_consumo IS NOT NULL
          AND TRIM(LOWER(unidade_consumo)) = {:lower}
          AND unidade_consumo != {:official}
      `
      app.db().newQuery(sqlConsumo).bind({ official: siglaTrimmed, lower: lowerSigla }).execute()

      const sqlContagem = `
        UPDATE skus
        SET unidade_contagem = {:official}
        WHERE unidade_contagem IS NOT NULL
          AND TRIM(LOWER(unidade_contagem)) = {:lower}
          AND unidade_contagem != {:official}
      `
      app.db().newQuery(sqlContagem).bind({ official: siglaTrimmed, lower: lowerSigla }).execute()
    }

    console.log('[0126_normalize_skus_unidades_medida] Normalização concluída com sucesso.')
  },
  (app) => {
    // Normalização one-time idempotente de dados; revert é no-op.
  },
)
