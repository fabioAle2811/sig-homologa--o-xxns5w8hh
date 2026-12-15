migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('tipo_documento_conta')

    try {
      app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', 'dare')
      // ja existe, pular
    } catch (_) {
      const record = new Record(col)
      record.set('tipoDocumento', 'dare')
      record.set('conta_codigo', '3010102')
      record.set('conta_nome', 'ICMS DIFAL')
      record.set('descricao', 'DARE-SP / ICMS')
      app.save(record)
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', 'dare')
      app.delete(record)
    } catch (_) {}
  },
)
