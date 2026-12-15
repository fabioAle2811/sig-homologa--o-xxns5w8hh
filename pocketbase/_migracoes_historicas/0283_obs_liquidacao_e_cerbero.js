/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0283: Adiciona o campo obs_liquidacao na collection lancamentos
 * e insere a regra de negócio CERBERO correspondente à liquidação de lançamentos.
 *
 * Módulo: Lancamentos
 * Título: Liquidação: contas autorizadas e observação
 * Status: Ativa
 * Origem: v0.0.1242
 *
 * Idempotente: rodar duas vezes não duplica campos nem regras.
 */

migrate(
  (app) => {
    // 1. Campo obs_liquidacao na coleção lancamentos
    const colLancamentos = app.findCollectionByNameOrId('lancamentos')
    if (!colLancamentos.fields.getByName('obs_liquidacao')) {
      colLancamentos.fields.add(
        new TextField({
          name: 'obs_liquidacao',
          required: false,
          max: 200,
        }),
      )
      app.save(colLancamentos)
    }

    // 2. Registro CERBERO em regras_negocio
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const tituloRegra = 'Liquidação: contas autorizadas e observação'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: tituloRegra,
      })
    } catch (_) {}

    if (!regraExistente) {
      regraExistente = new Record(colRegras)
      regraExistente.set('modulo', 'Lancamentos')
      regraExistente.set('titulo', tituloRegra)
      regraExistente.set('status', 'Ativa')
      regraExistente.set('filial', '')
    }
    regraExistente.set('origem', 'v0.0.1242')
    regraExistente.set(
      'regra',
      'DADO uma liquidação de lançamento, QUANDO a conta de liquidação é escolhida, ENTÃO contas de cartao de credito e debito não são ofertadas no modal e são rejeitadas no hook, e QUANDO o usuário informa texto livre, ENTÃO ele é gravado em obs_liquidacao com no máximo 200 caracteres e limpo na reabertura.',
    )
    app.save(regraExistente)
    console.log(
      '[0283_obs_liquidacao_e_cerbero] Campo obs_liquidacao e Regra CERBERO sincronizados com sucesso.',
    )
  },
  (app) => {
    try {
      const colLancamentos = app.findCollectionByNameOrId('lancamentos')
      if (colLancamentos.fields.getByName('obs_liquidacao')) {
        colLancamentos.fields.removeByName('obs_liquidacao')
        app.save(colLancamentos)
      }
    } catch (_) {}

    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Liquidação: contas autorizadas e observação',
      })
      if (regra) {
        app.delete(regra)
      }
    } catch (_) {}
  },
)
