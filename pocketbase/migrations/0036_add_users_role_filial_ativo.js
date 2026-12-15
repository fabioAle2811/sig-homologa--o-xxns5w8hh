migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    // 1. Add `role` (Select, required, options Admin/Gestor/Estoque, default Estoque)
    if (!users.fields.getByName('role')) {
      users.fields.add(
        new SelectField({
          name: 'role',
          required: true,
          values: ['Admin', 'Gestor', 'Estoque'],
          maxSelect: 1,
        }),
      )
    }

    // 2. Add `filial` (Select, optional, options Santo Disco/Spazio Santo Disco/BSide)
    if (!users.fields.getByName('filial')) {
      users.fields.add(
        new SelectField({
          name: 'filial',
          values: ['Santo Disco', 'Spazio Santo Disco', 'BSide'],
          maxSelect: 1,
        }),
      )
    }

    // 3. Add `ativo` (Bool, optional — never required, default true)
    if (!users.fields.getByName('ativo')) {
      users.fields.add(new BoolField({ name: 'ativo' }))
    }

    app.save(users)

    // 4. Backfill existing records:
    //    - first registered user (lowest created date) -> role "Admin"
    //    - all others -> role "Estoque"
    //    - ativo true for all
    //    - filial left null
    const allUsers = app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0)
    // findRecordsByFilter returns ascending by created; first element = oldest
    allUsers.forEach((record, idx) => {
      if (!record.getString('role')) {
        record.set('role', idx === 0 ? 'Admin' : 'Estoque')
      }
      if (record.get('ativo') === null || record.get('ativo') === undefined) {
        record.set('ativo', true)
      }
      app.save(record)
    })

    // 5. Update API rules.
    //    Auth-collection rules reference the record's own fields with bare names.
    //    @request.auth.* accesses the requesting user's fields.
    //    - List: only Admin users may list all users.
    //    - View: own record OR admin.
    //    - Create: authenticated admin only (no public signup).
    //    - Update: own record OR admin.
    //    - Delete: admin only.
    users.listRule = "@request.auth.role = 'Admin'"
    users.viewRule = "id = @request.auth.id || @request.auth.role = 'Admin'"
    users.createRule = "@request.auth.role = 'Admin'"
    users.updateRule = "id = @request.auth.id || @request.auth.role = 'Admin'"
    users.deleteRule = "@request.auth.role = 'Admin'"
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    users.listRule = 'id = @request.auth.id'
    users.viewRule = 'id = @request.auth.id'
    users.createRule = ''
    users.updateRule = 'id = @request.auth.id'
    users.deleteRule = 'id = @request.auth.id'
    app.save(users)

    try {
      users.fields.removeByName('role')
    } catch (_) {}
    try {
      users.fields.removeByName('filial')
    } catch (_) {}
    try {
      users.fields.removeByName('ativo')
    } catch (_) {}
    app.save(users)
  },
)
