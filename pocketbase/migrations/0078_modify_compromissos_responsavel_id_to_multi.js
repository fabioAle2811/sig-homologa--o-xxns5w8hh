/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const compromissosCol = app.findCollectionByNameOrId('compromissos')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    // 1. Modificar o campo responsavel_id na coleção compromissos para relation múltiplo (maxSelect: 999)
    compromissosCol.fields.removeByName('responsavel_id')
    compromissosCol.fields.add(
      new RelationField({
        name: 'responsavel_id',
        collectionId: usersCol.id,
        cascadeDelete: false,
        required: false,
        maxSelect: 999,
      }),
    )

    app.save(compromissosCol)

    // 2. Migrar dados existentes de forma idempotente:
    // Para cada registro cujo responsavel_id seja escalar (string não-vazia), regravar como array [id].
    // Registros que já contêm array permanecem intactos.
    const allCompromissos = app.findRecordsByFilter('compromissos', 'id != ""', 'created', 0, 0)
    for (const record of allCompromissos) {
      const raw = record.get('responsavel_id')
      let responsaveis = []

      if (Array.isArray(raw)) {
        responsaveis = raw.filter((id) => typeof id === 'string' && id.trim() !== '')
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              responsaveis = parsed.filter((id) => typeof id === 'string' && id.trim() !== '')
            } else {
              responsaveis = [trimmed]
            }
          } catch (_) {
            responsaveis = [trimmed]
          }
        } else {
          responsaveis = [trimmed]
        }
      }

      record.set('responsavel_id', responsaveis)
      app.save(record)
    }
  },
  (app) => {
    const compromissosCol = app.findCollectionByNameOrId('compromissos')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    // 1. Reverter definição para maxSelect: 1
    compromissosCol.fields.removeByName('responsavel_id')
    compromissosCol.fields.add(
      new RelationField({
        name: 'responsavel_id',
        collectionId: usersCol.id,
        cascadeDelete: false,
        required: false,
        maxSelect: 1,
      }),
    )

    app.save(compromissosCol)

    // 2. Reverter registros para valor escalar único (primeiro elemento do array)
    const allCompromissos = app.findRecordsByFilter('compromissos', 'id != ""', 'created', 0, 0)
    for (const record of allCompromissos) {
      const raw = record.get('responsavel_id')
      let singleValue = null

      if (Array.isArray(raw) && raw.length > 0) {
        singleValue = raw[0]
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed) && parsed.length > 0) {
              singleValue = parsed[0]
            }
          } catch (_) {
            singleValue = trimmed
          }
        } else {
          singleValue = trimmed
        }
      }

      record.set('responsavel_id', singleValue)
      app.save(record)
    }
  },
)
