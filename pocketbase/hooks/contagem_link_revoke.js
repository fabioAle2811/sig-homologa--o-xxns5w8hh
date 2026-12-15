// Server-side route: POST /backend/v1/contagens/link/revoke
//
// Autenticada ($apis.requireAuth()): Desativa/revoga todos os links ativos de uma contagem.
// Body: { "contagemId": "<id>" }
routerAdd(
  'POST',
  '/backend/v1/contagens/link/revoke',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado.' })
    }

    const info = e.requestInfo()
    const body = info.body || {}
    const contagemId = String(body.contagemId || body.id || '').trim()

    if (!contagemId) {
      return e.json(400, { message: 'ID da contagem é obrigatório.' })
    }

    // 1. Validar contagem e permissão (antes de qualquer alteração nos links)
    let contagem
    try {
      contagem = $app.findRecordById('contagens', contagemId)
    } catch (_) {
      return e.json(404, { message: 'Contagem não encontrada.' })
    }

    // Perfil: admin/gestor (campo role do usuário, mesmo padrão dos outros hooks)
    const userRole = String(authRecord.getString('role') || '').trim()
    const isAdminOuGestor =
      userRole === 'admin' || userRole === 'Admin' || userRole === 'Gestor' || userRole === 'gestor'
    // Criador da contagem (campo contadorId) e filial (contagens.unidade x users.filial)
    const isCriador = String(contagem.getString('contadorId') || '') === String(authRecord.id)
    const filialContagem = String(contagem.getString('unidade') || '').trim()
    const filialUsuario = String(authRecord.getString('filial') || '').trim()
    const mesmaFilial = filialContagem !== '' && filialContagem === filialUsuario

    if (!isAdminOuGestor && !isCriador && !mesmaFilial) {
      return e.json(403, { message: 'Sem permissão para revogar este link' })
    }

    // 2. Buscar links ativos e setar ativo = false
    try {
      const activeLinks = $app.findRecordsByFilter(
        'contagem_links',
        'contagem = {:cid} && ativo = true',
        '',
        0,
        0,
        { cid: contagemId },
      )

      let revokedCount = 0
      for (let i = 0; i < activeLinks.length; i++) {
        const linkRec = activeLinks[i]
        linkRec.set('ativo', false)
        $app.save(linkRec)
        revokedCount++
      }

      return e.json(200, {
        success: true,
        contagemId: contagemId,
        revokedCount: revokedCount,
        message: 'Link revogado com sucesso.',
      })
    } catch (errRevoke) {
      console.log('[contagem_link_revoke] erro ao revogar links:', String(errRevoke))
      return e.json(500, { message: 'Não foi possível revogar o link da contagem.' })
    }
  },
  $apis.requireAuth(),
)
