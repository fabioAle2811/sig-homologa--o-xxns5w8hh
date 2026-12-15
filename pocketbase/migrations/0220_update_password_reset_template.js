migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    console.log(
      '[debug_users_template] resetPasswordTemplate:',
      JSON.stringify(users.resetPasswordTemplate),
    )
    console.log('[debug_users_template] rawOptions:', JSON.stringify(users.rawOptions))
    if (users.resetPasswordTemplate) {
      const currentBody = users.resetPasswordTemplate.body || ''
      console.log('[debug_users_template] currentBody:', currentBody)
      if (currentBody.includes('/reset-password')) {
        users.resetPasswordTemplate.body = currentBody.replace(
          /\/reset-password/g,
          '/redefinir-senha',
        )
        app.save(users)
        console.log('[debug_users_template] updated users.resetPasswordTemplate successfully')
      }
    }
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    if (users.resetPasswordTemplate && users.resetPasswordTemplate.body) {
      users.resetPasswordTemplate.body = users.resetPasswordTemplate.body.replace(
        /\/redefinir-senha/g,
        '/reset-password',
      )
      app.save(users)
    }
  },
)
