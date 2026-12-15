// Server-side route: POST /backend/v1/contagens/init
//
// Cria uma contagem para uma filial e popula os itens (contagem_itens).
//
// FASE 2 da frente Lista de Compras (14/12/2026) — regra Hades "Contagem nasce com a
// filial por id e o saldo da filial":
//   - A FILIAL vem do template (templates.filialId) ou do filialId do body — nunca do
//     nome. Template e filialId divergentes: 400. Sem nenhum dos dois, o rótulo legado
//     `unidade` é traduzido pela ponte filiais.unidade_legado (campo do cadastro),
//     nunca comparando nome.
//   - Filial com sem_estoque_proprio = true (Matriz GSD) não abre contagem: 400.
//   - contagens.unidade (legado, select de texto) é preenchido a partir de
//     filiais.unidade_legado, para os filtros e regras de acesso que ainda leem texto.
//   - estoque_sistema de cada item = SALDO DA FILIAL derivado do filme até o fim do dia
//     da contagem, com a régua da rota /estoque/saldos-filial (inventário é âncora;
//     movimento com dia <= dia do inventário é absorvido). NUNCA o estoque_atual global,
//     que soma as filiais.
//   - Sem template: SKUs ativos com conta_estoque cujo destino contém o ID da filial ou
//     o curinga TODAS/AMBAS. Destino gravado com nome não casa mais (regra "Filial
//     sempre pelo id") e é contado em `ignoradosDestinoTexto` na resposta.
//
// Toda a inserção acontece em transação atômica.
//
// Body: { data, tipo, responsavel?, templateId?, filialId?, unidade? (legado), contadorId? }
routerAdd(
  'POST',
  '/backend/v1/contagens/init',
  (e) => {
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado' })
    }

    const info = e.requestInfo()
    const body = info.body || {}

    // fuso horário America/Sao_Paulo: UTC-3 — data padrão é o dia de Brasília
    const hojeSP = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
    const dataBody = String(body.data || '').slice(0, 10)
    const data = /^\d{4}-\d{2}-\d{2}$/.test(dataBody) ? dataBody : hojeSP
    const tipo = body.tipo === 'Mensal' ? 'Mensal' : 'Semanal'
    const responsavel = body.responsavel || ''
    const templateId = body.templateId ? String(body.templateId).trim() : ''
    const filialIdBody = body.filialId ? String(body.filialId).trim() : ''
    const unidadeLegadoBody = body.unidade ? String(body.unidade).trim() : ''
    const contadorId = body.contadorId ? String(body.contadorId).trim() : null

    // ---- Template --------------------------------------------------------------
    let templateRecord = null
    if (templateId) {
      try {
        templateRecord = $app.findRecordById('templates', templateId)
      } catch (_) {
        return e.json(400, { message: 'Template não encontrado.' })
      }
    }

    // ---- Filial, sempre por id -------------------------------------------------
    let filialId = ''
    const filialTemplate = templateRecord ? templateRecord.getString('filialId') : ''
    if (filialTemplate && filialIdBody && filialTemplate !== filialIdBody) {
      return e.json(400, {
        message: 'O template escolhido pertence a outra filial. Escolha um template da filial.',
      })
    }
    if (filialTemplate) filialId = filialTemplate
    else if (filialIdBody) filialId = filialIdBody
    else if (unidadeLegadoBody) {
      try {
        const viaPonte = $app.findRecordsByFilter('filiais', 'unidade_legado = {:u}', '', 2, 0, {
          u: unidadeLegadoBody,
        })
        if (viaPonte && viaPonte.length === 1) filialId = viaPonte[0].id
      } catch (_) {
        filialId = ''
      }
    }
    if (!filialId) {
      return e.json(400, {
        message: 'Informe a filial da contagem (template da filial ou filial).',
      })
    }

    let filialRecord = null
    try {
      filialRecord = $app.findRecordById('filiais', filialId)
    } catch (_) {
      return e.json(400, { message: 'Filial não encontrada pelo id informado.' })
    }
    if (filialRecord.getBool('sem_estoque_proprio')) {
      return e.json(400, {
        message: filialRecord.getString('nome') + ' não tem estoque próprio e não abre contagem.',
      })
    }
    const unidadeLegado = filialRecord.getString('unidade_legado')
    if (!unidadeLegado) {
      return e.json(400, {
        message:
          'A filial ' +
          filialRecord.getString('nome') +
          ' ainda não tem a unidade de contagem configurada no cadastro de Filiais.',
      })
    }

    // ---- Saldo da filial derivado do filme (régua do corte) --------------------
    // Uma passada paginada pelo filme da filial; agrega por sku.
    const saldoSku = {}
    try {
      const ancora = {}
      const dataFim = data + ' 23:59:59.999Z'
      const PAGINA = 2000
      let offset = 0
      for (let guarda = 0; guarda < 500; guarda++) {
        const lote = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'item_tipo = "sku" && filial = {:f} && data <= {:d}',
          'data,created,id',
          PAGINA,
          offset,
          { f: filialId, d: dataFim },
        )
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) {
          const m = lote[i]
          const sid = m.getString('item_sku')
          if (!sid) continue
          if (saldoSku[sid] === undefined) saldoSku[sid] = 0
          const tipoM = m.getString('tipo')
          const origemM = m.getString('origem')
          const qtd = Number(m.get('quantidade')) || 0
          const dia = String(m.getString('data') || '').slice(0, 10)
          const sRes = m.get('saldo_resultante')
          const temSRes = sRes !== null && sRes !== undefined && sRes !== ''
          if (tipoM === 'ajuste' && origemM === 'inventario') {
            saldoSku[sid] = temSRes ? Number(sRes) || 0 : 0
            ancora[sid] = dia
            continue
          }
          if (ancora[sid] && dia && dia <= ancora[sid]) continue
          if (tipoM === 'entrada' || tipoM === 'estorno') saldoSku[sid] += qtd
          else if (tipoM === 'baixa') saldoSku[sid] -= qtd
          else if (tipoM === 'correcao') saldoSku[sid] += qtd
          else if (tipoM === 'ajuste') {
            if (temSRes) saldoSku[sid] = Number(sRes) || 0
            else saldoSku[sid] -= qtd
          }
        }
        if (lote.length < PAGINA) break
        offset += PAGINA
      }
    } catch (errSaldo) {
      console.log('[contagens_init] erro ao derivar saldo da filial', String(errSaldo))
      return e.json(500, { message: 'Não foi possível calcular o saldo da filial.' })
    }
    const saldoDe = (skuId) =>
      saldoSku[skuId] === undefined ? 0 : Math.round(saldoSku[skuId] * 1000) / 1000

    const contagensCol = $app.findCollectionByNameOrId('contagens')
    const contagemItensCol = $app.findCollectionByNameOrId('contagem_itens')

    // ---- Lista de SKUs da contagem --------------------------------------------
    // [{ sku, ambienteId, ordem }]
    const linhas = []
    let skippedCount = 0
    let ignoradosDestinoTexto = 0
    let templateTotalItens = 0

    if (templateRecord) {
      let templateItens = []
      try {
        templateItens = $app.findRecordsByFilter(
          'template_itens',
          'templateId = {:t}',
          'ordem,created',
          0,
          0,
          { t: templateRecord.id },
        )
      } catch (err) {
        console.log('[contagens_init] erro ao buscar template_itens', String(err))
      }
      templateTotalItens = templateItens.length
      for (let i = 0; i < templateItens.length; i++) {
        const tItem = templateItens[i]
        const skuId = tItem.getString('skuId')
        if (!skuId) {
          skippedCount++
          continue
        }
        let skuRecord = null
        try {
          skuRecord = $app.findRecordById('skus', skuId)
        } catch (_) {
          skippedCount++
          continue
        }
        linhas.push({
          sku: skuRecord,
          ambienteId: tItem.getString('ambienteId') || null,
          ordem: tItem.get('ordem') || i + 1,
        })
      }
    } else {
      let skus = []
      try {
        skus = $app.findRecordsByFilter(
          'skus',
          'ativo = true && conta_estoque = true',
          'item',
          0,
          0,
        )
      } catch (err) {
        console.log('[contagens_init] erro ao buscar SKUs', String(err))
      }
      const alvo = filialId.toUpperCase()
      for (let i = 0; i < skus.length; i++) {
        const s = skus[i]
        let destArr = []
        const bruto = s.get('destino')
        try {
          if (Array.isArray(bruto)) destArr = bruto
          else {
            const txt = String(s.getString('destino') || '').trim()
            if (txt.charAt(0) === '[') {
              const parsed = JSON.parse(txt)
              destArr = Array.isArray(parsed) ? parsed : [txt]
            } else if (txt) destArr = [txt]
          }
        } catch (_) {
          destArr = []
        }
        let incluir = false
        let temTexto = false
        for (let j = 0; j < destArr.length; j++) {
          const d = String(destArr[j] || '')
            .trim()
            .toUpperCase()
          if (!d) continue
          if (d === 'TODAS' || d === 'AMBAS' || d === alvo) {
            incluir = true
            break
          }
          if (!/^[A-Z0-9]{15}$/.test(d)) temTexto = true
        }
        if (incluir) linhas.push({ sku: s, ambienteId: null, ordem: linhas.length + 1 })
        else if (temTexto) ignoradosDestinoTexto++
      }
    }

    // ---- Gravação atômica ------------------------------------------------------
    let createdContagem = null
    let insertedCount = 0
    try {
      $app.runInTransaction((txApp) => {
        const contagemRecord = new Record(contagensCol)
        contagemRecord.set('data', data)
        contagemRecord.set('unidade', unidadeLegado)
        contagemRecord.set('filial', filialId)
        contagemRecord.set('tipo', tipo)
        contagemRecord.set('responsavel', responsavel)
        contagemRecord.set('status', 'Em andamento')
        contagemRecord.set('total_itens', 0)
        contagemRecord.set('itens_conferidos', 0)
        contagemRecord.set('templateId', templateRecord ? templateRecord.id : null)
        contagemRecord.set('contadorId', contadorId || null)
        contagemRecord.set('ambienteCount', 0)
        txApp.save(contagemRecord)

        const distinctAmbientes = {}
        for (let i = 0; i < linhas.length; i++) {
          const l = linhas[i]
          const s = l.sku
          if (l.ambienteId) distinctAmbientes[l.ambienteId] = true
          const itemRecord = new Record(contagemItensCol)
          itemRecord.set('contagem', contagemRecord.id)
          itemRecord.set('sku', s.id)
          itemRecord.set('codigo', String(s.get('codigo') || ''))
          itemRecord.set('item', s.getString('item') || '')
          itemRecord.set('categoria', s.getString('grupo') || '')
          itemRecord.set('unidade_medida', s.getString('unidade_contagem') || '')
          itemRecord.set('estoque_sistema', saldoDe(s.id))
          itemRecord.set('processado', null)
          itemRecord.set('estoque_fisico', null)
          itemRecord.set('contagem_parciais', null)
          itemRecord.set('divergencia', null)
          itemRecord.set('conferido', false)
          itemRecord.set('ambienteId', l.ambienteId)
          itemRecord.set('ordem', l.ordem)
          txApp.save(itemRecord)
          insertedCount++
        }

        contagemRecord.set('total_itens', insertedCount)
        contagemRecord.set('ambienteCount', Object.keys(distinctAmbientes).length)
        txApp.save(contagemRecord)
        createdContagem = contagemRecord
      })
    } catch (err) {
      console.log('[contagens_init] falha na transação', String(err))
      return e.json(500, { message: 'Falha ao criar itens da contagem', error: String(err) })
    }

    console.log(
      '[contagens_init] ok contagem=' +
        createdContagem.id +
        ' filial=' +
        filialId +
        ' tipo=' +
        tipo +
        ' itens=' +
        insertedCount +
        ' pulados=' +
        skippedCount +
        ' destino_texto_ignorados=' +
        ignoradosDestinoTexto,
    )

    return e.json(200, {
      id: createdContagem.id,
      filialId: filialId,
      totalItensCreated: insertedCount,
      skippedItens: skippedCount,
      templateTotalItens: templateTotalItens,
      ignoradosDestinoTexto: ignoradosDestinoTexto,
    })
  },
  $apis.requireAuth(),
)
