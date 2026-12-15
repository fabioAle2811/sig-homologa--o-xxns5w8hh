/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0291: Adiciona campo opcional venda_canais na coleção skus
 * e insere regra CERBERO na coleção regras_negocio.
 *
 * venda_canais: JSON array onde cada entrada possui exatamente:
 * canal_id (string), habilitado (boolean), preco (number).
 *
 * Regra CERBERO:
 * Módulo: Estoque
 * Título: Venda por canal do insumo
 * Status: Ativa
 * Origem: 0.0.1269
 * Semântica em PT-BR:
 * "DADO um insumo em skus, QUANDO o quadro Venda por Canal é editado e salvo,
 * ENTÃO habilitação e preço por canal ficam gravados em skus.venda_canais como
 * lista de canal_id, habilitado e preco, e os canais exibidos vêm dos registros
 * ativos tipo canal da coleção cadastros."
 */

migrate(
  (app) => {
    // 1. Campo venda_canais em skus
    const skusCol = app.findCollectionByNameOrId('skus')
    if (!skusCol.fields.getByName('venda_canais')) {
      skusCol.fields.add(
        new JSONField({
          name: 'venda_canais',
          required: false,
        }),
      )
      app.save(skusCol)
    }

    // 2. Regra CERBERO em regras_negocio
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Venda por canal do insumo'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1269'
    const textoRegra =
      'DADO um insumo em skus, QUANDO o quadro Venda por Canal é editado e salvo, ENTÃO habilitação e preço por canal ficam gravados em skus.venda_canais como lista de canal_id, habilitado e preco, e os canais exibidos vêm dos registros ativos tipo canal da coleção cadastros.'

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
      '[0291_venda_por_canal_insumo] Regra CERBERO sincronizada: "' +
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
      const skusCol = app.findCollectionByNameOrId('skus')
      if (skusCol.fields.getByName('venda_canais')) {
        skusCol.fields.removeByName('venda_canais')
        app.save(skusCol)
      }
    } catch (_) {}

    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Venda por canal do insumo',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
