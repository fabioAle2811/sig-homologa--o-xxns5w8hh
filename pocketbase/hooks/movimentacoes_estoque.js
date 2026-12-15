// Hooks para a coleção movimentacoes_estoque
// Validação BEFORE-CREATE / BEFORE-UPDATE via onRecordCreate / onRecordUpdate: exatamente um entre item_sku e item_produto de acordo com item_tipo.
// Hooks AFTER-CREATE / AFTER-UPDATE / AFTER-DELETE: espelho estoque_atual = soma das filiais (fase 3, 14/12/2026 — ver bloco ESPELHO).
// Erros de hooks nunca bloqueiam a operação original (try/finally com e.next()).
// Sem requires de módulos ou subdiretórios (inline para JSVM PocketBase).

onRecordCreate((e) => {
  const record = e.record
  if (!record) return e.next()

  const itemTipo =
    (record.getString
      ? record.getString('item_tipo')
      : record.get
        ? record.get('item_tipo')
        : record.item_tipo) || ''
  const itemSku =
    (record.getString
      ? record.getString('item_sku')
      : record.get
        ? record.get('item_sku')
        : record.item_sku) || ''
  const itemProduto =
    (record.getString
      ? record.getString('item_produto')
      : record.get
        ? record.get('item_produto')
        : record.item_produto) || ''

  if (itemTipo === 'sku') {
    if (!itemSku || itemProduto) {
      throw new BadRequestError('Para movimentação de SKU, informe apenas item_sku.')
    }
  } else if (itemTipo === 'produto') {
    if (!itemProduto || itemSku) {
      throw new BadRequestError('Para movimentação de Produto, informe apenas item_produto.')
    }
  } else {
    throw new BadRequestError('item_tipo deve ser "sku" ou "produto".')
  }

  e.next()
}, 'movimentacoes_estoque')

onRecordUpdate((e) => {
  const record = e.record
  if (!record) return e.next()

  const itemTipo =
    (record.getString
      ? record.getString('item_tipo')
      : record.get
        ? record.get('item_tipo')
        : record.item_tipo) || ''
  const itemSku =
    (record.getString
      ? record.getString('item_sku')
      : record.get
        ? record.get('item_sku')
        : record.item_sku) || ''
  const itemProduto =
    (record.getString
      ? record.getString('item_produto')
      : record.get
        ? record.get('item_produto')
        : record.item_produto) || ''

  if (itemTipo === 'sku') {
    if (!itemSku || itemProduto) {
      throw new BadRequestError('Para movimentação de SKU, informe apenas item_sku.')
    }
  } else if (itemTipo === 'produto') {
    if (!itemProduto || itemSku) {
      throw new BadRequestError('Para movimentação de Produto, informe apenas item_produto.')
    }
  }

  e.next()
}, 'movimentacoes_estoque')

// ============================================================================
// ESPELHO estoque_atual — FASE 3 da frente Lista de Compras (14/12/2026)
// ============================================================================
// Regra Hades "Saldo de estoque é derivado do filme, por filial" + "Corte do inventário".
// O saldo de verdade é o FILME por (item, filial). estoque_atual é o ESPELHO: a soma
// das filiais, mantida aqui como CACHE e reconciliada toda madrugada
// (estoque_espelho_reconcilia_cron.js).
//
// Como o espelho é mantido (desempenho: venda gera baixa a todo minuto):
//   - entrada / estorno / baixa / correcao: soma a DIFERENÇA no espelho — exceto se o
//     movimento for ABSORVIDO pelo último inventário da filial (dia <= dia da âncora),
//     quando não muda nada. Uma consulta indexada, sem reler o histórico.
//   - ajuste (inventário ou legado): re-deriva o item inteiro (raro: 1x por mês/filial).
//   - edição de movimento: re-deriva o item (e o item anterior, se trocou de item).
//   - exclusão: ajuste re-deriva; demais revertem a diferença (se não absorvidos).
//
// O que deixou de existir (era o defeito medido em 14/12):
//   - o ajuste gravava no espelho GLOBAL o saldo de UMA filial;
//   - o delete de ajuste "revertia" somando a quantidade, como se fosse relativo;
//   - saldo_resultante era sobrescrito com o espelho global em todo movimento.
//     Agora só o ajuste carrega saldo_resultante (é a entrada dele); nos demais o
//     saldo por filial é calculado pela rota /estoque/saldo (cadeia do Kardex).
// Toda escrita aqui é interna (hooks não passam pelo gate HTTP de skus_estoque_gate).
// ============================================================================

onRecordAfterCreateSuccess((e) => {
  try {
    const r = e.record
    if (!r) return
    const itemTipo = r.getString('item_tipo')
    const itemId = itemTipo === 'produto' ? r.getString('item_produto') : r.getString('item_sku')
    if (!itemId || (itemTipo !== 'sku' && itemTipo !== 'produto')) return
    const col = itemTipo === 'produto' ? 'produtos' : 'skus'
    const campo = itemTipo === 'produto' ? 'item_produto' : 'item_sku'

    let item = null
    try {
      item = $app.findRecordById(col, itemId)
    } catch (_) {
      console.warn('[espelho] item não encontrado ' + itemTipo + ':' + itemId)
      return
    }
    if (itemTipo === 'sku' && !item.getBool('conta_estoque')) {
      console.log('[saldo_nao_calculado] item="sku:' + itemId + '" motivo="sku sem conta_estoque"')
      return
    }

    const tipo = r.getString('tipo')

    if (tipo === 'ajuste') {
      // Re-deriva o item inteiro pelo filme (régua do corte).
      const movs = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        campo + ' = {:i}',
        'data,created,id',
        0,
        0,
        { i: itemId },
      )
      const st = {}
      for (let k = 0; k < movs.length; k++) {
        const m = movs[k]
        const f = m.getString('filial') || 'sem_filial'
        if (!st[f]) st[f] = { s: 0, a: '' }
        const t = m.getString('tipo')
        const o = m.getString('origem')
        const q = Number(m.get('quantidade')) || 0
        const d = String(m.getString('data') || '').slice(0, 10)
        const sr = m.get('saldo_resultante')
        const temSr = sr !== null && sr !== undefined && sr !== ''
        if (t === 'ajuste' && o === 'inventario') {
          st[f].s = temSr ? Number(sr) || 0 : 0
          st[f].a = d
          continue
        }
        if (st[f].a && d && d <= st[f].a) continue
        if (t === 'entrada' || t === 'estorno' || t === 'correcao') st[f].s += q
        else if (t === 'baixa') st[f].s -= q
        else if (t === 'ajuste') st[f].s = temSr ? Number(sr) || 0 : st[f].s - q
      }
      let soma = 0
      for (const f in st) soma += st[f].s
      soma = Math.round(soma * 1000000) / 1000000
      const antes = Number(item.get('estoque_atual')) || 0
      if (Math.abs(antes - soma) > 0.000001) {
        item.set('estoque_atual', soma)
        $app.save(item)
      }
      console.log(
        '[espelho] ajuste ' +
          r.id +
          ' ' +
          itemTipo +
          ':' +
          itemId +
          ' re-derivado ' +
          antes +
          ' -> ' +
          soma,
      )
      return
    }

    let sinal = 0
    if (tipo === 'entrada' || tipo === 'estorno' || tipo === 'correcao') sinal = 1
    else if (tipo === 'baixa') sinal = -1
    else return

    // Absorvido pelo último inventário da filial?
    const filial = r.getString('filial')
    const dia = String(r.getString('data') || '').slice(0, 10)
    if (filial && dia) {
      try {
        const anc = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          campo + ' = {:i} && filial = {:f} && tipo = "ajuste" && origem = "inventario"',
          '-data,-created',
          1,
          0,
          { i: itemId, f: filial },
        )
        if (anc && anc.length > 0) {
          const diaAnc = String(anc[0].getString('data') || '').slice(0, 10)
          if (diaAnc && dia <= diaAnc) {
            console.log(
              '[espelho] movimento ' +
                r.id +
                ' absorvido pelo inventário de ' +
                diaAnc +
                ' (' +
                itemTipo +
                ':' +
                itemId +
                ', filial ' +
                filial +
                ')',
            )
            return
          }
        }
      } catch (_) {}
    }

    const q = Number(r.get('quantidade')) || 0
    const antes = Number(item.get('estoque_atual')) || 0
    const novo = Math.round((antes + sinal * q) * 1000000) / 1000000
    item.set('estoque_atual', novo)
    $app.save(item)
  } catch (err) {
    console.error('[espelho after_create] erro inesperado:', err)
  } finally {
    e.next()
  }
}, 'movimentacoes_estoque')

onRecordAfterUpdateSuccess((e) => {
  try {
    const r = e.record
    if (!r) return
    let o = null
    try {
      o = r.original()
    } catch (_) {
      o = null
    }
    const campos = [
      'tipo',
      'origem',
      'quantidade',
      'data',
      'filial',
      'item_tipo',
      'item_sku',
      'item_produto',
      'saldo_resultante',
    ]
    let mudou = !o
    if (o) {
      for (let c = 0; c < campos.length; c++) {
        if (String(o.get(campos[c])) !== String(r.get(campos[c]))) {
          mudou = true
          break
        }
      }
    }
    if (!mudou) return

    const alvos = []
    const add = (rec) => {
      if (!rec) return
      const t = rec.getString('item_tipo')
      const id = t === 'produto' ? rec.getString('item_produto') : rec.getString('item_sku')
      if (!id || (t !== 'sku' && t !== 'produto')) return
      for (let a = 0; a < alvos.length; a++) if (alvos[a].t === t && alvos[a].id === id) return
      alvos.push({ t: t, id: id })
    }
    add(r)
    add(o)

    for (let a = 0; a < alvos.length; a++) {
      const t = alvos[a].t
      const id = alvos[a].id
      const col = t === 'produto' ? 'produtos' : 'skus'
      const campo = t === 'produto' ? 'item_produto' : 'item_sku'
      let item = null
      try {
        item = $app.findRecordById(col, id)
      } catch (_) {
        continue
      }
      if (t === 'sku' && !item.getBool('conta_estoque')) continue
      const movs = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        campo + ' = {:i}',
        'data,created,id',
        0,
        0,
        { i: id },
      )
      const st = {}
      for (let k = 0; k < movs.length; k++) {
        const m = movs[k]
        const f = m.getString('filial') || 'sem_filial'
        if (!st[f]) st[f] = { s: 0, a: '' }
        const tp = m.getString('tipo')
        const og = m.getString('origem')
        const q = Number(m.get('quantidade')) || 0
        const d = String(m.getString('data') || '').slice(0, 10)
        const sr = m.get('saldo_resultante')
        const temSr = sr !== null && sr !== undefined && sr !== ''
        if (tp === 'ajuste' && og === 'inventario') {
          st[f].s = temSr ? Number(sr) || 0 : 0
          st[f].a = d
          continue
        }
        if (st[f].a && d && d <= st[f].a) continue
        if (tp === 'entrada' || tp === 'estorno' || tp === 'correcao') st[f].s += q
        else if (tp === 'baixa') st[f].s -= q
        else if (tp === 'ajuste') st[f].s = temSr ? Number(sr) || 0 : st[f].s - q
      }
      let soma = 0
      for (const f in st) soma += st[f].s
      soma = Math.round(soma * 1000000) / 1000000
      const antes = Number(item.get('estoque_atual')) || 0
      if (Math.abs(antes - soma) > 0.000001) {
        item.set('estoque_atual', soma)
        $app.save(item)
        console.log(
          '[espelho] edição ' + r.id + ' re-derivou ' + t + ':' + id + ' ' + antes + ' -> ' + soma,
        )
      }
    }
  } catch (err) {
    console.error('[espelho after_update] erro inesperado:', err)
  } finally {
    e.next()
  }
}, 'movimentacoes_estoque')

onRecordAfterDeleteSuccess((e) => {
  try {
    const r = e.record
    if (!r) return
    const itemTipo = r.getString('item_tipo')
    const itemId = itemTipo === 'produto' ? r.getString('item_produto') : r.getString('item_sku')
    if (!itemId || (itemTipo !== 'sku' && itemTipo !== 'produto')) return
    const col = itemTipo === 'produto' ? 'produtos' : 'skus'
    const campo = itemTipo === 'produto' ? 'item_produto' : 'item_sku'

    let item = null
    try {
      item = $app.findRecordById(col, itemId)
    } catch (_) {
      return
    }
    if (itemTipo === 'sku' && !item.getBool('conta_estoque')) return

    const tipo = r.getString('tipo')

    if (tipo === 'ajuste') {
      // O registro já saiu do filme: re-derivar o item reflete a exclusão.
      const movs = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        campo + ' = {:i}',
        'data,created,id',
        0,
        0,
        { i: itemId },
      )
      const st = {}
      for (let k = 0; k < movs.length; k++) {
        const m = movs[k]
        const f = m.getString('filial') || 'sem_filial'
        if (!st[f]) st[f] = { s: 0, a: '' }
        const t = m.getString('tipo')
        const o = m.getString('origem')
        const q = Number(m.get('quantidade')) || 0
        const d = String(m.getString('data') || '').slice(0, 10)
        const sr = m.get('saldo_resultante')
        const temSr = sr !== null && sr !== undefined && sr !== ''
        if (t === 'ajuste' && o === 'inventario') {
          st[f].s = temSr ? Number(sr) || 0 : 0
          st[f].a = d
          continue
        }
        if (st[f].a && d && d <= st[f].a) continue
        if (t === 'entrada' || t === 'estorno' || t === 'correcao') st[f].s += q
        else if (t === 'baixa') st[f].s -= q
        else if (t === 'ajuste') st[f].s = temSr ? Number(sr) || 0 : st[f].s - q
      }
      let soma = 0
      for (const f in st) soma += st[f].s
      soma = Math.round(soma * 1000000) / 1000000
      const antes = Number(item.get('estoque_atual')) || 0
      if (Math.abs(antes - soma) > 0.000001) {
        item.set('estoque_atual', soma)
        $app.save(item)
      }
      console.log('[espelho] exclusão de ajuste ' + r.id + ' re-derivou ' + antes + ' -> ' + soma)
      return
    }

    let sinal = 0
    if (tipo === 'entrada' || tipo === 'estorno' || tipo === 'correcao') sinal = -1
    else if (tipo === 'baixa') sinal = 1
    else return

    const filial = r.getString('filial')
    const dia = String(r.getString('data') || '').slice(0, 10)
    if (filial && dia) {
      try {
        const anc = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          campo + ' = {:i} && filial = {:f} && tipo = "ajuste" && origem = "inventario"',
          '-data,-created',
          1,
          0,
          { i: itemId, f: filial },
        )
        if (anc && anc.length > 0) {
          const diaAnc = String(anc[0].getString('data') || '').slice(0, 10)
          if (diaAnc && dia <= diaAnc) return // estava absorvido: não movia o saldo
        }
      } catch (_) {}
    }

    const q = Number(r.get('quantidade')) || 0
    const antes = Number(item.get('estoque_atual')) || 0
    const novo = Math.round((antes + sinal * q) * 1000000) / 1000000
    item.set('estoque_atual', novo)
    $app.save(item)
  } catch (err) {
    console.error('[espelho after_delete] erro inesperado:', err)
  } finally {
    e.next()
  }
}, 'movimentacoes_estoque')

// Diagnóstico / Verificação de integridade de movimentações e simulação da nova regra
// ============================================================================
// DESATIVADO (15/11/2026) — MESMA CAUSA do bug do custo médio (13/11).
//
// Este bloco rodava no CARREGAMENTO do arquivo (top-level, fora de qualquer
// handler). Ele fazia `findRecordsByFilter` varrendo até 1.000 movimentações
// de estoque e imprimia simulações — tudo isso ANTES do JSVM chegar ao último
// handler registrado do arquivo, que é o `onRecordAfterDeleteSuccess`.
//
// EFEITO MEDIDO: apagar uma movimentação NÃO revertia `estoque_atual`.
// Provei zerando o saldo do SKU Ovo (cod 3013906): criei uma baixa de 6,75,
// apaguei, e o saldo continuou 6,75 — só voltou a zero quando recriei a baixa.
//
// NÃO APAGAR o bloco: ele é referência de diagnóstico. `if (false)` mantém o
// código inerte e o handler registra.
// ============================================================================
if (false) {
  // Simulação pura da nova regra de quantidade (sem persistência)
  var simularRegraQtd = function (pesoTotal, qtd, fatorConversao) {
    var pTotal = Number(pesoTotal) || 0
    var q = Number(qtd) || 0
    var fc = Number(fatorConversao) || 0

    var regraAntiga = pTotal > 0 ? pTotal : q > 0 ? q : 1
    var regraNova = 1
    if (fc > 0 && q > 0) {
      regraNova = Math.round(q * fc * 1000000) / 1000000
    } else if (q > 0) {
      regraNova = q
    } else {
      regraNova = 1
    }
    return { antiga: regraAntiga, nova: regraNova }
  }

  var c1 = simularRegraQtd(20000, 1, 1)
  console.log(
    '[regra_quantidade] simulacao caso_1: peso_total=20000, qtd=1, fator=1 -> nova_regra=' +
      c1.nova +
      ' (antiga=' +
      c1.antiga +
      ')',
  )

  var c2 = simularRegraQtd(0, 3, 0)
  console.log(
    '[regra_quantidade] simulacao caso_2: peso_total=0, qtd=3, fator=0 -> nova_regra=' +
      c2.nova +
      ' (antiga=' +
      c2.antiga +
      ')',
  )

  // Levantamento de movimentos suspeitos existentes (apenas contagem, read-only)
  var totalSuspeitos = 0
  try {
    var rowsSuspeitas = $app.findRecordsByFilter(
      'movimentacoes_estoque',
      'origem = "nfe" && (saldo_resultante = 0 || quantidade > 1000)',
      '',
      1000,
      0,
    )
    totalSuspeitos = rowsSuspeitas ? rowsSuspeitas.length : 0
  } catch (errCountSuspeito) {
    console.warn('[movimento_suspeito] Erro ao consultar movimentos suspeitos:', errCountSuspeito)
  }

  console.log(
    '[movimento_suspeito] Total de movimentações de estoque existentes com origem="nfe" e (saldo_resultante = 0 ou quantidade > 1000): ' +
      totalSuspeitos,
  )
}
