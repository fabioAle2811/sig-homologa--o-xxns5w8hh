// Server-side route: POST /backend/v1/contagens/link/generate
//
// Autenticada ($apis.requireAuth()): Gera ou reutiliza token ativo para uma contagem.
// Idempotente: se já existe link ativo para a contagem, retorna o mesmo token.
// Body: { "contagemId": "<id>" }
routerAdd(
  'POST',
  '/backend/v1/contagens/link/generate',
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

    // 1. Validar que a contagem existe
    let contagemRecord
    try {
      contagemRecord = $app.findRecordById('contagens', contagemId)
    } catch (_) {
      return e.json(404, { message: 'Contagem não encontrada.' })
    }

    // 2. Verificar se já existe link ativo para esta contagem (idempotente)
    try {
      const activeLinks = $app.findRecordsByFilter(
        'contagem_links',
        'contagem = {:cid} && ativo = true',
        '-created',
        1,
        0,
        { cid: contagemRecord.id },
      )
      if (activeLinks && activeLinks.length > 0) {
        const existing = activeLinks[0]
        return e.json(200, {
          success: true,
          token: existing.getString('token'),
          ativo: true,
          contagemId: contagemRecord.id,
          reused: true,
        })
      }
    } catch (errFind) {
      console.log('[contagem_links_generate] erro ao buscar existente:', String(errFind))
    }

    // 3. Gerar novo token seguro de 32+ caracteres hexadecimais
    // $security.randomString(32) ou hex gerado com randomString
    const rawRandom = $security.randomString(32)
    const token = $security
      .sha256(rawRandom + '_' + contagemRecord.id + '_' + Date.now())
      .slice(0, 40)

    try {
      const linksCol = $app.findCollectionByNameOrId('contagem_links')
      const newLink = new Record(linksCol)
      newLink.set('contagem', contagemRecord.id)
      newLink.set('token', token)
      newLink.set('ativo', true)
      $app.save(newLink)

      return e.json(200, {
        success: true,
        token: token,
        ativo: true,
        contagemId: contagemRecord.id,
        reused: false,
      })
    } catch (errSave) {
      console.log('[contagem_links_generate] erro ao salvar token:', String(errSave))
      return e.json(500, { message: 'Não foi possível gerar o link da contagem.' })
    }
  },
  $apis.requireAuth(),
)
