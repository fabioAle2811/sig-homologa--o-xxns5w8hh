migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const skusCol = app.findCollectionByNameOrId('skus')

    // 1. Collection "ambientes"
    const ambientesCol = new Collection({
      name: 'ambientes',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: null,
      fields: [
        { name: 'nome', type: 'text', required: true, min: 2 },
        {
          name: 'filialId',
          type: 'relation',
          required: true,
          collectionId: filiaisCol.id,
          maxSelect: 1,
        },
        { name: 'descricao', type: 'text' },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_ambientes_filialId ON ambientes (filialId)'],
    })
    app.save(ambientesCol)

    // 2. Collection "templates"
    const templatesCol = new Collection({
      name: 'templates',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: null,
      fields: [
        { name: 'nome', type: 'text', required: true, min: 2 },
        {
          name: 'filialId',
          type: 'relation',
          required: true,
          collectionId: filiaisCol.id,
          maxSelect: 1,
        },
        { name: 'descricao', type: 'text' },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_templates_filialId ON templates (filialId)'],
    })
    app.save(templatesCol)

    // 3. Collection "template_itens"
    const savedTemplates = app.findCollectionByNameOrId('templates')
    const savedAmbientes = app.findCollectionByNameOrId('ambientes')

    const templateItensCol = new Collection({
      name: 'template_itens',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: null,
      fields: [
        {
          name: 'templateId',
          type: 'relation',
          required: true,
          collectionId: savedTemplates.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'skuId',
          type: 'relation',
          required: true,
          collectionId: skusCol.id,
          maxSelect: 1,
        },
        {
          name: 'ambienteId',
          type: 'relation',
          required: false,
          collectionId: savedAmbientes.id,
          maxSelect: 1,
        },
        { name: 'ordem', type: 'number' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_template_itens_templateId ON template_itens (templateId)'],
    })
    app.save(templateItensCol)
  },
  (app) => {
    try {
      const templateItens = app.findCollectionByNameOrId('template_itens')
      app.delete(templateItens)
    } catch (_) {}

    try {
      const templates = app.findCollectionByNameOrId('templates')
      app.delete(templates)
    } catch (_) {}

    try {
      const ambientes = app.findCollectionByNameOrId('ambientes')
      app.delete(ambientes)
    } catch (_) {}
  },
)
