/// <reference path="../pb_data/types.d.ts" />
// Permite que o campo 'filial' da coleção users aceite múltiplos valores (maxSelect: 3).
// Migra valores single existentes para array de string preservando todos os dados.

migrate(
  (app) => {
    const usersCol = app.findCollectionByNameOrId('users')

    // 1. Atualiza a definição do campo filial para maxSelect: 3
    const filialField = usersCol.fields.getByName('filial')
    if (filialField) {
      usersCol.fields.removeByName('filial')
    }

    usersCol.fields.add(
      new SelectField({
        name: 'filial',
        required: false,
        values: ['Santo Disco', 'Spazio Santo Disco', 'BSide'],
        maxSelect: 3,
      }),
    )

    app.save(usersCol)

    // 2. Backfill idempotente dos dados existentes:
    // PocketBase armazena select multiple como JSON array string no SQLite (ex.: '["Santo Disco"]').
    // Usuários com filial single em string (ou já array) são convertidos para array de strings.
    const allUsers = app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0)
    for (const record of allUsers) {
      const raw = record.get('filial')
      let filiaisList = []

      if (Array.isArray(raw)) {
        filiaisList = raw.filter((item) => typeof item === 'string' && item.trim() !== '')
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              filiaisList = parsed.filter((item) => typeof item === 'string' && item.trim() !== '')
            } else {
              filiaisList = [trimmed]
            }
          } catch (_) {
            filiaisList = [trimmed]
          }
        } else {
          filiaisList = [trimmed]
        }
      }

      // Salva no registro como array
      record.set('filial', filiaisList)
      app.save(record)
    }
  },
  (app) => {
    const usersCol = app.findCollectionByNameOrId('users')

    const filialField = usersCol.fields.getByName('filial')
    if (filialField) {
      usersCol.fields.removeByName('filial')
    }

    usersCol.fields.add(
      new SelectField({
        name: 'filial',
        required: false,
        values: ['Santo Disco', 'Spazio Santo Disco', 'BSide'],
        maxSelect: 1,
      }),
    )

    app.save(usersCol)

    const allUsers = app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0)
    for (const record of allUsers) {
      const raw = record.get('filial')
      let singleValue = null
      if (Array.isArray(raw) && raw.length > 0) {
        singleValue = raw[0]
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        singleValue = raw.trim()
      }
      record.set('filial', singleValue)
      app.save(record)
    }
  },
)
