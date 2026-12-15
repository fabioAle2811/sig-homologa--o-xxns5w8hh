/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0290: Sincronização CERBERO — Relatório de itens com sabores combinados.
 *
 * Módulo: Vendas
 * Título: Relatório de itens — sabores combinados
 * Status: Ativa
 * Origem: 0.0.1259
 *
 * Texto no padrão DADO/QUANDO/ENTÃO:
 * "DADO um item vendido de pizza com 2 ou 3 sabores (campo sabores 'n/m - Sabor'),
 * QUANDO o relatório de itens vendidos agrega a base, ENTÃO a combinação canônica
 * ordena os sabores alfabeticamente (ordem de digitação não importa), a linha do item
 * é única por filial+grupo+produto+combinação, o ranking de sabores individuais
 * atribui valor proporcional à fração e o ranking de combinações conta 1 por pizza."
 *
 * Idempotente: rodar duas vezes não duplica a regra.
 */

migrate(
  (app) => {
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Vendas'
    const tituloRegra = 'Relatório de itens — sabores combinados'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1259'
    const textoRegra =
      'DADO um item vendido de pizza com 2 ou 3 sabores (campo sabores no formato n/m - Sabor), QUANDO o relatório de itens vendidos agrega a base, ENTÃO a combinação canônica ordena os sabores alfabeticamente (ordem de digitação não importa), a linha do item é única por filial+grupo+produto+combinação, o ranking de sabores individuais atribui quantidade e valor proporcionais à fração de cada sabor e o ranking de combinações conta 1 por pizza vendida.'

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
      '[0290_regra_cerbero_relatorio_itens] Regra CERBERO sincronizada: "' +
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
        t: 'Relatório de itens — sabores combinados',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
