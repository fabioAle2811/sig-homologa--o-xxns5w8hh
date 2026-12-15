/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0312: Converter filial de select para relation única apontando para filiais
 * nas quatro coleções restantes: vendas, recebiveis, ifood_fin_events, clientes_alias.
 */

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')

    // =========================================================================
    // Mapeamento de filiais válidas e aliases por nome
    // =========================================================================
    function normalizeStr(s) {
      if (!s) return ''
      return String(s)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
    }

    const filiaisRecords = app.findRecordsByFilter('filiais', '', '', 0, 0)
    const validFilialIds = {}
    const nameMap = {}

    let santoDiscoId = ''
    let spazioId = ''
    let bsideId = ''

    for (let i = 0; i < filiaisRecords.length; i++) {
      const rec = filiaisRecords[i]
      const fid = String(rec.id || '').trim()
      if (!fid) continue

      validFilialIds[fid] = true

      const nNome = normalizeStr(rec.getString('nome'))
      const nFantasia = normalizeStr(rec.getString('nome_fantasia'))
      const nRazao = normalizeStr(rec.getString('razao_social'))

      if (nNome) nameMap[nNome] = fid
      if (nFantasia) nameMap[nFantasia] = fid
      if (nRazao) nameMap[nRazao] = fid

      if (nNome.indexOf('spazio') !== -1 || nFantasia.indexOf('spazio') !== -1) {
        spazioId = fid
      } else if (nNome.indexOf('santo disco') !== -1 && nNome.indexOf('spazio') === -1) {
        santoDiscoId = fid
      } else if (nNome.indexOf('bside') !== -1) {
        bsideId = fid
      }
    }

    // Mapeamentos de grafias legadas explícitas
    nameMap['santo disco'] = santoDiscoId || nameMap['santo disco']
    nameMap['spazio'] = spazioId || nameMap['spazio'] || nameMap['spazio santo disco']
    nameMap['spazio santo disco'] = spazioId || nameMap['spazio santo disco']
    nameMap['bside'] = bsideId || nameMap['bside']

    function resolveFilial(val) {
      if (!val || typeof val !== 'string') return null
      const trimmed = val.trim()
      if (!trimmed) return null

      // Já é ID válido
      if (validFilialIds[trimmed]) {
        return trimmed
      }

      const norm = normalizeStr(trimmed)
      if (nameMap[norm]) {
        return nameMap[norm]
      }

      // Fallbacks contextuais case-insensitive por substring
      if (norm.indexOf('spazio') !== -1) {
        return spazioId || nameMap['spazio'] || null
      }
      if (norm.indexOf('santo disco') !== -1 || norm === 'santo') {
        return santoDiscoId || nameMap['santo disco'] || null
      }
      if (norm.indexOf('bside') !== -1) {
        return bsideId || nameMap['bside'] || null
      }

      return null
    }

    const targetCollections = ['vendas', 'recebiveis', 'ifood_fin_events', 'clientes_alias']

    const results = []
    const allUnmapped = []

    for (let c = 0; c < targetCollections.length; c++) {
      const colName = targetCollections[c]
      let col
      try {
        col = app.findCollectionByNameOrId(colName)
      } catch (err) {
        results.push({
          collection: colName,
          finalType: 'missing_collection',
          status: 'skipped_no_collection',
          converted: 0,
          alreadyCorrect: 0,
          unmapped: 0,
        })
        continue
      }

      const filialField = col.fields.getByName('filial')
      if (!filialField) {
        results.push({
          collection: colName,
          finalType: 'none',
          status: 'skipped_no_field',
          converted: 0,
          alreadyCorrect: 0,
          unmapped: 0,
        })
        continue
      }

      const fieldType =
        typeof filialField.type === 'function' ? filialField.type() : filialField.type
      let schemaConverted = false
      let finalType = fieldType

      // STEP 1A: Conversão de schema
      if (fieldType === 'select') {
        const wasRequired =
          typeof filialField.required === 'function'
            ? !!filialField.required()
            : !!filialField.required

        col.fields.removeByName('filial')
        col.fields.add(
          new RelationField({
            name: 'filial',
            collectionId: filiaisCol.id,
            cascadeDelete: false,
            required: wasRequired,
            maxSelect: 1,
          }),
        )

        try {
          app.save(col)
          schemaConverted = true
          finalType = 'relation'
        } catch (errSave) {
          throw new Error(
            "[0312] Falha visivel ao salvar alteracao de schema na colecao '" +
              colName +
              "', campo 'filial': " +
              (errSave && errSave.message ? errSave.message : String(errSave)),
          )
        }
      } else if (fieldType === 'relation') {
        finalType = 'relation'
      } else {
        throw new Error(
          "[0312] Colecao '" +
            colName +
            "' campo 'filial': tipo inesperado '" +
            fieldType +
            "', esperava 'select' ou 'relation'.",
        )
      }

      // STEP 1B: Reparo de dados
      const records = app.findRecordsByFilter(colName, '', '', 0, 0)

      let convertedCount = 0
      let alreadyCorrectCount = 0
      let unmappedCount = 0

      for (let r = 0; r < records.length; r++) {
        const rec = records[r]
        const rowId = String(rec.id || '')
        const currentVal = String(rec.getString('filial') || '').trim()

        if (validFilialIds[currentVal]) {
          alreadyCorrectCount++
          continue
        }

        const resolvedId = resolveFilial(currentVal)
        if (resolvedId && resolvedId !== currentVal) {
          app
            .db()
            .newQuery('UPDATE ' + colName + ' SET filial = {:fid} WHERE id = {:id}')
            .bind({ fid: resolvedId, id: rowId })
            .execute()
          convertedCount++
        } else {
          unmappedCount++
          allUnmapped.push({
            collection: colName,
            id: rowId,
            currentValue: currentVal,
          })
        }
      }

      results.push({
        collection: colName,
        finalType: finalType,
        status: schemaConverted ? 'converted' : 'already_relation',
        converted: convertedCount,
        alreadyCorrect: alreadyCorrectCount,
        unmapped: unmappedCount,
      })
    }

    // STEP 1C: Visibilidade e Logs
    for (let i = 0; i < results.length; i++) {
      const res = results[i]
      console.log(
        'COLLECTION ' +
          res.collection +
          ' | status=' +
          res.status +
          ' | finalType=' +
          res.finalType +
          ' | converted=' +
          res.converted +
          ' | already_correct=' +
          res.alreadyCorrect +
          ' | unmapped=' +
          res.unmapped,
      )
    }

    if (allUnmapped.length > 0) {
      console.log('TOTAL UNMAPPED RECORDS: ' + allUnmapped.length)
      for (let u = 0; u < allUnmapped.length; u++) {
        const item = allUnmapped[u]
        console.log(
          'UNMAPPED: collection=' +
            item.collection +
            ' | id=' +
            item.id +
            ' | value=' +
            JSON.stringify(item.currentValue),
        )
      }
    } else {
      console.log('TOTAL UNMAPPED RECORDS: 0')
    }
  },
  (app) => {
    // Reverter de relation para select se necessário
    const targetCollections = ['vendas', 'recebiveis', 'ifood_fin_events', 'clientes_alias']

    for (let c = 0; c < targetCollections.length; c++) {
      const colName = targetCollections[c]
      let col
      try {
        col = app.findCollectionByNameOrId(colName)
      } catch (e) {
        continue
      }

      const field = col.fields.getByName('filial')
      const fieldType = field
        ? typeof field.type === 'function'
          ? field.type()
          : field.type
        : null

      if (field && fieldType === 'relation') {
        const wasRequired =
          typeof field.required === 'function' ? !!field.required() : !!field.required

        col.fields.removeByName('filial')
        col.fields.add(
          new SelectField({
            name: 'filial',
            required: wasRequired,
            values: ['Santo Disco', 'Spazio', 'BSide'],
            maxSelect: 1,
          }),
        )
        app.save(col)
      }
    }
  },
)
