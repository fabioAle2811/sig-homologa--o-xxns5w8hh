/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0289: Sincronização CERBERO — Competência de XML importado = emissão da NF.
 *
 * Módulo: Lancamentos
 * Título: Competência de XML importado = emissão da NF
 * Status: Ativa
 * Origem: 0.0.1255
 *
 * Texto no padrão DADO/QUANDO/ENTÃO:
 * "DADO um XML de NF-e importado ou editado, QUANDO as parcelas são carregadas, recalculadas ou salvas, ENTÃO a competência de cada parcela nasce da data de emissão do cabeçalho, a edição manual da competência no grid é autoritativa e é consolidada pelo Recalcular, e o vencimento nunca é usado como fonte de competência."
 *
 * Idempotente: rodar duas vezes não duplica a regra.
 */

migrate(
  (app) => {
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Lancamentos'
    const tituloRegra = 'Competência de XML importado = emissão da NF'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1255'
    const textoRegra =
      'DADO um XML de NF-e importado ou editado, QUANDO as parcelas são carregadas, recalculadas ou salvas, ENTÃO a competência de cada parcela nasce da data de emissão do cabeçalho, a edição manual da competência no grid é autoritativa e é consolidada pelo Recalcular, e o vencimento nunca é usado como fonte de competência.'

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
      '[0289_regra_cerbero_competencia_xml_emissao] Regra CERBERO sincronizada: "' +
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
        t: 'Competência de XML importado = emissão da NF',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
