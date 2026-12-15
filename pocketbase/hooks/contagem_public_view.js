// Server-side route: GET /backend/v1/contagens/public/token
//
// Rota de backend PÚBLICA (sem auth).
// Parâmetro de query ou header: token passado via query string (?token=...)
// Valida o token existente e ativo, busca a contagem e seus contagem_itens,
// e retorna payload limitado APENAS aos dados daquela contagem.
// Se token inexistente ou inativo -> 404 com mensagem em PT-BR.
routerAdd('GET', '/backend/v1/contagens/public/token', (e) => {
  const info = e.requestInfo()
  const query = info.query || {}
  const token = String(query.token || '').trim()

  if (!token) {
    return e.json(404, { message: 'Link de contagem inválido ou não informado.' })
  }

  // 1. Buscar link correspondente
  let linkRecord
  try {
    const links = $app.findRecordsByFilter('contagem_links', 'token = {:tok}', '-created', 1, 0, {
      tok: token,
    })
    if (!links || links.length === 0) {
      return e.json(404, { message: 'Link inválido ou expirado.' })
    }
    linkRecord = links[0]
  } catch (_) {
    return e.json(404, { message: 'Link inválido ou expirado.' })
  }

  // 2. Verificar se está ativo
  const isAtivo = linkRecord.getBool('ativo')
  if (!isAtivo) {
    return e.json(404, { message: 'Este link de contagem foi revogado ou expirou.' })
  }

  const contagemId = linkRecord.getString('contagem')
  if (!contagemId) {
    return e.json(404, { message: 'Contagem associada ao link não foi encontrada.' })
  }

  // 3. Buscar dados da contagem
  let contagemRecord
  try {
    contagemRecord = $app.findRecordById('contagens', contagemId)
  } catch (_) {
    return e.json(404, { message: 'Contagem não encontrada.' })
  }

  // Carregar nome do responsável se houver contadorId
  let contadorNome = contagemRecord.getString('responsavel') || ''
  const contadorId = contagemRecord.getString('contadorId')
  if (contadorId) {
    try {
      const u = $app.findRecordById('users', contadorId)
      if (u && u.getString('name')) {
        contadorNome = u.getString('name')
      }
    } catch (_) {}
  }

  // 4. Buscar contagem_itens ordenados por ordem ASC
  let rawItens = []
  try {
    rawItens = $app.findRecordsByFilter(
      'contagem_itens',
      'contagem = {:cid}',
      'ordem,created',
      0,
      0,
      { cid: contagemRecord.id },
    )
  } catch (errItens) {
    console.log('[contagem_public_view] erro ao buscar itens:', String(errItens))
    return e.json(500, { message: 'Erro ao carregar itens da contagem.' })
  }

  // Carregar ambientes para dar nome legível a cada ambienteId
  const ambientesMap = {}
  try {
    const ambList = $app.findRecordsByFilter('ambientes', '', 'nome', 0, 0)
    for (let i = 0; i < ambList.length; i++) {
      ambientesMap[ambList[i].id] = ambList[i].getString('nome')
    }
  } catch (_) {}

  const itens = []
  let totalConferidos = 0

  for (let i = 0; i < rawItens.length; i++) {
    const it = rawItens[i]
    const conferido = it.getBool('conferido')
    if (conferido) totalConferidos++

    const ambId = it.getString('ambienteId') || null
    const ambNome = ambId ? ambientesMap[ambId] || 'Ambiente' : 'Sem ambiente'

    // Tratar contagem_parciais
    let parciais = null
    const rawParciais = it.get('contagem_parciais')
    if (rawParciais) {
      if (Array.isArray(rawParciais)) {
        parciais = rawParciais
      } else if (typeof rawParciais === 'string') {
        try {
          parciais = JSON.parse(rawParciais)
        } catch (_) {
          parciais = null
        }
      }
    }

    itens.push({
      id: it.id,
      contagem: it.getString('contagem'),
      sku: it.getString('sku'),
      codigo: it.getString('codigo') || '',
      item: it.getString('item') || '',
      categoria: it.getString('categoria') || '',
      unidade_medida: it.getString('unidade_medida') || '',
      estoque_sistema: it.get('estoque_sistema'),
      estoque_fisico: it.get('estoque_fisico'),
      divergencia: it.get('divergencia'),
      conferido: conferido,
      contagem_parciais: parciais,
      ambienteId: ambId,
      ambienteNome: ambNome,
      ordem: it.get('ordem') || i + 1,
    })
  }

  // 5. Retornar payload restrito APENAS àquela contagem
  return e.json(200, {
    contagem: {
      id: contagemRecord.id,
      data: contagemRecord.getString('data'),
      unidade: contagemRecord.getString('unidade'),
      tipo: contagemRecord.getString('tipo'),
      status: contagemRecord.getString('status'),
      responsavel: contadorNome,
      total_itens: rawItens.length,
      itens_conferidos: totalConferidos,
    },
    itens: itens,
  })
})
