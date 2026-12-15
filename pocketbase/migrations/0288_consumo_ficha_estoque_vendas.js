/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0288:
 * 1. Adiciona campo conta_estoque (bool, default false) na coleção produtos e backfill idempotente:
 *    conta_estoque = true para produtos com tipo = 'Revenda' e false para os demais.
 * 2. Adiciona campo produto_id (relation para produtos, single, opcional, sem cascade) na coleção vendas_itens.
 * 3. Adiciona o valor 'venda' ao select fechado origem na coleção movimentacoes_estoque.
 * 4. Registra regra CERBERO em regras_negocio para o módulo Estoque.
 */

migrate(
  (app) => {
    // -------------------------------------------------------------------------
    // 1. Campo conta_estoque na coleção produtos
    // -------------------------------------------------------------------------
    const produtosCol = app.findCollectionByNameOrId('produtos')
    if (!produtosCol.fields.getByName('conta_estoque')) {
      produtosCol.fields.add(
        new BoolField({
          name: 'conta_estoque',
          required: false,
        }),
      )
      app.save(produtosCol)
    }

    // Backfill idempotente: Revenda = true, demais = false
    app.db().newQuery("UPDATE produtos SET conta_estoque = 1 WHERE tipo = 'Revenda'").execute()
    app
      .db()
      .newQuery("UPDATE produtos SET conta_estoque = 0 WHERE tipo != 'Revenda' OR tipo IS NULL")
      .execute()

    console.log(
      '[0288_consumo_ficha_estoque_vendas] Campo conta_estoque adicionado e backfilled em produtos.',
    )

    // -------------------------------------------------------------------------
    // 2. Campo produto_id na coleção vendas_itens
    // -------------------------------------------------------------------------
    const vendasItensCol = app.findCollectionByNameOrId('vendas_itens')
    if (!vendasItensCol.fields.getByName('produto_id')) {
      vendasItensCol.fields.add(
        new RelationField({
          name: 'produto_id',
          collectionId: produtosCol.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(vendasItensCol)
      console.log(
        '[0288_consumo_ficha_estoque_vendas] Campo produto_id adicionado em vendas_itens.',
      )
    }

    // -------------------------------------------------------------------------
    // 3. Adicionar valor 'venda' ao select origem em movimentacoes_estoque
    // -------------------------------------------------------------------------
    const movCol = app.findCollectionByNameOrId('movimentacoes_estoque')
    const origemField = movCol.fields.getByName('origem')
    if (origemField) {
      const currentValues =
        Array.isArray(origemField.values) && origemField.values.length > 0
          ? origemField.values.slice()
          : ['nfe', 'manual', 'inventario']
      if (currentValues.indexOf('venda') === -1) {
        currentValues.push('venda')
        origemField.values = currentValues
        app.save(movCol)
        console.log(
          '[0288_consumo_ficha_estoque_vendas] Valor "venda" adicionado a origem em movimentacoes_estoque.',
        )
      }
    }

    // -------------------------------------------------------------------------
    // 4. Regra CERBERO na coleção regras_negocio
    // -------------------------------------------------------------------------
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Consumo de ficha por venda'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1252'
    const textoRegra =
      'DADO uma venda validada, QUANDO o consumo de ficha roda, ENTÃO cada item vendido gera baixa própria se Revenda ou baixa dos insumos primários expandidos da ficha com conversão de fator de correção, com dedup por origem venda e documento da venda.'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'modulo = {:m} && titulo = {:t}', {
        m: moduloRegra,
        t: tituloRegra,
      })
    } catch (_) {
      try {
        regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
          t: tituloRegra,
        })
      } catch (__) {
        regraExistente = null
      }
    }

    if (!regraExistente) {
      regraExistente = new Record(colRegras)
      regraExistente.set('modulo', moduloRegra)
      regraExistente.set('titulo', tituloRegra)
      regraExistente.set('filial', '')
    }

    regraExistente.set('status', statusRegra)
    regraExistente.set('origem', origemRegra)
    regraExistente.set('regra', textoRegra)

    app.save(regraExistente)
    console.log(
      '[0288_consumo_ficha_estoque_vendas] Regra CERBERO sincronizada: "' +
        tituloRegra +
        '" (id: ' +
        regraExistente.id +
        ', origem: ' +
        origemRegra +
        ').',
    )
  },
  (app) => {
    try {
      const produtosCol = app.findCollectionByNameOrId('produtos')
      if (produtosCol.fields.getByName('conta_estoque')) {
        produtosCol.fields.removeByName('conta_estoque')
        app.save(produtosCol)
      }
    } catch (_) {}

    try {
      const vendasItensCol = app.findCollectionByNameOrId('vendas_itens')
      if (vendasItensCol.fields.getByName('produto_id')) {
        vendasItensCol.fields.removeByName('produto_id')
        app.save(vendasItensCol)
      }
    } catch (_) {}

    try {
      const movCol = app.findCollectionByNameOrId('movimentacoes_estoque')
      const origemField = movCol.fields.getByName('origem')
      if (origemField && Array.isArray(origemField.values)) {
        origemField.values = origemField.values.filter((v) => v !== 'venda')
        app.save(movCol)
      }
    } catch (_) {}

    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Consumo de ficha por venda',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
