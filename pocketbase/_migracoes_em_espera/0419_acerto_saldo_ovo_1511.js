// 0419_acerto_saldo_ovo_1511.js
//
// Recalcula `estoque_atual` do SKU Ovo (codigo 3013906) a partir das
// movimentações REAIS que existem para ele.
//
// MOTIVO: durante a prova do handler de delete (15/11) o saldo passou por
// estados intermediários enquanto o hook ainda não revertia corretamente.
// Resultado: o SKU ficou com estoque_atual = 126,75 e a soma das movimentações
// é 120,00 (uma única entrada, NF 147194). Este acerto alinha os dois.
//
// IDEMPOTENTE: recalcula a partir das movimentações, então rodar 2× dá o mesmo
// resultado. Não toca em nenhum outro SKU.
migrate((app) => {
  const CODIGO = 3013906
  const SKU_ID_ESPERADO = 'u39p2054t8vzrop'

  let sku
  try {
    sku = app.findFirstRecordByData('skus', 'codigo', CODIGO)
  } catch (_) {
    sku = null
  }
  if (!sku) {
    console.log('[0419] SKU Ovo (3013906) nao encontrado — nada a fazer')
    return
  }
  if (String(sku.id) !== SKU_ID_ESPERADO) {
    console.log(
      '[0419] SKU com codigo 3013906 tem id diferente do esperado (' +
        sku.id +
        '). Abortando para nao mexer no item errado.',
    )
    return
  }

  const antes = Number(sku.get('estoque_atual')) || 0

  // Soma assinada das movimentações reais
  let movs = []
  try {
    movs = app.findRecordsByFilter('movimentacoes_estoque', 'item_sku = {:s}', '', 2000, 0, {
      s: sku.id,
    })
  } catch (_) {
    movs = []
  }

  let saldo = 0
  for (let i = 0; i < movs.length; i++) {
    const m = movs[i]
    const q = Number(m.get('quantidade')) || 0
    const t = String(m.get('tipo') || '')
    if (t === 'entrada' || t === 'estorno') saldo += q
    else saldo -= q
  }
  saldo = Math.round(saldo * 1000000) / 1000000

  if (Math.abs(saldo - antes) < 0.000001) {
    console.log('[0419] saldo ja estava correto (' + antes + ') — nada a fazer')
    return
  }

  sku.set('estoque_atual', saldo)
  app.save(sku)
  console.log(
    '[0419] Ovo 3013906: estoque_atual ' +
      antes +
      ' -> ' +
      saldo +
      ' (' +
      movs.length +
      ' movimentacao(oes))',
  )
})
