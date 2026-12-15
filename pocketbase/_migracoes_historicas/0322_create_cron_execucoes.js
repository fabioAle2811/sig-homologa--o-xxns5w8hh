migrate(
  (app) => {
    const collection = new Collection({
      name: 'cron_execucoes',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'job', type: 'text', required: true },
        { name: 'iniciado_em', type: 'date', required: true },
        { name: 'finalizado_em', type: 'date', required: false },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['ok', 'parcial', 'erro'],
          maxSelect: 1,
        },
        { name: 'series_processadas', type: 'number', required: false },
        { name: 'series_devidas', type: 'number', required: false },
        { name: 'parcelas_criadas', type: 'number', required: false },
        { name: 'parcelas_esperadas', type: 'number', required: false },
        { name: 'series_com_erro', type: 'json', required: false },
        { name: 'mensagem_erro', type: 'text', required: false },
        { name: 'duracao_ms', type: 'number', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_cron_execucoes_job_iniciado ON cron_execucoes (job, iniciado_em)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('cron_execucoes')
      if (collection) {
        app.delete(collection)
      }
    } catch (_) {}
  },
)
