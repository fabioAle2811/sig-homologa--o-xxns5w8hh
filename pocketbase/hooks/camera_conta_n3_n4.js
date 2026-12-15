// pocketbase/hooks/camera_conta_n3_n4.js
//
// =============================================================================
// CÂMERA N3 × N4 (Fábio, 10/12/2026)
//
// A REGRA: uma conta que TEM FILHOS ATIVOS é totalizadora e não deve receber
// vínculo de lançamento nem de item. Se o item tem um código, e esse código
// existe como conta N4 no plano, então o vínculo certo é essa conta N4 — não
// o pai dela.
//
// POR QUE ESTE HOOK EXISTE SEPARADO DO `lancamentos_bloqueio_n1_n2.js`:
// aquele é BEFORE (impede a escrita). Este é de DETECÇÃO: pega o que já está
// gravado errado, registra em `inconsistencias_conta` e deixa a correção para
// decisão humana. Rede de segurança, não bloqueio.
//
// MEDIDO EM 10/12/2026 (a motivação):
//   278 de 278 produtos ativos apontam `plano_conta_pai` para uma N3 que tem
//   N4 filho. Em TODOS eles o código do produto já é o código de uma conta N4
//   existente — o dado certo sempre esteve lá, só o vínculo estava um nível
//   acima. 1 SKU em conta totalizadora (Lenha 3012807). 4 lançamentos na
//   99991008, que é EXCEÇÃO legítima.
//
// O QUE ELE NÃO FAZ: não altera item, não altera lançamento, não corrige nada.
// Só aponta.
//
// ESCOPO JSVM: toda lógica dentro do callback. Sem auxiliares no topo.
// =============================================================================

// -----------------------------------------------------------------------------
// VARREDURA COMPLETA — POST /backend/v1/plano/camera-n3-n4
// Idempotente: rodar 2× não duplica (índice único por alvo+tipo).
// dry_run=1 (default) só CONTA e devolve o resumo, sem gravar.
// -----------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/plano/camera-n3-n4', (e) => {
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}

    const lerFlag = function (v) {
      if (v === undefined || v === null) return false
      if (Array.isArray(v)) v = v.length ? v[0] : ''
      const s = String(v).trim().toLowerCase()
      return s === '1' || s === 'true' || s === 'sim' || s === 'yes'
    }

    // DRY RUN É O PADRÃO. Só grava com `?exec=1` explícito.
    const dryRun = !lerFlag(query.exec)

    // ---------- 1) plano de contas ----------
    const plano = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
    const contaPorId = {}
    const contaPorCodigo = {}
    const filhosAtivos = {}

    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const id = p.id
      const codigo = String(p.getString('codigo') || '').trim()
      const ativo = p.getBool('ativo')
      const pai = String(p.getString('conta_pai_codigo') || '').trim()
      const nivel = Number(p.get('nivel') || 0)

      contaPorId[id] = {
        codigo: codigo,
        nome: String(p.getString('nome') || '').trim(),
        nivel: nivel,
        ativo: ativo,
        pai: pai,
        excecao: p.getBool('excecao_totalizadora'),
      }
      if (codigo && ativo) {
        contaPorCodigo[codigo] = contaPorId[id]
      }
      if (ativo && pai) {
        filhosAtivos[pai] = (filhosAtivos[pai] || 0) + 1
      }
    }

    const descreverConta = function (c) {
      if (!c) return ''
      return c.codigo + ' ' + c.nome
    }

    // Uma conta é totalizadora se tem filho ATIVO — e não é exceção.
    const ehTotalizadora = function (c) {
      if (!c) return false
      if (c.excecao) return false
      return (filhosAtivos[c.codigo] || 0) > 0
    }

    // ---------- 2) coleta de achados ----------
    const achados = []

    const varrerItens = function (colecao, campoCodigo, campoNome) {
      const itens = $app.findRecordsByFilter(colecao, 'ativo = true', '', 0, 0)
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i]
        const codigoItem = String(it.get(campoCodigo) || '').trim()
        const contaId = String(it.getString('plano_conta_pai') || '').trim()
        if (!contaId) continue

        const atual = contaPorId[contaId]
        if (!atual) continue

        const rotulo = String(it.getString(campoNome) || '').trim()

        if (!ehTotalizadora(atual)) continue

        // A conta de MESMO CÓDIGO do item existe e é folha? Então há conserto.
        const doCodigo = contaPorCodigo[codigoItem] || null
        const alvoValido = doCodigo && doCodigo.codigo !== atual.codigo

        achados.push({
          tipo: alvoValido ? 'item_em_conta_totalizadora' : 'item_sem_conta_n4',
          colecao_alvo: colecao,
          registro_id: it.id,
          codigo: codigoItem,
          rotulo: rotulo,
          conta_atual: atual.codigo,
          conta_atual_descricao: descreverConta(atual),
          conta_esperada: alvoValido ? doCodigo.codigo : '',
          conta_esperada_descricao: alvoValido ? descreverConta(doCodigo) : '',
          gravidade: 'alta',
          valor_envolvido: 0,
          observacao: alvoValido
            ? 'O código do item já existe como conta N4. Reapontar o vínculo.'
            : 'Não existe conta N4 com o código do item. Decisão humana.',
        })

        if (alvoValido && doCodigo.nivel && Number(atual.nivel) < Number(doCodigo.nivel)) {
          // já registrado acima; item_codigo_divergente é outro caso (abaixo)
        }
      }
    }

    // EXCEÇÃO DELIBERADA DE MODELO (medida em 11/12/2026):
    // produto aponta para N3 (o grupo) e SKU aponta para N4 (a conta do código).
    // O modelo é MISTO de propósito — o hook produtos.js proíbe a mudança de
    // conta de produto — e por isso os 278 produtos da varredura de 10/12 NÃO
    // são defeito. Defeito real é só SKU em conta com filho.
    varrerItens('skus', 'codigo', 'item')
    // varrerItens('produtos', 'codigo', 'nome')  <-- NÃO.
    // 278 de 278 produtos apontam para a N3 do grupo por desenho. Varrer produtos
    // aqui produzia 278 achados que nunca seriam corrigidos, e achado que não se
    // corrige treina a ignorar a fila. A detecção ao vivo (abaixo) segue no
    // produtos para registrar o caso novo, mas a varredura em massa é só de SKU.

    // ---------- 3) lançamentos em conta totalizadora ----------
    const lanc = $app.findRecordsByFilter('lancamentos', 'ativo = true', '', 0, 0)
    const porConta = {}
    for (let i = 0; i < lanc.length; i++) {
      const l = lanc[i]
      const contaId = String(l.getString('conta') || '').trim()
      if (!contaId) continue
      const c = contaPorId[contaId]
      if (!ehTotalizadora(c)) continue
      const k = c.codigo + '|' + c.nome
      if (!porConta[k]) {
        porConta[k] = { conta: c, qtd: 0, valor: 0, ids: [] }
      }
      porConta[k].qtd += 1
      porConta[k].valor += Number(l.get('valor') || 0)
      if (porConta[k].ids.length < 12) porConta[k].ids.push(l.id)
    }

    Object.keys(porConta).forEach(function (k) {
      const g = porConta[k]
      for (let j = 0; j < g.ids.length; j++) {
        achados.push({
          tipo: 'lancamento_em_n3_com_n4',
          colecao_alvo: 'lancamentos',
          registro_id: g.ids[j],
          codigo: g.conta.codigo,
          rotulo: g.conta.nome,
          conta_atual: g.conta.codigo,
          conta_atual_descricao: descreverConta(g.conta),
          conta_esperada: '',
          conta_esperada_descricao: '',
          gravidade: 'media',
          valor_envolvido: g.valor,
          observacao:
            'Lançamento em conta totalizadora (' +
            g.qtd +
            ' no grupo, R$ ' +
            g.valor.toFixed(2) +
            ' no total). Ver excecao_totalizadora.',
        })
      }
    })

    // ---------- 4) resumo por tipo ----------
    const resumo = {}
    for (let i = 0; i < achados.length; i++) {
      const t = achados[i].tipo
      if (!resumo[t]) resumo[t] = { qtd: 0, valor: 0 }
      resumo[t].qtd += 1
      resumo[t].valor += Number(achados[i].valor_envolvido || 0)
    }

    if (dryRun) {
      return e.json(200, {
        success: true,
        dry_run: true,
        total_achados: achados.length,
        resumo: resumo,
        amostra: achados.slice(0, 15),
        aviso: 'Nada foi gravado. Use ?exec=1 para gravar em inconsistencias_conta.',
      })
    }

    // ---------- 5) grava (idempotente) ----------
    let criados = 0
    let atualizados = 0
    let erros = 0
    const agora = new Date().toISOString()

    for (let i = 0; i < achados.length; i++) {
      const a = achados[i]
      try {
        let existente = null
        try {
          existente = $app.findFirstRecordByFilter(
            'inconsistencias_conta',
            'colecao_alvo = {:c} && registro_id = {:r} && tipo = {:t}',
            { c: a.colecao_alvo, r: a.registro_id, t: a.tipo },
          )
        } catch (_) {
          existente = null
        }

        if (existente) {
          // já rastreado: mantém o status humano, atualiza só o retrato
          if (existente.getString('status') !== 'corrigida') {
            existente.set('conta_atual', a.conta_atual)
            existente.set('conta_atual_descricao', a.conta_atual_descricao)
            existente.set('conta_esperada', a.conta_esperada)
            existente.set('conta_esperada_descricao', a.conta_esperada_descricao)
            existente.set('valor_envolvido', a.valor_envolvido)
            existente.set('rotulo', a.rotulo)
            existente.set('codigo', a.codigo)
            $app.save(existente)
            atualizados += 1
          }
        } else {
          const col = $app.findCollectionByNameOrId('inconsistencias_conta')
          const rec = new Record(col)
          rec.set('tipo', a.tipo)
          rec.set('colecao_alvo', a.colecao_alvo)
          rec.set('registro_id', a.registro_id)
          rec.set('codigo', a.codigo)
          rec.set('rotulo', a.rotulo)
          rec.set('conta_atual', a.conta_atual)
          rec.set('conta_atual_descricao', a.conta_atual_descricao)
          rec.set('conta_esperada', a.conta_esperada)
          rec.set('conta_esperada_descricao', a.conta_esperada_descricao)
          rec.set('gravidade', a.gravidade)
          rec.set('status', 'aberta')
          rec.set('valor_envolvido', a.valor_envolvido)
          rec.set('detectada_em', agora)
          rec.set('observacao', a.observacao)
          $app.save(rec)
          criados += 1
        }
      } catch (errAchado) {
        erros += 1
        console.error('[camera_n3_n4] falha ao gravar achado: ' + String(errAchado))
      }
    }

    return e.json(200, {
      success: true,
      dry_run: false,
      total_achados: achados.length,
      criados: criados,
      atualizados: atualizados,
      erros: erros,
      resumo: resumo,
    })
  } catch (err) {
    console.error('[camera_n3_n4] erro geral: ' + String(err))
    return e.json(500, { success: false, mensagem: String(err) })
  }
})

// -----------------------------------------------------------------------------
// DETECÇÃO EM TEMPO REAL — quando o item é GRAVADO numa conta totalizadora.
// Só marca; nunca bloqueia (o B3 do tronco trata do cadastro).
// -----------------------------------------------------------------------------
onRecordAfterCreateSuccess((e) => {
  try {
    e.next()

    const contaId = String(e.record.getString('plano_conta_pai') || '').trim()
    if (!contaId) return

    const conta = $app.findRecordById('plano_contas_itens', contaId)
    if (!conta) return
    if (conta.getBool('excecao_totalizadora')) return

    const codigoConta = String(conta.getString('codigo') || '').trim()
    // countRecords NAO aceita params neste runtime (JSVM): o filtro com {:cod}
    // estourava "could not convert function call parameter 1" a cada produto
    // criado — o try/catch engolia e a deteccao nunca acontecia. Padrao correto
    // (o mesmo que a mig 0479 usa): findRecordsByFilter com params e medir .length.
    let filhos = 0
    try {
      filhos = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai_codigo = {:cod} && ativo = true',
        '',
        1,
        0,
        { cod: codigoConta },
      ).length
    } catch (_f) {
      filhos = 0
    }
    if (filhos <= 0) return

    const codigoItemProd = String(e.record.get('codigo') || '').trim()
    let contaAlvo = null
    try {
      contaAlvo = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoItemProd)
    } catch (_) {
      contaAlvo = null
    }

    let existente = null
    try {
      existente = $app.findFirstRecordByFilter(
        'inconsistencias_conta',
        'colecao_alvo = {:c} && registro_id = {:r} && tipo = {:t}',
        { c: 'produtos', r: e.record.id, t: 'item_em_conta_totalizadora' },
      )
    } catch (_) {
      existente = null
    }
    if (existente) return

    const col = $app.findCollectionByNameOrId('inconsistencias_conta')
    const rec = new Record(col)
    rec.set('tipo', contaAlvo ? 'item_em_conta_totalizadora' : 'item_sem_conta_n4')
    rec.set('colecao_alvo', 'produtos')
    rec.set('registro_id', e.record.id)
    rec.set('codigo', codigoItemProd)
    rec.set('rotulo', String(e.record.getString('nome') || '').trim())
    rec.set('conta_atual', codigoConta)
    rec.set(
      'conta_atual_descricao',
      codigoConta + ' ' + String(conta.getString('nome') || '').trim(),
    )
    if (contaAlvo) {
      rec.set('conta_esperada', String(contaAlvo.getString('codigo') || '').trim())
      rec.set(
        'conta_esperada_descricao',
        String(contaAlvo.getString('codigo') || '').trim() +
          ' ' +
          String(contaAlvo.getString('nome') || '').trim(),
      )
    }
    rec.set('gravidade', 'alta')
    rec.set('status', 'aberta')
    rec.set('valor_envolvido', 0)
    rec.set('detectada_em', new Date().toISOString())
    rec.set('observacao', 'Detectado na gravação do produto.')
    $app.save(rec)
  } catch (err) {
    console.error('[camera_n3_n4] after-create produto: ' + String(err))
  }
}, 'produtos')

onRecordAfterCreateSuccess((e) => {
  try {
    e.next()

    const contaId = String(e.record.getString('plano_conta_pai') || '').trim()
    if (!contaId) return

    const conta = $app.findRecordById('plano_contas_itens', contaId)
    if (!conta) return
    if (conta.getBool('excecao_totalizadora')) return

    const codigoConta = String(conta.getString('codigo') || '').trim()
    // Mesma armadilha do bloco de produto: countRecords com params nao existe
    // neste runtime (JSVM). findRecordsByFilter + .length.
    let filhos = 0
    try {
      filhos = $app.findRecordsByFilter(
        'plano_contas_itens',
        'conta_pai_codigo = {:cod} && ativo = true',
        '',
        1,
        0,
        { cod: codigoConta },
      ).length
    } catch (_f) {
      filhos = 0
    }
    if (filhos <= 0) return

    const codigoItem = String(e.record.get('codigo') || '').trim()
    let contaAlvo = null
    try {
      contaAlvo = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoItem)
    } catch (_) {
      contaAlvo = null
    }

    let existente = null
    try {
      existente = $app.findFirstRecordByFilter(
        'inconsistencias_conta',
        'colecao_alvo = {:c} && registro_id = {:r} && tipo = {:t}',
        { c: 'skus', r: e.record.id, t: 'item_em_conta_totalizadora' },
      )
    } catch (_) {
      existente = null
    }
    if (existente) return

    const col = $app.findCollectionByNameOrId('inconsistencias_conta')
    const rec = new Record(col)
    rec.set('tipo', contaAlvo ? 'item_em_conta_totalizadora' : 'item_sem_conta_n4')
    rec.set('colecao_alvo', 'skus')
    rec.set('registro_id', e.record.id)
    rec.set('codigo', codigoItem)
    rec.set('rotulo', String(e.record.getString('item') || '').trim())
    rec.set('conta_atual', codigoConta)
    rec.set(
      'conta_atual_descricao',
      codigoConta + ' ' + String(conta.getString('nome') || '').trim(),
    )
    if (contaAlvo) {
      rec.set('conta_esperada', String(contaAlvo.getString('codigo') || '').trim())
      rec.set(
        'conta_esperada_descricao',
        String(contaAlvo.getString('codigo') || '').trim() +
          ' ' +
          String(contaAlvo.getString('nome') || '').trim(),
      )
    }
    rec.set('gravidade', 'alta')
    rec.set('status', 'aberta')
    rec.set('valor_envolvido', 0)
    rec.set('detectada_em', new Date().toISOString())
    rec.set('observacao', 'Detectado na gravação do insumo.')
    $app.save(rec)
  } catch (err) {
    console.error('[camera_n3_n4] after-create sku: ' + String(err))
  }
}, 'skus')
