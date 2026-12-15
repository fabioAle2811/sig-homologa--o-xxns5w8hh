/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const authUser = app.findAuthRecordByEmail('_pb_users_auth_', 'fabio@santodisco.com.br')
    const secret = authUser.tokenKey()
    console.log('User tokenKey:', secret ? 'found' : 'none')
  },
  (app) => {},
)
