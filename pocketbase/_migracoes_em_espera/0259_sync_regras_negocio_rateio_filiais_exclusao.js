/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('regras_negocio')

    const tituloExclusao = 'Rateio entre filiais — exclusão atômica'
    let existing = null
    try {
      existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: tituloExclusao,
      })
    } catch (_) {
      existing = null
    }

    const regraExclusaoTexto =
      'DADO um rateio criado entre filiais com registro mestre e parcelas vinculadas por origem_rateio, QUANDO o usuário aciona a ação Excluir rateio completo em uma parcela, ENTÃO o sistema chama o DELETE /backend/v1/lancamentos/rateio com o id do mestre, apagando o mestre e todas as parcelas numa única transação, sem deixar parcela órfã, e a exclusão individual de uma parcela permanece permitida pelo fluxo normal.'

    if (!existing) {
      const record = new Record(collection)
      record.set('modulo', 'Lancamentos')
      record.set('titulo', tituloExclusao)
      record.set('status', 'Ativa')
      record.set('origem', 'v0.0.1143')
      record.set('regra', regraExclusaoTexto)
      app.save(record)
    }

    // Update rule id z3y361b2cd1ce1j ("Rateio entre filiais — criação")
    try {
      const creationRule = app.findRecordById('regras_negocio', 'z3y361b2cd1ce1j')
      if (creationRule) {
        const currentRegra = creationRule.get('regra') || ''
        const textToAppend =
          'A natureza é obrigatória com valores Débito ou Crédito, e a filial do registro mestre é um valor de conveniência herdado da primeira parcela e não consumido por nada, pois o DRE e a listagem excluem mestres.'
        if (
          !currentRegra.includes('Débito ou Crédito') &&
          !currentRegra.includes('natureza é obrigatória')
        ) {
          const updatedRegra = currentRegra ? `${currentRegra}\n\n${textToAppend}` : textToAppend
          creationRule.set('regra', updatedRegra)
          app.save(creationRule)
        }
      }
    } catch (_) {
      // Record not found or error
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'titulo = "Rateio entre filiais — exclusão atômica"',
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
