/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    // Regras de acesso:
    // List & View: usuário autenticado e (role = Admin OU filial_id.nome está na lista de filiais do usuário)
    const listAndViewRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"

    // Create: usuário autenticado e filial_id válida da coleção filiais
    const createRule = "@request.auth.id != '' && filial_id != ''"

    // Update: usuário autenticado e (role Admin OU responsavel_id OU criado_por)
    const updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || responsavel_id = @request.auth.id || criado_por = @request.auth.id)"

    // Delete: apenas Admin
    const deleteRule = "@request.auth.id != '' && @request.auth.role = 'Admin'"

    // 1. Cria a coleção "compromissos" inicialmente sem a auto-relação para salvar o schema base
    const collection = new Collection({
      name: 'compromissos',
      type: 'base',
      listRule: listAndViewRule,
      viewRule: listAndViewRule,
      createRule: createRule,
      updateRule: updateRule,
      deleteRule: deleteRule,
      fields: [
        {
          name: 'titulo',
          type: 'text',
          required: true,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Licença', 'Certificado', 'Contrato', 'Seguro', 'Alvará', 'Outro'],
          maxSelect: 1,
        },
        {
          name: 'descricao',
          type: 'editor',
          required: false,
        },
        {
          name: 'filial_id',
          type: 'relation',
          required: true,
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'responsavel_id',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'data_emissao',
          type: 'date',
          required: false,
        },
        {
          name: 'data_vencimento',
          type: 'date',
          required: true,
        },
        {
          name: 'dias_alerta',
          type: 'number',
          required: false,
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['Vigente', 'Atenção', 'Vencido', 'Renovado', 'Arquivado'],
          maxSelect: 1,
        },
        {
          name: 'arquivo',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 10485760, // 10 MiB
          mimeTypes: ['application/pdf', 'image/png', 'image/jpeg'],
        },
        {
          name: 'documento_tipo',
          type: 'text',
          required: false,
        },
        {
          name: 'documento_numero',
          type: 'text',
          required: false,
        },
        {
          name: 'documento_emissor',
          type: 'text',
          required: false,
        },
        {
          name: 'documento_data_emissao',
          type: 'date',
          required: false,
        },
        {
          name: 'versao',
          type: 'number',
          required: false,
        },
        {
          name: 'observacoes',
          type: 'text',
          required: false,
        },
        {
          name: 'criado_por',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
      ],
      indexes: [
        'CREATE INDEX idx_compromissos_filial_id ON compromissos (filial_id)',
        'CREATE INDEX idx_compromissos_data_vencimento ON compromissos (data_vencimento)',
      ],
    })

    app.save(collection)

    // 2. Adiciona o campo auto-relacional `compromisso_anterior_id` apontando para a própria coleção criada
    const savedCollection = app.findCollectionByNameOrId('compromissos')
    savedCollection.fields.add(
      new RelationField({
        name: 'compromisso_anterior_id',
        type: 'relation',
        required: false,
        collectionId: savedCollection.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )

    app.save(savedCollection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('compromissos')
      app.delete(collection)
    } catch (_) {}
  },
)
