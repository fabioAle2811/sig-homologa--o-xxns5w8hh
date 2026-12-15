/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0292: Adiciona campo opcional venda_canais na coleção produtos
 * e insere regra CERBERO na coleção regras_negocio.
 *
 * venda_canais: JSON array onde cada entrada possui exatamente:
 * canal_id (string), habilitado (boolean), preco (number).
 *
 * Regra CERBERO:
 * Módulo: Produtos
 * Título: Venda por canal do produto
 * Status: Ativa
 * Origem: 0.0.1281
 * Semântica em PT-BR:
 * "DADO um produto em produtos, QUANDO o quadro Venda por Canal é editado e salvo,
 * ENTÃO habilitação e preço por canal ficam gravados em produtos.venda_canais como
 * lista de canal_id, habilitado e preco, os canais exibidos vêm dos registros
 * ativos tipo canal da coleção cadastros, e preco_venda permanece o preço mestre intocado."
 */

migrate(
  (app) => {
    // 1. Campo venda_canais em produtos
    const produtosCol = app.findCollectionByNameOrId('produtos')
    if (!produtosCol.fields.getByName('venda_canais')) {
      produtosCol.fields.add(
        new JSONField({
          name: 'venda_canais',
          required: false,
        }),
      )
      app.save(produtosCol)
    }

    // 2. Regra CERBERO em regras_negocio
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Produtos'
    const tituloRegra = 'Venda por canal do produto'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1281'
    const textoRegra =
      'DADO um produto em produtos, QUANDO o quadro Venda por Canal é editado e salvo, ENTÃO habilitação e preço por canal ficam gravados em produtos.venda_canais como lista de canal_id, habilitado e preco, os canais exibidos vêm dos registros ativos tipo canal da coleção cadastros, e preco_venda permanece o preço mestre intocado.'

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
      '[0292_venda_por_canal_produto] Regra CERBERO sincronizada: "' +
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
      if (produtosCol.fields.getByName('venda_canais')) {
        produtosCol.fields.removeByName('venda_canais')
        app.save(produtosCol)
      }
    } catch (_) {}

    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Venda por canal do produto',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
