/// <reference path="../pb_data/types.d.ts" />
// Updates "perfis" relation field on "fornecedores" collection to be a multiple relation (maxSelect: 999).
// Migrates existing data cleanly and recreates the relation field with maxSelect: 999 and cascadeDelete: false.

migrate(
  (app) => {
    const tiposCol = app.findCollectionByNameOrId('tipos_favorecido')
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')

    // 1. Remove existing 'perfis' field if present
    if (fornecedoresCol.fields.getByName('perfis')) {
      fornecedoresCol.fields.removeByName('perfis')
      app.save(fornecedoresCol)
    }

    // 2. Recreate 'perfis' field as RelationField with maxSelect: 999
    fornecedoresCol.fields.add(
      new RelationField({
        name: 'perfis',
        collectionId: tiposCol.id,
        cascadeDelete: false,
        required: false,
        maxSelect: 999,
      }),
    )
    app.save(fornecedoresCol)

    // 3. Backfill/sync perfis IDs for existing records based on boolean flags and tipos_favorecido
    const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', 'ordem,nome', 0, 0)
    let fornecedorTypeId = ''
    let clienteTypeId = ''
    let funcionarioTypeId = ''

    for (const t of tipos) {
      const nomeLower = (t.getString('nome') || '').trim().toLowerCase()
      if (nomeLower === 'fornecedor') fornecedorTypeId = t.id
      if (nomeLower === 'cliente') clienteTypeId = t.id
      if (nomeLower === 'funcionario' || nomeLower === 'funcionário') funcionarioTypeId = t.id
    }

    const records = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    for (const rec of records) {
      let perfisList = []
      try {
        const raw = rec.get('perfis')
        if (Array.isArray(raw)) {
          perfisList = raw.slice()
        } else if (typeof raw === 'string' && raw) {
          perfisList = [raw]
        }
      } catch (_) {
        perfisList = []
      }

      const isForn = Boolean(rec.getBool('isFornecedor'))
      const isCli = Boolean(rec.getBool('isCliente'))
      const isFunc = Boolean(rec.getBool('isFuncionario'))

      if (isForn && fornecedorTypeId && !perfisList.includes(fornecedorTypeId)) {
        perfisList.push(fornecedorTypeId)
      }
      if (isCli && clienteTypeId && !perfisList.includes(clienteTypeId)) {
        perfisList.push(clienteTypeId)
      }
      if (isFunc && funcionarioTypeId && !perfisList.includes(funcionarioTypeId)) {
        perfisList.push(funcionarioTypeId)
      }

      rec.set('perfis', perfisList)
      app.save(rec)
    }
  },
  (app) => {
    const tiposCol = app.findCollectionByNameOrId('tipos_favorecido')
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')

    if (fornecedoresCol.fields.getByName('perfis')) {
      fornecedoresCol.fields.removeByName('perfis')
      app.save(fornecedoresCol)
    }

    fornecedoresCol.fields.add(
      new RelationField({
        name: 'perfis',
        collectionId: tiposCol.id,
        cascadeDelete: false,
        required: false,
        maxSelect: 1,
      }),
    )
    app.save(fornecedoresCol)
  },
)
