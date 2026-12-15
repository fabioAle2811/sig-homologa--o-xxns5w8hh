// Server-side route: POST /backend/v1/contagens/public/item
//
// Rota de backend PÚBLICA (sem auth).
// Permite atualizar UM contagem_item daquela contagem (estoque_fisico, contagem_parciais, conferido)
// com validação do token ativo e se o status da contagem é 'Em andamento'.
// Body: {
//   "token": "<string>",
//   "itemId": "<string>",
//   "estoque_fisico": <number|null>,
//   "contagem_parciais": <array|null>,
//   "conferido": <boolean>
// }
routerAdd('POST', '/backend/v1/contagens/public/item', (e) => {
  const info = e.requestInfo()
  const body = info.body || {}

  const token = String(body.token || '').trim()
  const itemId = String(body.itemId || body.id || '').trim()

  if (!token) {
    return e.json(404, { message: 'Link inválido ou expirado.' })
  }

  if (!itemId) {
    return e.json(400, { message: 'Item da contagem é obrigatório.' })
  }

  // 1. Validar token existente e ativo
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

  if (!linkRecord.getBool('ativo')) {
    return e.json(404, { message: 'Este link de contagem foi revogado ou expirou.' })
  }

  const contagemId = linkRecord.getString('contagem')

  // 2. Validar contagem
  let contagemRecord
  try {
    contagemRecord = $app.findRecordById('contagens', contagemId)
  } catch (_) {
    return e.json(404, { message: 'Contagem não encontrada.' })
  }

  const status = contagemRecord.getString('status')
  if (status !== 'Em andamento') {
    return e.json(400, { message: 'Esta contagem já foi finalizada e não pode ser editada.' })
  }

  // 3. Buscar e validar que o contagem_item pertence a esta contagem
  let itemRecord
  try {
    itemRecord = $app.findRecordById('contagem_itens', itemId)
  } catch (_) {
    return e.json(404, { message: 'Item não encontrado.' })
  }

  if (itemRecord.getString('contagem') !== contagemId) {
    return e.json(403, { message: 'Este item não pertence a esta contagem.' })
  }

  // 4. Calcular estoque_fisico, parciais, divergencia e conferido
  const estoqueFisicoRaw = body.estoque_fisico
  let estoqueFisico = null
  if (estoqueFisicoRaw !== undefined && estoqueFisicoRaw !== null && estoqueFisicoRaw !== '') {
    const parsed = parseFloat(String(estoqueFisicoRaw))
    if (!isNaN(parsed)) {
      estoqueFisico = parsed
    }
  }

  let parciais = null
  if (Array.isArray(body.contagem_parciais)) {
    parciais = body.contagem_parciais
  } else if (estoqueFisico !== null) {
    parciais = [estoqueFisico]
  }

  const conferido = body.conferido !== undefined ? Boolean(body.conferido) : true
  const sistema = itemRecord.get('estoque_sistema')
  const sistemaNum = sistema === null || sistema === undefined ? 0 : Number(sistema)

  // ============================================================
  // CONVERSÃO CONTAGEM -> UNIDADE DE CONSUMO (Fábio, 14/11/2026)
  //
  // O contador digita na unidade em que CONTA (50 ovos, 180 pacotes).
  // O estoque vive na unidade de CONSUMO (kg, unidade). Sem esta conversão,
  // 50 ovos viravam 50 KG de saldo.
  //
  // Fator: skus.fator_conversao_estoque (FCE — "FC Contagem"); se não houver,
  // cai no fator_conversao_compra (FCCE). ZERO significa "não há conversão",
  // NUNCA "multiplicar por zero" — 89 SKUs têm FCCE=0.
  //
  // TRILHA: `estoque_fisico` guarda o CONVERTIDO (é o que compara com o
  // sistema e alimenta o ajuste). `contagem_parciais` preserva os valores
  // CRUS digitados, para auditoria.
  // ============================================================
  let fatorContagem = 1
  try {
    const skuIdItem = itemRecord.getString('sku')
    if (skuIdItem) {
      const skuRec = $app.findRecordById('skus', String(skuIdItem))
      const fceVal = Number(
        skuRec.get ? skuRec.get('fator_conversao_estoque') : skuRec.fator_conversao_estoque,
      )
      const fcceVal = Number(
        skuRec.get ? skuRec.get('fator_conversao_compra') : skuRec.fator_conversao_compra,
      )
      // A UNIDADE decide (Fábio, 15/11/2026) — ver o mesmo bloco em
      // contagens_ajuste_estoque.js. FCE=1 é default e não pode bloquear o FCCE:
      // era isso que deixava 50 ovos virarem 50 kg.
      const uCont = String(skuRec.getString('unidade_contagem') || '')
        .trim()
        .toUpperCase()
      const uCons = String(skuRec.getString('unidade_consumo') || '')
        .trim()
        .toUpperCase()
      if (uCont && uCons && uCont !== uCons) {
        if (!isNaN(fceVal) && fceVal > 0 && fceVal !== 1) fatorContagem = fceVal
        else if (!isNaN(fcceVal) && fcceVal > 0) fatorContagem = fcceVal
      }
    }
  } catch (errFator) {
    console.log('[contagem_public_item] fator nao resolvido:', String(errFator))
  }

  const estoqueFisicoCru = estoqueFisico
  let estoqueFisicoConv = estoqueFisico
  if (estoqueFisico !== null && fatorContagem !== 1) {
    estoqueFisicoConv = Math.round(estoqueFisico * fatorContagem * 1000000) / 1000000
  }

  const divergencia = estoqueFisicoConv !== null ? estoqueFisicoConv - sistemaNum : null

  // 5. Salvar item
  try {
    itemRecord.set('estoque_fisico', estoqueFisicoConv)
    // parciais guardam os valores CRUS (auditoria); se não vieram, o cru é a trilha
    itemRecord.set('contagem_parciais', parciais !== null ? parciais : [estoqueFisicoCru])
    itemRecord.set('conferido', conferido)
    itemRecord.set('divergencia', divergencia)
    $app.save(itemRecord)

    // Atualizar contagem.itens_conferidos se aplicável
    try {
      const conferidosList = $app.findRecordsByFilter(
        'contagem_itens',
        'contagem = {:cid} && conferido = true',
        '',
        0,
        0,
        { cid: contagemId },
      )
      contagemRecord.set('itens_conferidos', conferidosList.length)
      $app.save(contagemRecord)
    } catch (_) {}

    return e.json(200, {
      success: true,
      item: {
        id: itemRecord.id,
        contagem: contagemId,
        sku: itemRecord.getString('sku'),
        codigo: itemRecord.getString('codigo'),
        item: itemRecord.getString('item'),
        categoria: itemRecord.getString('categoria'),
        unidade_medida: itemRecord.getString('unidade_medida'),
        estoque_sistema: itemRecord.get('estoque_sistema'),
        estoque_fisico: itemRecord.get('estoque_fisico'),
        divergencia: itemRecord.get('divergencia'),
        conferido: itemRecord.getBool('conferido'),
        contagem_parciais: itemRecord.get('contagem_parciais'),
        ambienteId: itemRecord.getString('ambienteId') || null,
        ordem: itemRecord.get('ordem'),
      },
    })
  } catch (errSave) {
    console.log('[contagem_public_item] erro ao salvar item:', String(errSave))
    return e.json(500, { message: 'Não foi possível salvar o lançamento do item.' })
  }
})
