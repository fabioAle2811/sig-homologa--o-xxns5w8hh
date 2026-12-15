// pocketbase/hooks/estoque_espelho_reconcilia_endpoint.js
//
// POST /backend/v1/estoque/espelho/reconciliar — mesma lógica da reconciliação diária
// (estoque_espelho_reconcilia_cron.js), sob demanda. Fase 3 da frente Lista de Compras
// (14/12/2026).
//
// Body: { aplicar?: true }  — sem aplicar = SIMULAÇÃO: devolve o que seria corrigido e
// não grava nada. Com aplicar = true: grava o valor anterior em
// snapshot_recalculo_estoque (motivo "reconciliacao_espelho") e corrige o espelho.
// Acesso: Admin.

routerAdd('POST', '/backend/v1/estoque/espelho/reconciliar', (e) => {
  try {
    const info = e.requestInfo()
    const auth = info && info.auth ? info.auth : e.auth
    // Chave de sonda: permite só a SIMULAÇÃO (aplicar exige login de Admin).
    const sondaBruta = String($secrets.get('SONDA_CHAVE') || '').split('|')
    const sondaEnviada = String(e.request.header.get('X-Sonda-Chave') || '')
    const viaSonda =
      sondaBruta[0].length >= 32 &&
      sondaEnviada === sondaBruta[0] &&
      Number(sondaBruta[1] || 0) > Date.now()
    const body = info.body || {}
    const aplicar = body.aplicar === true || body.aplicar === 'true' || body.aplicar === 1
    if (viaSonda && !auth) {
      if (aplicar) {
        return e.json(403, { sucesso: false, erro: 'Pela chave de sonda só é possível simular.' })
      }
    } else {
      if (!auth) return e.json(401, { sucesso: false, erro: 'Faça login.' })
      if (String(auth.getString('role') || '').trim() !== 'Admin') {
        return e.json(403, { sucesso: false, erro: 'Só Admin reconcilia o espelho de estoque.' })
      }
    }

    const st = {}
    const PAGINA = 2000
    let offset = 0
    let lidos = 0
    for (let guarda = 0; guarda < 500; guarda++) {
      const lote = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        'id != ""',
        'data,created,id',
        PAGINA,
        offset,
      )
      if (!lote || lote.length === 0) break
      for (let k = 0; k < lote.length; k++) {
        const m = lote[k]
        lidos++
        const it = m.getString('item_tipo')
        const id = it === 'produto' ? m.getString('item_produto') : m.getString('item_sku')
        if (!id) continue
        const chave = it + '|' + id
        if (!st[chave]) st[chave] = {}
        const f = m.getString('filial') || 'sem_filial'
        if (!st[chave][f]) st[chave][f] = { s: 0, a: '' }
        const x = st[chave][f]
        const t = m.getString('tipo')
        const o = m.getString('origem')
        const q = Number(m.get('quantidade')) || 0
        const d = String(m.getString('data') || '').slice(0, 10)
        const sr = m.get('saldo_resultante')
        const temSr = sr !== null && sr !== undefined && sr !== ''
        if (t === 'ajuste' && o === 'inventario') {
          x.s = temSr ? Number(sr) || 0 : 0
          x.a = d
          continue
        }
        if (x.a && d && d <= x.a) continue
        if (t === 'entrada' || t === 'estorno' || t === 'correcao') x.s += q
        else if (t === 'baixa') x.s -= q
        else if (t === 'ajuste') x.s = temSr ? Number(sr) || 0 : x.s - q
      }
      if (lote.length < PAGINA) break
      offset += PAGINA
    }

    const snapCol = $app.findCollectionByNameOrId('snapshot_recalculo_estoque')
    const divergentes = []
    let avaliados = 0
    let corrigidos = 0
    let falhas = 0
    const fontes = [
      { col: 'skus', tipo: 'sku', filtro: 'conta_estoque = true', nome: 'item' },
      { col: 'produtos', tipo: 'produto', filtro: 'id != ""', nome: 'nome' },
    ]
    for (let fo = 0; fo < fontes.length; fo++) {
      const F = fontes[fo]
      const recs = $app.findRecordsByFilter(F.col, F.filtro, '', 0, 0)
      for (let i = 0; i < recs.length; i++) {
        const rec = recs[i]
        avaliados++
        const porFilial = st[F.tipo + '|' + rec.id] || {}
        let soma = 0
        const quebra = {}
        for (const f in porFilial) {
          soma += porFilial[f].s
          quebra[f] = Math.round(porFilial[f].s * 1000) / 1000
        }
        soma = Math.round(soma * 1000000) / 1000000
        const antes = Number(rec.get('estoque_atual')) || 0
        if (Math.abs(antes - soma) <= 0.001) continue
        divergentes.push({
          item_tipo: F.tipo,
          item_id: rec.id,
          codigo: String(rec.get('codigo') || ''),
          nome: rec.getString(F.nome),
          espelho: antes,
          soma_filiais: Math.round(soma * 1000) / 1000,
          por_filial: quebra,
        })
        if (!aplicar) continue
        try {
          const snap = new Record(snapCol)
          snap.set('tipo_registro', 'item')
          snap.set('item_tipo', F.tipo)
          snap.set('item_id', rec.id)
          snap.set('item_codigo', String(rec.get('codigo') || ''))
          snap.set('item_nome', rec.getString(F.nome))
          snap.set('estoque_atual_anterior', antes)
          snap.set('motivo', 'reconciliacao_espelho')
          snap.set('dados_completos', { novo: soma, por_filial: quebra, origem: 'rota' })
          $app.save(snap)
          rec.set('estoque_atual', soma)
          $app.save(rec)
          corrigidos++
        } catch (errItem) {
          falhas++
          console.error('[espelho/reconciliar] falha em ' + F.tipo + ':' + rec.id + ':', errItem)
        }
      }
    }
    divergentes.sort(function (a, b) {
      return Math.abs(b.espelho - b.soma_filiais) - Math.abs(a.espelho - a.soma_filiais)
    })
    console.log(
      '[espelho/reconciliar] aplicar=' +
        aplicar +
        ' movimentos=' +
        lidos +
        ' avaliados=' +
        avaliados +
        ' divergentes=' +
        divergentes.length +
        ' corrigidos=' +
        corrigidos +
        ' falhas=' +
        falhas,
    )
    return e.json(200, {
      sucesso: true,
      aplicado: aplicar,
      movimentos_lidos: lidos,
      itens_avaliados: avaliados,
      divergentes: divergentes.length,
      corrigidos: corrigidos,
      falhas: falhas,
      itens: divergentes.slice(0, 100),
    })
  } catch (err) {
    console.error('[espelho/reconciliar] erro inesperado:', err)
    return e.json(500, { sucesso: false, erro: 'Erro inesperado ao reconciliar o espelho.' })
  }
})
