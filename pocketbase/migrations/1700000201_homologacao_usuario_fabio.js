/// <reference path="../pb_data/types.d.ts" />
// 1700000201_homologacao_usuario_fabio.js — SOMENTE HOMOLOGAÇÃO (15/12/2026)
//
// Cria o acesso do dono à homologação, a pedido dele: fabio@santodisco.com.br, Admin.
// A senha é aleatória, gerada aqui dentro e descartada — ninguém a conhece. O dono define a
// própria pelo "Esqueci minha senha". Idempotente: se o e-mail já existir, não mexe.

migrate(
  (app) => {
    const email = 'fabio@santodisco.com.br'
    try {
      app.findAuthRecordByEmail('users', email)
      console.log('[1700000201] usuario ja existe, nada a fazer')
      return
    } catch (_) {}
    const col = app.findCollectionByNameOrId('users')
    const rec = new Record(col)
    const senha = $security.randomString(40)
    rec.set('email', email)
    rec.set('name', 'Fábio')
    rec.set('role', 'Admin')
    rec.set('ativo', true)
    rec.set('filial', ['Santo Disco', 'Spazio Santo Disco', 'BSide'])
    rec.set('verified', true)
    rec.set('emailVisibility', true)
    rec.setPassword(senha)
    app.save(rec)
    console.log('[1700000201] usuario criado (senha aleatoria descartada)')
  },
  (app) => {},
)
