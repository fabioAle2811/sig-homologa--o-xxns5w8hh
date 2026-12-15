migrate(
  (app) => {
    // 1. Redefine skus.destino field from select to json
    const skusCol = app.findCollectionByNameOrId('skus')
    if (skusCol.fields.getByName('destino')) {
      skusCol.fields.removeByName('destino')
    }
    skusCol.fields.add(
      new JSONField({
        name: 'destino',
        required: false,
      }),
    )
    app.save(skusCol)

    // 2. Convert any string values in skus.destino to JSON string arrays
    // e.g., "Santo Disco, Spazio Santo Disco" -> '["Santo Disco", "Spazio Santo Disco"]'
    // "Ambas" -> '["Santo Disco", "Spazio Santo Disco"]'
    // "Santo Disco" -> '["Santo Disco"]'
    const skus = app.findRecordsByFilter('skus', '', '', 0, 0)
    for (let i = 0; i < skus.length; i++) {
      const sku = skus[i]
      const raw = sku.get('destino')
      let arr = []
      if (Array.isArray(raw)) {
        arr = raw
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const val = raw.trim()
        if (val === 'Ambas') {
          arr = ['Santo Disco', 'Spazio Santo Disco']
        } else if (val.startsWith('[') && val.endsWith(']')) {
          try {
            arr = JSON.parse(val)
          } catch (_) {
            arr = [val]
          }
        } else {
          arr = val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        }
      } else {
        arr = ['Santo Disco', 'Spazio Santo Disco']
      }
      sku.set('destino', arr)
      app.save(sku)
    }

    // 3. Update all SKUs with grupo = 'PIZZAS' to have:
    // natureza = 'pmfy9huofe9d2ex' (Venda)
    // sub_natureza = 'co7x6lklthgskeq' (Produzido)
    app
      .db()
      .newQuery(
        "UPDATE skus SET natureza = 'pmfy9huofe9d2ex', sub_natureza = 'co7x6lklthgskeq' WHERE grupo = 'PIZZAS';",
      )
      .execute()
  },
  (app) => {
    // down migration: leave as is
  },
)
