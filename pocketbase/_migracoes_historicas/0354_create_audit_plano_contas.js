/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const MIG = '[0354_create_audit_plano_contas]'

    try {
      const planoCol = app.findCollectionByNameOrId('plano_contas_itens')
      const usersCol = app.findCollectionByNameOrId('users')

      let auditCol = null
      try {
        auditCol = app.findCollectionByNameOrId('audit_plano_contas')
      } catch (_) {
        auditCol = null
      }

      const adminOnlyRule =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'admin')"

      if (!auditCol) {
        auditCol = new Collection({
          name: 'audit_plano_contas',
          type: 'base',
          listRule: adminOnlyRule,
          viewRule: adminOnlyRule,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            {
              name: 'item',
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
              name: 'campo',
              type: 'text',
              required: true,
            },
            {
              name: 'valor_anterior',
              type: 'text',
              required: false,
            },
            {
              name: 'valor_novo',
              type: 'text',
              required: false,
            },
            {
              name: 'valor_anterior_nome',
              type: 'text',
              required: false,
            },
            {
              name: 'valor_novo_nome',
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
            'CREATE INDEX idx_audit_plano_contas_item ON audit_plano_contas (item)',
            'CREATE INDEX idx_audit_plano_contas_criado_em ON audit_plano_contas (criado_em)',
          ],
        })

        app.save(auditCol)
        console.log(MIG + ' Coleção audit_plano_contas criada com sucesso.')
      } else {
        console.log(MIG + ' Coleção audit_plano_contas já existe.')
        auditCol.listRule = adminOnlyRule
        auditCol.viewRule = adminOnlyRule
        auditCol.createRule = null
        auditCol.updateRule = null
        auditCol.deleteRule = null
        app.save(auditCol)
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
    const MIG = '[0354_create_audit_plano_contas]'
    try {
      try {
        const auditCol = app.findCollectionByNameOrId('audit_plano_contas')
        app.delete(auditCol)
        console.log(MIG + ' Coleção audit_plano_contas removida com sucesso.')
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
