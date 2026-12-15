// Server-side route: POST /backend/v1/usuarios/email
//
// Permite que administradores alterem o e-mail de um usuário.
// O campo 'email' é protegido no PocketBase e não pode ser alterado diretamente
// via PATCH pelo SDK quando chamado por um usuário comum (mesmo Admin).
//
// Esta rota executa a alteração no nível de privilégio do sistema ($app.save)
// usando `record.setEmail(novoEmail)`.
//
// Body esperado:
//   { "userId": "<id_do_usuario>", "novoEmail": "<novo_email>" }
//
// Resposta:
//   200: { success: true, id: "<id>", email: "<novo_email>", name: "<name>" }
//   400 / 401 / 403 / 404 / 500: { message: "<mensagem_pt_br>" }

routerAdd(
  'POST',
  '/backend/v1/usuarios/email',
  (e) => {
    try {
      // 1. Validar autenticação
      const authRecord = e.auth
      if (!authRecord) {
        return e.json(401, { message: 'Não autorizado. Faça login novamente.' })
      }

      // 2. Validar que o solicitante é Admin
      const requesterRole = authRecord.getString('role')
      if (requesterRole !== 'Admin') {
        return e.json(403, { message: 'Apenas administradores podem alterar e-mails.' })
      }

      // 3. Ler dados do corpo da requisição
      const info = e.requestInfo()
      const body = info.body || {}
      const userId = String(body.userId || '').trim()
      const rawNovoEmail = String(body.novoEmail || '').trim()
      const novoEmail = rawNovoEmail.toLowerCase()

      if (!userId) {
        return e.json(400, { message: 'ID do usuário é obrigatório.' })
      }

      if (!novoEmail) {
        return e.json(400, { message: 'O novo e-mail é obrigatório.' })
      }

      // 4. Validar formato do e-mail
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(novoEmail)) {
        return e.json(400, { message: 'Insira um e-mail válido (ex.: usuario@empresa.com).' })
      }

      // 5. Buscar usuário alvo
      let targetUser
      try {
        targetUser = $app.findRecordById('users', userId)
      } catch (_) {
        return e.json(404, { message: 'Usuário não encontrado.' })
      }

      const currentEmail = (targetUser.getString('email') || '').trim().toLowerCase()

      // Se o e-mail for idêntico ao atual, nada a fazer
      if (currentEmail === novoEmail) {
        return e.json(200, {
          success: true,
          id: targetUser.id,
          email: currentEmail,
          name: targetUser.getString('name') || '',
          unchanged: true,
        })
      }

      // 6. Validar duplicidade: verificar se outro usuário já usa esse e-mail
      try {
        const existingWithEmail = $app.findAuthRecordByEmail('_pb_users_auth_', novoEmail)
        if (existingWithEmail && existingWithEmail.id !== targetUser.id) {
          return e.json(400, { message: 'Este e-mail já está em uso por outro usuário.' })
        }
      } catch (_) {
        // sql: no rows in result set -> e-mail está disponível
      }

      // 7. Atualizar e-mail com privilégio do sistema ($app)
      targetUser.setEmail(novoEmail)
      targetUser.set('emailVisibility', true)
      $app.save(targetUser)

      // 8. Retornar JSON simples com valores primitivos
      return e.json(200, {
        success: true,
        id: targetUser.id,
        email: targetUser.getString('email') || novoEmail,
        name: targetUser.getString('name') || '',
      })
    } catch (err) {
      console.log('[usuarios_email] Erro ao alterar e-mail:', String(err))
      return e.json(500, {
        message: 'Não foi possível alterar o e-mail. Tente novamente mais tarde.',
        error: String(err),
      })
    }
  },
  $apis.requireAuth(),
)
