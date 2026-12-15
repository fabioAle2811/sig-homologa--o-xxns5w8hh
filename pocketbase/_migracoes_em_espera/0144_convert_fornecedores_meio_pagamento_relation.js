/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    const formasPgtoCol = app.findCollectionByNameOrId('formas_pgto')

    // 1. Ler valores antigos de texto/select de meio_pagamento_padrao
    let oldValues = []
    try {
      oldValues = app
        .db()
        .newQuery(
          "SELECT id, meio_pagamento_padrao FROM fornecedores WHERE meio_pagamento_padrao IS NOT NULL AND meio_pagamento_padrao != ''",
        )
        .all()
    } catch (_) {
      oldValues = []
    }

    // 2. Mapeamento de nomes de formas de pagamento para IDs da collection formas_pgto
    // IDs reais validados:
    // PIX -> x7dzr0gkru8dzzh (ou m0pkn0e46w0g6f0)
    // Boleto -> 797ewvjuesp3hcc (ou s252w73489yikq9)
    // Dinheiro -> l0zv0no9gwyr3qh (ou m625t269t57m1u4)
    // Transferência -> gj2y5fdp1bxwyzi (ou m173957m2g3y5r4)
    const formaMap = {}
    try {
      const allFormas = app.findRecordsByFilter('formas_pgto', '', '', 0, 0)
      for (let i = 0; i < allFormas.length; i++) {
        const rec = allFormas[i]
        const rawNome = (rec.getString('nome') || '').trim()
        const norm = rawNome
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        formaMap[norm] = rec.id
      }
    } catch (_) {}

    const hardcodedPromptMap = {
      pix: 'm0pkn0e46w0g6f0',
      boleto: 's252w73489yikq9',
      transferencia: 'm173957m2g3y5r4',
      dinheiro: 'm625t269t57m1u4',
    }

    // 3. Converter campo meio_pagamento_padrao para RelationField (maxSelect 1, cascadeDelete false)
    const existingField = fornecedoresCol.fields.getByName('meio_pagamento_padrao')
    const isAlreadyRelation =
      existingField &&
      existingField.type === 'relation' &&
      existingField.collectionId === formasPgtoCol.id

    if (!isAlreadyRelation) {
      if (existingField) {
        fornecedoresCol.fields.removeByName('meio_pagamento_padrao')
      }
      fornecedoresCol.fields.add(
        new RelationField({
          name: 'meio_pagamento_padrao',
          collectionId: formasPgtoCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
      app.save(fornecedoresCol)
    }

    // 4. Migração dos dados
    // "Cartão de Crédito/Débito" -> VAZIO (DECISÃO VINCULANTE DO USUÁRIO)
    // Qualquer nome sem match -> VAZIO
    for (let j = 0; j < oldValues.length; j++) {
      const row = oldValues[j]
      const oldVal = (row.meio_pagamento_padrao || '').toString().trim()
      const normVal = oldVal
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

      if (normVal.includes('cartao') || normVal.includes('debito/credito')) {
        continue
      }

      let targetId = formaMap[normVal]
      if (!targetId && hardcodedPromptMap[normVal]) {
        try {
          const testRec = app.findRecordById('formas_pgto', hardcodedPromptMap[normVal])
          if (testRec) {
            targetId = testRec.id
          }
        } catch (_) {}
      }

      if (targetId) {
        try {
          app
            .db()
            .newQuery('UPDATE fornecedores SET meio_pagamento_padrao = {:fid} WHERE id = {:id}')
            .bind({ fid: targetId, id: row.id })
            .execute()
        } catch (_) {}
      } else {
        try {
          app
            .db()
            .newQuery("UPDATE fornecedores SET meio_pagamento_padrao = '' WHERE id = {:id}")
            .bind({ id: row.id })
            .execute()
        } catch (_) {}
      }
    }
  },
  (app) => {
    try {
      const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
      if (fornecedoresCol.fields.getByName('meio_pagamento_padrao')) {
        fornecedoresCol.fields.removeByName('meio_pagamento_padrao')
      }
      fornecedoresCol.fields.add(
        new SelectField({
          name: 'meio_pagamento_padrao',
          values: ['PIX', 'Boleto', 'Cartão de Crédito/Débito', 'Transferência', 'Dinheiro'],
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(fornecedoresCol)
    } catch (_) {}
  },
)
