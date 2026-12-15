/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0294: Sincronização CERBERO — Unidade de compra do produto.
 *
 * Módulo: Produtos
 * Título: Unidade de compra do produto
 * Status: Ativa
 * Origem: 0.0.1286
 *
 * Texto no padrão DADO/QUANDO/ENTÃO:
 * "DADO um produto em produtos, QUANDO o campo unidade_compra é preenchido, ENTÃO ele é relation para a coleção unidades_medida, obrigatório quando tipo igual a Revenda na criação, e a migração de sku para produto resolve sigla ou nome contra unidades_medida ativas, rejeitando apenas a linha sem correspondência."
 *
 * Idempotente: rodar duas vezes não duplica a regra.
 */

migrate(
  (app) => {
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Produtos'
    const tituloRegra = 'Unidade de compra do produto'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1286'
    const textoRegra =
      'DADO um produto em produtos, QUANDO o campo unidade_compra é preenchido, ENTÃO ele é relation para a coleção unidades_medida, obrigatório quando tipo igual a Revenda na criação, e a migração de sku para produto resolve sigla ou nome contra unidades_medida ativas, rejeitando apenas a linha sem correspondência.'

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
      '[0294_regra_cerbero_unidade_compra_produto] Regra CERBERO sincronizada: "' +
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
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Unidade de compra do produto',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
