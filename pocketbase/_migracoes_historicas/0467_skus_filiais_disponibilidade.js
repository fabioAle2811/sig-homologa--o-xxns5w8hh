/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0467: `filiais` na coleção `skus`.
 *
 * DECISÃO DO FÁBIO (08/12/2026):
 *   "Catálogo único (Tronco com seus galhos). A filial é filtro, ou seja, os
 *    itens estão disponíveis conforme as filiais que constam no cadastro do item."
 *
 * O PROBLEMA QUE ESTA MIGRAÇÃO RESOLVE
 *
 * `produtos` já tem `filiais` (relação múltipla, até 999) — e é o campo que a
 * tela edita ("Filiais *"). `skus` não tem. Consequência medida em 08/12:
 * o seletor da ficha técnica lê `filial_id`, que é um campo só, obrigatório e
 * CONGELADO pelo hook `produtos.js` depois da criação. Resultado: a ficha do
 * Frango Artesanal (3013627) abria com 1 insumo e 1 produto no seletor, porque
 * o produto nasceu com filial_id = Santo Disco e o catálogo (358 SKUs / 275
 * produtos) mora numa filial só.
 *
 * POR QUE `filiais` E NÃO OUTRO CAMPO
 *
 * - É o nome que `produtos` já usa para o mesmo conceito, então a tela e os
 *   serviços falam a mesma língua nos dois galhos.
 * - `filial_id` fica INTACTO: continua sendo "a filial do cadastro" (legado).
 *   Não removemos nem alteramos — remover arrasta o hook `produtos.js`, o
 *   editor e três telas. Ele simplesmente deixa de ser filtro.
 * - Opcional (required: false): item sem disponibilidade declarada não quebra
 *   nenhuma gravação.
 *
 * O QUE ESTA MIGRAÇÃO NÃO FAZ
 *
 * - NÃO preenche nada. O backfill é a migração 0468, separada, para que o
 *   esquema possa ser conferido antes do dado.
 * - NÃO altera regra de acesso. Isso é a 0469 (a regra atual de `skus` filtra
 *   por `filial_id.nome`, e por isso Gestor e Estoque veem 1 de 366 insumos).
 * - NÃO toca em `filial_id`, em `plano_conta_pai` nem em qualquer outro campo.
 */

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const skusCol = app.findCollectionByNameOrId('skus')

    if (!skusCol.fields.getByName('filiais')) {
      skusCol.fields.add(
        new RelationField({
          name: 'filiais',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 999,
          required: false,
        }),
      )
    }

    const temIndice = (skusCol.indexes || []).some(
      (i) => String(i).indexOf('idx_skus_filiais') !== -1,
    )
    if (!temIndice) {
      skusCol.indexes = [
        ...(skusCol.indexes || []),
        'CREATE INDEX idx_skus_filiais ON skus (filiais)',
      ]
    }

    app.save(skusCol)
  },
  (app) => {
    try {
      const skusCol = app.findCollectionByNameOrId('skus')
      const f = skusCol.fields.getByName('filiais')
      if (f) skusCol.fields.removeById(f.id)
      skusCol.indexes = (skusCol.indexes || []).filter(
        (i) => String(i).indexOf('idx_skus_filiais') === -1,
      )
      app.save(skusCol)
    } catch (_) {}
  },
)
