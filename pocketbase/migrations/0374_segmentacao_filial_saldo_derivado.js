/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0374: Segmentação por filial — saldo derivado do filme + realinhamento do espelho.
 *
 * Demanda do Fábio (04/11): "cada filial tem seu estoque e deve ser segmentado sempre".
 * Decisão 1 do debate (02/11): estoque_atual DERIVADO do filme.
 *
 * O que esta mig faz (one-shot, idempotente):
 * 1. Regra CERBERO no Hades: "Saldo de estoque é derivado do filme, por filial".
 * 2. REALINHA o espelho global (skus.estoque_atual / produtos.estoque_atual) = soma dos
 *    saldos por filial derivados do filme (soma sinalizada; ajuste = reposicionamento
 *    pelo saldo_resultante). Corrige as 34/40 divergências medidas em 04/11
 *    (ex.: Margherita global −78,409 vs filme −83,91).
 *    Snapshot preventivo em snapshot_recalculo_estoque (mesma coleção dos reparos do Frank).
 * 3. NÃO cria campo novo nem coleção nova — a segmentação por filial é derivada on-demand
 *    pela rota GET /backend/v1/estoque/saldo (estoque_saldo_endpoint.js) e pelo Kardex.
 */

migrate(
  (app) => {
    const MIG = '[0374_segmentacao_filial]'

    // =======================================================================
    // STEP 1 — Regra CERBERO
    // =======================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Saldo de estoque é derivado do filme, por filial'
    const textoRegra =
      'DADO qualquer leitura de saldo de estoque (Kardex, fechamento, posição histórica), QUANDO o saldo é exibido ou consolidado, ENTÃO o valor é derivado do filme movimentacoes_estoque por (item, filial) com soma sinalizada (entrada/estorno soma, baixa subtrai, ajuste reposiciona pelo saldo_resultante); o espelho estoque_atual do item é a SOMA dos saldos por filial e nunca é escrito incrementalmente como autoridade; nenhum card ou relatório soma filiais diferentes sem identificar a quebra.'
    const versaoOrigem = 'v0.0.1647'

    let regra = null
    try {
      regra = app.findFirstRecordByFilter(regrasCol, 'modulo = {:m} && titulo = {:t}', {
        m: moduloRegra,
        t: tituloRegra,
      })
    } catch (_) {
      regra = null
    }
    if (!regra) {
      regra = new Record(regrasCol)
      regra.set('modulo', moduloRegra)
      regra.set('titulo', tituloRegra)
      regra.set('filial', '')
    }
    regra.set('status', 'Ativa')
    regra.set('origem', versaoOrigem)
    regra.set('regra', textoRegra)
    app.save(regra)
    console.log(MIG + ' Regra CERBERO sincronizada: ' + regra.id)

    // =======================================================================
    // STEP 2 — Realinhamento do espelho global = soma dos saldos por filial
    // =======================================================================
    // Snapshot preventivo (idempotente: só na 1ª execução)
    let jaTemSnapshot = false
    try {
      const existentes = app.findRecordsByFilter(
        'snapshot_recalculo_estoque',
        "tipo_registro = 'realinhamento_espelho' && motivo ~ '0374'",
        '',
        1,
        0,
      )
      jaTemSnapshot = existentes && existentes.length > 0
    } catch (_) {
      jaTemSnapshot = false
    }

    function derivarSaldoPorItem(campoItem, itemId) {
      const movs = app.findRecordsByFilter(
        'movimentacoes_estoque',
        campoItem + ' = {:item}',
        'data,created',
        0,
        0,
        { item: itemId },
      )
      const porFilial = {}
      for (let i = 0; i < movs.length; i++) {
        const m = movs[i]
        const tipo = String(m.getString('tipo') || '').trim()
        const qtd = Number(m.get('quantidade')) || 0
        const fil = String(m.getString('filial') || 'sem_filial')
        const sRes = m.get('saldo_resultante')
        if (!porFilial[fil]) porFilial[fil] = 0
        if (tipo === 'entrada' || tipo === 'estorno') porFilial[fil] += qtd
        else if (tipo === 'baixa') porFilial[fil] -= qtd
        else if (tipo === 'ajuste') {
          if (sRes !== null && sRes !== undefined && sRes !== '') porFilial[fil] = Number(sRes) || 0
          else porFilial[fil] -= qtd
        }
      }
      let total = 0
      for (const f in porFilial) total += porFilial[f]
      return { total: Math.round(total * 1000) / 1000, porFilial: porFilial }
    }

    let skusCorrigidos = 0
    let produtosCorrigidos = 0
    let skusOk = 0
    let produtosOk = 0
    let snapshots = 0
    // Idempotência estrutural: na 2ª execução o espelho já está alinhado → nada a corrigir,
    // e o snapshot não é regravado (jaTemSnapshot). A regra CERBERO é upsert idempotente.

    // SKUs com conta_estoque
    const skus = app.findRecordsByFilter('skus', 'conta_estoque = true', '', 0, 0)
    for (let s = 0; s < skus.length; s++) {
      const sku = skus[s]
      const r = derivarSaldoPorItem('item_sku', sku.id)
      const atual = Number(sku.get('estoque_atual')) || 0
      if (Math.abs(atual - r.total) > 0.001) {
        if (!jaTemSnapshot) {
          try {
            const snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
            const snap = new Record(snapCol)
            snap.set('item_id', sku.id)
            snap.set('item_tipo', 'sku')
            snap.set('item_nome', sku.getString('item') || '')
            snap.set('tipo_registro', 'realinhamento_espelho')
            snap.set('estoque_atual_anterior', atual)
            snap.set(
              'motivo',
              '0374 segmentacao filial — espelho global realinhado à soma do filme',
            )
            snap.set(
              'dados_completos',
              JSON.stringify({
                id: sku.id,
                nome: sku.getString('item') || '',
                estoque_atual: atual,
                updated: sku.getString('updated') || '',
              }),
            )
            app.save(snap)
            snapshots++
          } catch (errSnap) {
            console.warn(MIG + ' aviso snapshot sku ' + sku.id + ':', errSnap)
          }
        }
        sku.set('estoque_atual', r.total)
        app.save(sku)
        skusCorrigidos++
        console.log(
          MIG +
            ' sku realinhado: ' +
            (sku.getString('item') || sku.id) +
            ' global ' +
            atual +
            ' → ' +
            r.total,
        )
      } else {
        skusOk++
      }
    }

    // Produtos (todos os tipos — o espelho só era mantido p/ Revenda; agora alinha todos)
    const produtos = app.findRecordsByFilter('produtos', '', '', 0, 0)
    for (let p = 0; p < produtos.length; p++) {
      const prod = produtos[p]
      const r = derivarSaldoPorItem('item_produto', prod.id)
      const atual = Number(prod.get('estoque_atual')) || 0
      if (Math.abs(atual - r.total) > 0.001) {
        if (!jaTemSnapshot) {
          try {
            const snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
            const snap = new Record(snapCol)
            snap.set('item_id', prod.id)
            snap.set('item_tipo', 'produto')
            snap.set('item_nome', prod.getString('nome') || '')
            snap.set('tipo_registro', 'realinhamento_espelho')
            snap.set('estoque_atual_anterior', atual)
            snap.set(
              'motivo',
              '0374 segmentacao filial — espelho global realinhado à soma do filme',
            )
            snap.set(
              'dados_completos',
              JSON.stringify({
                id: prod.id,
                nome: prod.getString('nome') || '',
                estoque_atual: atual,
                updated: prod.getString('updated') || '',
              }),
            )
            app.save(snap)
            snapshots++
          } catch (errSnap) {
            console.warn(MIG + ' aviso snapshot produto ' + prod.id + ':', errSnap)
          }
        }
        prod.set('estoque_atual', r.total)
        app.save(prod)
        produtosCorrigidos++
        console.log(
          MIG +
            ' produto realinhado: ' +
            (prod.getString('nome') || prod.id) +
            ' global ' +
            atual +
            ' → ' +
            r.total,
        )
      } else {
        produtosOk++
      }
    }

    console.log(
      MIG +
        ' concluído: skus corrigidos=' +
        skusCorrigidos +
        ' ok=' +
        skusOk +
        ' | produtos corrigidos=' +
        produtosCorrigidos +
        ' ok=' +
        produtosOk +
        ' | snapshots=' +
        snapshots +
        ' (jaTemSnapshot=' +
        jaTemSnapshot +
        ')',
    )
  },
  (app) => {
    console.log(
      '[0374_segmentacao_filial] reversão: regra removida; espelhos NÃO são revertidos (dados reais).',
    )
    try {
      const regra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Estoque" && titulo = "Saldo de estoque é derivado do filme, por filial"',
      )
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
