/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0286: Sincronização CERBERO — Reuso fuzzy de cliente na consolidadora.
 *
 * Módulo: Lancamentos (mesmo módulo usado nas regras anteriores da consolidadora/ponte)
 * Título: Reuso fuzzy de cliente na consolidadora
 * Status: Ativa
 * Origem: 0.0.1246
 *
 * Texto no padrão DADO/QUANDO/ENTÃO:
 * "DADO uma consolidação de vendas que precisa resolver o favorecido cliente, QUANDO a busca exata por nome_norm e o fallback de re-normalização não encontram nenhum candidato, ENTÃO é aplicado um único passo de reuso fuzzy (Jaro-Winkler >= 0.97, diferença de tamanho <= 3, mesma filial, exclusividade com margem de 0.01 sobre o segundo colocado) que reusa o cadastro existente e o promove a cliente quando necessário; sem match ou em caso de ambiguidade, o fluxo segue como antes para a re-checagem de aliases e a criação de novo cadastro permanece o default seguro."
 *
 * Idempotente: rodar duas vezes não duplica a regra.
 */

migrate(
  (app) => {
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Lancamentos'
    const tituloRegra = 'Reuso fuzzy de cliente na consolidadora'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1246'
    const textoRegra =
      'DADO uma consolidação de vendas que precisa resolver o favorecido cliente, QUANDO a busca exata por nome_norm e o fallback de re-normalização não encontram nenhum candidato, ENTÃO é aplicado um único passo de reuso fuzzy (Jaro-Winkler >= 0.97, diferença de tamanho <= 3, mesma filial, exclusividade com margem de 0.01 sobre o segundo colocado) que reusa o cadastro existente e o promove a cliente quando necessário; sem match ou em caso de ambiguidade, o fluxo segue como antes para a re-checagem de aliases e a criação de novo cadastro permanece o default seguro.'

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
      '[0286_regra_cerbero_reuso_fuzzy_cliente] Regra CERBERO sincronizada: "' +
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
        t: 'Reuso fuzzy de cliente na consolidadora',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
