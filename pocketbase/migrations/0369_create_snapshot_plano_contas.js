/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const MIG = '[0369_create_snapshot_plano_contas]'

    try {
      const planoCol = app.findCollectionByNameOrId('plano_contas_itens')
      const usersCol = app.findCollectionByNameOrId('users')

      let snapCol = null
      try {
        snapCol = app.findCollectionByNameOrId('snapshot_plano_contas')
      } catch (_) {
        snapCol = null
      }

      if (!snapCol) {
        snapCol = new Collection({
          name: 'snapshot_plano_contas',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            {
              name: 'conta',
              type: 'relation',
              required: true,
              collectionId: planoCol.id,
              cascadeDelete: false,
              maxSelect: 1,
            },
            {
              name: 'usuario',
              type: 'relation',
              required: true,
              collectionId: usersCol.id,
              cascadeDelete: false,
              maxSelect: 1,
            },
            {
              name: 'acao',
              type: 'select',
              values: ['desativacao', 'reativacao'],
              required: true,
              maxSelect: 1,
            },
            {
              name: 'conta_pai_nome',
              type: 'text',
              required: false,
            },
            {
              name: 'conta_pai_codigo',
              type: 'number',
              required: false,
            },
            {
              name: 'caminho_completo',
              type: 'text',
              required: false,
            },
            {
              name: 'estado_anterior',
              type: 'json',
              required: true,
            },
            {
              name: 'estado_novo',
              type: 'json',
              required: true,
            },
            {
              name: 'descendentes_afetados',
              type: 'json',
              required: false,
            },
            {
              name: 'itens_vinculados',
              type: 'json',
              required: false,
            },
            {
              name: 'bloqueado',
              type: 'bool',
              required: false,
            },
            {
              name: 'motivo_bloqueio',
              type: 'text',
              required: false,
            },
            {
              name: 'criado_em',
              type: 'autodate',
              onCreate: true,
              onUpdate: false,
            },
          ],
          indexes: [
            'CREATE INDEX idx_snapshot_plano_contas_conta ON snapshot_plano_contas (conta)',
            'CREATE INDEX idx_snapshot_plano_contas_usuario ON snapshot_plano_contas (usuario)',
            'CREATE INDEX idx_snapshot_plano_contas_criado_em ON snapshot_plano_contas (criado_em)',
          ],
        })

        app.save(snapCol)
        console.log(MIG + ' Coleção snapshot_plano_contas criada com sucesso.')
      } else {
        console.log(MIG + ' Coleção snapshot_plano_contas já existe.')
        snapCol.listRule = null
        snapCol.viewRule = null
        snapCol.createRule = null
        snapCol.updateRule = null
        snapCol.deleteRule = null
        app.save(snapCol)
      }
    } catch (err) {
      console.log(
        MIG +
          ' Erro durante a execução da migration: ' +
          (err && err.message ? err.message : String(err)),
      )
      throw err
    }
  },
  (app) => {
    const MIG = '[0369_create_snapshot_plano_contas]'
    try {
      try {
        const snapCol = app.findCollectionByNameOrId('snapshot_plano_contas')
        if (snapCol) {
          app.delete(snapCol)
          console.log(MIG + ' Coleção snapshot_plano_contas removida com sucesso.')
        }
      } catch (_) {}
    } catch (err) {
      console.log(
        MIG +
          ' Erro durante a reversão da migration: ' +
          (err && err.message ? err.message : String(err)),
      )
    }
  },
)
