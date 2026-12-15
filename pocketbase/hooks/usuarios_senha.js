// Server-side route: POST /backend/v1/usuarios/senha
//
// Permite que administradores alterem a senha de um usuário diretamente,
// sem a necessidade de fornecer 'oldPassword' (exigência do PocketBase para usuários comuns).
//
// Esta rota executa a alteração no nível de privilégio do sistema ($app.save)
// usando `targetUser.setPassword(novaSenha)`.
//
// Body esperado:
//   { "userId": "<id_do_usuario>", "novaSenha": "<nova_senha>" }
//
// Resposta:
//   200: { success: true, id: "<id>", message: "Senha alterada com sucesso." }
//   400 / 401 / 403 / 404 / 500: { message: "<mensagem_pt_br>" }

routerAdd(
  'POST',
  '/backend/v1/usuarios/senha',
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
        return e.json(403, { message: 'Apenas administradores podem alterar senhas.' })
      }

      // 3. Ler dados do corpo da requisição
      const info = e.requestInfo()
      const body = info.body || {}
      const userId = String(body.userId || '').trim()
      const novaSenha = String(body.novaSenha || body.password || '')

      if (!userId) {
        return e.json(400, { message: 'ID do usuário é obrigatório.' })
      }

      // 4. Validar tamanho mínimo da senha (8 caracteres)
      if (novaSenha.length < 8) {
        return e.json(400, { message: 'A senha deve ter no mínimo 8 caracteres.' })
      }

      // 5. Buscar usuário alvo
      let targetUser
      try {
        targetUser = $app.findRecordById('users', userId)
      } catch (_) {
        return e.json(404, { message: 'Usuário não encontrado.' })
      }

      // 6. Aplicar nova senha com privilégio do sistema ($app)
      targetUser.setPassword(novaSenha)
      $app.save(targetUser)

      // 7. Retornar JSON com valores primitivos
      return e.json(200, {
        success: true,
        id: targetUser.id,
        message: 'Senha alterada com sucesso.',
      })
    } catch (err) {
      console.log('[usuarios_senha] Erro ao alterar senha:', String(err))
      return e.json(500, {
        message: 'Não foi possível alterar a senha. Tente novamente mais tarde.',
        error: String(err),
      })
    }
  },
  $apis.requireAuth(),
)
