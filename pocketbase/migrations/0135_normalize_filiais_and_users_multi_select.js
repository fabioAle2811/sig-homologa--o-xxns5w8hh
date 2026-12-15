/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0135: Normalização de filial e users.filial multi-select
 *
 * 1. Normaliza valores de filial em:
 *    a. lancamentos (filial) - atualiza select values para ['Santo Disco', 'Spazio', 'BSide'] e migra qualquer 'Spazio Santo Disco' -> 'Spazio'
 *    b. contagens (unidade) - atualiza select values para ['Santo Disco', 'Spazio', 'BSide'] e migra qualquer 'Spazio Santo Disco' -> 'Spazio'
 *    c. users (filial) - atualiza select values para ['Santo Disco', 'Spazio', 'BSide'], maxSelect: 3, e migra qualquer 'Spazio Santo Disco' -> 'Spazio'
 * 2. Transforma users.filial em SelectField multi-select (maxSelect: 3) com options ['Santo Disco', 'Spazio', 'BSide'].
 *    Preserva seleções existentes do usuário (convertendo string/array e substituindo 'Spazio Santo Disco' por 'Spazio').
 * 3. Atualiza API rules de lancamentos, contagens e skus:
 *    - lancamentos: list/view com @request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial)
 *    - contagens: list/view com @request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= unidade)
 *    - skus: list/view com @request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)
 */

migrate(
  (app) => {
    // -----------------------------------------------------------------
    // 1. DATA MIGRATION IN-PLACE (SQL UPDATE)
    // -----------------------------------------------------------------
    // lancamentos: migrar 'Spazio Santo Disco' para 'Spazio' no campo filial
    app
      .db()
      .newQuery("UPDATE lancamentos SET filial = 'Spazio' WHERE filial = 'Spazio Santo Disco'")
      .execute()

    // contagens: migrar 'Spazio Santo Disco' para 'Spazio' no campo unidade
    app
      .db()
      .newQuery("UPDATE contagens SET unidade = 'Spazio' WHERE unidade = 'Spazio Santo Disco'")
      .execute()

    // -----------------------------------------------------------------
    // 2. SCHEMA UPDATE: lancamentos.filial
    // -----------------------------------------------------------------
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
    const lancFilialField = lancamentosCol.fields.getByName('filial')
    if (lancFilialField) {
      lancamentosCol.fields.removeByName('filial')
    }
    lancamentosCol.fields.add(
      new SelectField({
        name: 'filial',
        required: true,
        values: ['Santo Disco', 'Spazio', 'BSide'],
        maxSelect: 1,
      }),
    )

    // Atualiza listRule e viewRule de lancamentos
    const lancamentosRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial)"
    lancamentosCol.listRule = lancamentosRule
    lancamentosCol.viewRule = lancamentosRule
    app.save(lancamentosCol)

    // -----------------------------------------------------------------
    // 3. SCHEMA UPDATE: contagens.unidade
    // -----------------------------------------------------------------
    const contagensCol = app.findCollectionByNameOrId('contagens')
    const contUnidadeField = contagensCol.fields.getByName('unidade')
    if (contUnidadeField) {
      contagensCol.fields.removeByName('unidade')
    }
    contagensCol.fields.add(
      new SelectField({
        name: 'unidade',
        required: true,
        values: ['Santo Disco', 'Spazio', 'BSide'],
        maxSelect: 1,
      }),
    )

    // Atualiza listRule e viewRule de contagens
    const contagensRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= unidade)"
    contagensCol.listRule = contagensRule
    contagensCol.viewRule = contagensRule
    app.save(contagensCol)

    // -----------------------------------------------------------------
    // 4. SCHEMA UPDATE: skus rules
    // -----------------------------------------------------------------
    const skusCol = app.findCollectionByNameOrId('skus')
    const skusRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"
    skusCol.listRule = skusRule
    skusCol.viewRule = skusRule
    app.save(skusCol)

    // -----------------------------------------------------------------
    // 5. SCHEMA UPDATE: users.filial (multi-select maxSelect: 3) & data migration
    // -----------------------------------------------------------------
    const usersCol = app.findCollectionByNameOrId('users')
    const userFilialField = usersCol.fields.getByName('filial')
    if (userFilialField) {
      usersCol.fields.removeByName('filial')
    }
    usersCol.fields.add(
      new SelectField({
        name: 'filial',
        required: false,
        values: ['Santo Disco', 'Spazio', 'BSide'],
        maxSelect: 3,
      }),
    )
    app.save(usersCol)

    // Migração de dados de users.filial:
    // Mapeia qualquer 'Spazio Santo Disco' para 'Spazio' e garante formato array de strings com canonical labels
    const canonicalSet = {
      'Santo Disco': 'Santo Disco',
      'Spazio Santo Disco': 'Spazio',
      Spazio: 'Spazio',
      BSide: 'BSide',
    }

    const allUsers = app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0)
    for (const record of allUsers) {
      const raw = record.get('filial')
      let rawList = []

      if (Array.isArray(raw)) {
        rawList = raw
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              rawList = parsed
            } else {
              rawList = [trimmed]
            }
          } catch (_) {
            rawList = [trimmed]
          }
        } else {
          rawList = [trimmed]
        }
      }

      const normalizedList = []
      for (const item of rawList) {
        if (typeof item === 'string') {
          const val = item.trim()
          const mapped = canonicalSet[val] || val
          if (mapped && (mapped === 'Santo Disco' || mapped === 'Spazio' || mapped === 'BSide')) {
            if (normalizedList.indexOf(mapped) === -1) {
              normalizedList.push(mapped)
            }
          }
        }
      }

      record.set('filial', normalizedList)
      app.save(record)
    }
  },
  (app) => {
    // Revert logic (se necessário rollback)
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const lancFilialField = lancamentosCol.fields.getByName('filial')
      if (lancFilialField) {
        lancamentosCol.fields.removeByName('filial')
      }
      lancamentosCol.fields.add(
        new SelectField({
          name: 'filial',
          required: true,
          values: ['Santo Disco', 'Spazio Santo Disco', 'BSide'],
          maxSelect: 1,
        }),
      )
      app.save(lancamentosCol)
    } catch (_) {}

    try {
      const contagensCol = app.findCollectionByNameOrId('contagens')
      const contUnidadeField = contagensCol.fields.getByName('unidade')
      if (contUnidadeField) {
        contagensCol.fields.removeByName('unidade')
      }
      contagensCol.fields.add(
        new SelectField({
          name: 'unidade',
          required: true,
          values: ['Santo Disco', 'Spazio Santo Disco', 'BSide'],
          maxSelect: 1,
        }),
      )
      app.save(contagensCol)
    } catch (_) {}

    try {
      const usersCol = app.findCollectionByNameOrId('users')
      const userFilialField = usersCol.fields.getByName('filial')
      if (userFilialField) {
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
    } catch (_) {}
  },
)
