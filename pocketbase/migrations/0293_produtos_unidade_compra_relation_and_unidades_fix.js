/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0293:
 * 1. Converte o campo produtos.unidade_compra de texto para Relation (maxSelect 1)
 *    apontando para unidades_medida.
 * 2. Correção de dados idempotente: altera o campo tipo para 'Unidade' nos 3 registros
 *    de unidades_medida com sigla 'PCT', 'CX' e 'FDO' (anteriormente Volume).
 */
migrate(
  (app) => {
    // 1. Converter campo unidade_compra em produtos para relation para unidades_medida
    const produtosCol = app.findCollectionByNameOrId('produtos')
    const unidadesCol = app.findCollectionByNameOrId('unidades_medida')

    const existingField = produtosCol.fields.getByName('unidade_compra')
    const isAlreadyRelation =
      existingField &&
      existingField.type === 'relation' &&
      existingField.collectionId === unidadesCol.id

    if (!isAlreadyRelation) {
      if (existingField) {
        produtosCol.fields.removeByName('unidade_compra')
      }
      produtosCol.fields.add(
        new RelationField({
          name: 'unidade_compra',
          collectionId: unidadesCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
      app.save(produtosCol)
    }

    // 2. Correção idempotente dos registros PCT, CX, FDO para tipo 'Unidade'
    // Não cria nem deleta registros. Apenas atualiza tipo para 'Unidade' onde sigla IN ('PCT', 'CX', 'FDO').
    const siglas = ['PCT', 'CX', 'FDO']
    for (let i = 0; i < siglas.length; i++) {
      const s = siglas[i]
      try {
        const rec = app.findFirstRecordByFilter(unidadesCol, 'sigla = {:sigla}', { sigla: s })
        if (rec && rec.getString('tipo') !== 'Unidade') {
          rec.set('tipo', 'Unidade')
          app.save(rec)
          console.log('[0293] Atualizada unidade ' + s + ' para tipo Unidade.')
        }
      } catch (err) {
        console.warn('[0293] Aviso ao atualizar sigla ' + s + ':', err)
      }
    }
  },
  (app) => {
    try {
      const produtosCol = app.findCollectionByNameOrId('produtos')
      if (produtosCol.fields.getByName('unidade_compra')) {
        produtosCol.fields.removeByName('unidade_compra')
      }
      produtosCol.fields.add(
        new TextField({
          name: 'unidade_compra',
          required: false,
          max: 20,
        }),
      )
      app.save(produtosCol)
    } catch (_) {}

    try {
      const unidadesCol = app.findCollectionByNameOrId('unidades_medida')
      const siglas = ['PCT', 'CX', 'FDO']
      for (let i = 0; i < siglas.length; i++) {
        const s = siglas[i]
        try {
          const rec = app.findFirstRecordByFilter(unidadesCol, 'sigla = {:sigla}', { sigla: s })
          if (rec && rec.getString('tipo') !== 'Volume') {
            rec.set('tipo', 'Volume')
            app.save(rec)
          }
        } catch (_) {}
      }
    } catch (_) {}
  },
)
