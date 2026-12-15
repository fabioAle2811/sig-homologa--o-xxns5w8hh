// 0164: cria a coleção nfe_recebimentos_automaticos para histórico do ponto de recebimento automático de XMLs de NF-e
migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    const collection = new Collection({
      name: 'nfe_recebimentos_automaticos',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'data_recebimento', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'origem', type: 'text' },
        { name: 'empresa', type: 'text' },
        { name: 'arquivo', type: 'text' },
        { name: 'chave_acesso', type: 'text' },
        {
          name: 'resultado',
          type: 'select',
          values: ['criado', 'duplicado', 'erro', 'ignorado'],
          maxSelect: 1,
        },
        { name: 'mensagem', type: 'text' },
        {
          name: 'lancamento_id',
          type: 'relation',
          collectionId: lancamentosCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        { name: 'lote_id', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_nfe_rec_aut_created ON nfe_recebimentos_automaticos (created DESC)',
        'CREATE INDEX idx_nfe_rec_aut_chave ON nfe_recebimentos_automaticos (chave_acesso)',
        'CREATE INDEX idx_nfe_rec_aut_lote ON nfe_recebimentos_automaticos (lote_id)',
        'CREATE INDEX idx_nfe_rec_aut_resultado ON nfe_recebimentos_automaticos (resultado)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('nfe_recebimentos_automaticos')
    app.delete(col)
  },
)
