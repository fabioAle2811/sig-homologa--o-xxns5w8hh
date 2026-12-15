migrate(
  (app) => {
    // Invalidate stale examples in modelos_importacao whose envelope_json has no itens or an empty itens array
    // Idempotent: safe to run multiple times. Records with non-empty itens are left untouched.
    const records = app.findRecordsByFilter('modelos_importacao', 'id != ""', '', 0, 0)
    records.forEach((record) => {
      let envelope = record.get('envelope_json')
      if (typeof envelope === 'string') {
        try {
          envelope = JSON.parse(envelope)
        } catch (_) {
          envelope = null
        }
      }

      const hasItems =
        envelope &&
        typeof envelope === 'object' &&
        Array.isArray(envelope.itens) &&
        envelope.itens.length > 0

      if (!hasItems) {
        if (record.get('validado') !== false) {
          record.set('validado', false)
          app.save(record)
        }
      }
    })
  },
  (app) => {
    // no-op: invalidation cannot be deterministically reversed
  },
)
