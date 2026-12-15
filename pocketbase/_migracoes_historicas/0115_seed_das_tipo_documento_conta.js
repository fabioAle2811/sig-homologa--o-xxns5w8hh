migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('tipo_documento_conta')

    try {
      app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', 'das')
      // ja existe, pular
    } catch (_) {
      const record = new Record(col)
      record.set('tipoDocumento', 'das')
      record.set('conta_codigo', '2101001')
      record.set('conta_nome', 'Simples Nacional')
      record.set('descricao', 'DAS Simples Nacional')
      app.save(record)
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', 'das')
      app.delete(record)
    } catch (_) {}
  },
)
