/**
 * 0031_populate_classification_tables.js
 *
 * Populates the `grupos`, `subgrupos` and `marcas` classification collections
 * from the distinct TEXT values already present on `skus`.
 *
 * IMPORTANT: migration 0030 attempted this via raw SQL INSERTs and silently
 * left the tables empty (the INSERT ... SELECT ran but produced 0 rows, likely
 * because the RANDOMBLOB-based id expression or the WHERE NOT IN clause did
 * not behave as expected on this goja/SQLite runtime). This migration uses the
 * PocketBase Record API exclusively, which reliably validates and persists
 * records. It is fully idempotent — existing rows are skipped via
 * `findFirstRecordByData`.
 *
 * The `skus.grupo` / `skus.subgrupo` / `skus.marca` fields are NOT changed —
 * they remain TEXT fields. We only populate the lookup collections so the
 * editor Select dropdowns have matching options.
 */
migrate(
  (app) => {
    const gruposCol = app.findCollectionByNameOrId('grupos')
    const subgruposCol = app.findCollectionByNameOrId('subgrupos')
    const marcasCol = app.findCollectionByNameOrId('marcas')

    // Pull all SKUs once. We only need grupo/subgrupo/marca text values.
    // findRecordsByFilter with an empty filter returns everything.
    const skus = app.findRecordsByFilter('skus', '', '', 0, 0)

    // ---- 1. grupos: distinct non-empty grupo values ---------------------
    const grupoNomes = {}
    for (let i = 0; i < skus.length; i++) {
      const g = (skus[i].getString('grupo') || '').trim()
      if (g !== '') grupoNomes[g] = true
    }

    const grupoNameToId = {}
    const grupoNames = Object.keys(grupoNomes)
    for (let i = 0; i < grupoNames.length; i++) {
      const nome = grupoNames[i]
      let existing = null
      try {
        existing = app.findFirstRecordByData('grupos', 'nome', nome)
      } catch (_) {}
      if (existing) {
        grupoNameToId[nome] = existing.id
        continue
      }
      const rec = new Record(gruposCol)
      rec.set('nome', nome)
      rec.set('ativo', true)
      app.save(rec)
      grupoNameToId[nome] = rec.id
    }

    // ---- 2. subgrupos: distinct (grupo, subgrupo) pairs -----------------
    const subPairs = {}
    for (let i = 0; i < skus.length; i++) {
      const g = (skus[i].getString('grupo') || '').trim()
      const s = (skus[i].getString('subgrupo') || '').trim()
      if (g === '' || s === '') continue
      const key = g + '||' + s
      if (!subPairs[key]) subPairs[key] = { grupo: g, subgrupo: s }
    }

    const pairKeys = Object.keys(subPairs)
    for (let i = 0; i < pairKeys.length; i++) {
      const pair = subPairs[pairKeys[i]]
      const grupoId = grupoNameToId[pair.grupo]
      if (!grupoId) continue // no matching grupo record — skip

      // skip if a subgrupos record with this nome+grupo_id already exists
      let existing = null
      try {
        existing = app.findFirstRecordByData('subgrupos', 'nome', pair.subgrupo)
      } catch (_) {}
      if (existing && existing.getString('grupo_id') === grupoId) continue
      if (existing) continue // same nome already present (legacy field, ignore categoria)

      const rec = new Record(subgruposCol)
      rec.set('nome', pair.subgrupo)
      rec.set('grupo_id', grupoId)
      rec.set('ativo', true)
      // categoria is a legacy relation field — leave null
      app.save(rec)
    }

    // ---- 3. marcas: distinct non-empty marca values ---------------------
    const marcaNomes = {}
    for (let i = 0; i < skus.length; i++) {
      // skus.marca is a RELATION to marcas now (migration 0029), but the data
      // shows all SKUs have marca = "" / null, so there is nothing to seed.
      // Still, defensively handle the rare case where it holds a text value
      // (older rows) by reading the raw string.
      const raw = skus[i].getString('marca')
      let m = (raw || '').trim()
      // if it's a relation id array/string we cannot derive a nome — skip
      if (m !== '' && !/^[a-z0-9]{10,}$/.test(m)) {
        marcaNomes[m] = true
      }
    }

    const marcaNames = Object.keys(marcaNomes)
    for (let i = 0; i < marcaNames.length; i++) {
      const nome = marcaNames[i]
      let existing = null
      try {
        existing = app.findFirstRecordByData('marcas', 'nome', nome)
      } catch (_) {}
      if (existing) continue
      const rec = new Record(marcasCol)
      rec.set('nome', nome)
      rec.set('ativo', true)
      app.save(rec)
    }
  },
  (app) => {
    // non-destructive down: leave seeded rows in place
  },
)
