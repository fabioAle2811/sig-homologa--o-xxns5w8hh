// pocketbase/hooks/estoque_espelho_reconcilia_cron.js
//
// RECONCILIAÇÃO DIÁRIA DO ESPELHO estoque_atual — fase 3 da frente Lista de Compras
// (14/12/2026). Regra Hades "Saldo de estoque é derivado do filme, por filial".
//
// Todo dia às 04:23 (São Paulo) = 07:23 UTC: deriva do filme o saldo de cada item por
// filial (régua do corte: inventário é âncora; dia <= âncora é absorvido; entrada,
// estorno e correcao somam; baixa subtrai; ajuste legado reposiciona) e compara o
// espelho (skus com conta_estoque e produtos) com a SOMA das filiais.
// Divergência > 0,001 é corrigida: o valor anterior vai para snapshot_recalculo_estoque
// (tipo_registro "item", motivo "reconciliacao_espelho") ANTES de gravar.
// Item sem nenhum movimento tem espelho 0 (ex.: SKU gêmeo inativo com saldo fantasma).
//
// O hook movimentacoes_estoque mantém o espelho por diferença durante o dia; esta
// rotina corrige o arredondamento acumulado e qualquer escrita fora do filme.
// Mesma lógica, sob demanda: POST /backend/v1/estoque/espelho/reconciliar.

cronAdd('estoque_espelho_reconcilia', '23 7 * * *', () => {
  const LOG = '[espelho/reconcilia_cron]'
  const t0 = Date.now()
  try {
    const st = {} // "tipo|id" -> { filial -> {s, a} }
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
        try {
          const snap = new Record(snapCol)
          snap.set('tipo_registro', 'item')
          snap.set('item_tipo', F.tipo)
          snap.set('item_id', rec.id)
          snap.set('item_codigo', String(rec.get('codigo') || ''))
          snap.set('item_nome', rec.getString(F.nome))
          snap.set('estoque_atual_anterior', antes)
          snap.set('motivo', 'reconciliacao_espelho')
          snap.set('dados_completos', { novo: soma, por_filial: quebra, origem: 'cron' })
          $app.save(snap)
          rec.set('estoque_atual', soma)
          $app.save(rec)
          corrigidos++
        } catch (errItem) {
          falhas++
          console.error(LOG + ' falha em ' + F.tipo + ':' + rec.id + ':', errItem)
        }
      }
    }
    console.log(
      LOG +
        ' movimentos=' +
        lidos +
        ' itens_avaliados=' +
        avaliados +
        ' corrigidos=' +
        corrigidos +
        ' falhas=' +
        falhas +
        ' ms=' +
        (Date.now() - t0),
    )
  } catch (err) {
    console.error(LOG + ' erro inesperado:', err)
  }
})
