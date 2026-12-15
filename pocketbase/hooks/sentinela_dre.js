// SENTINELA DRE — verifica invariantes da Receita Bruta por (filial, dia)
// E1: Σ lancamentos de receita do dia = Σ vendas bruto do dia (valor+di+dl, sem Desconto/Cortesia)
// E2: sem duplicados — por (np, conta, dia) só 1 lanc ativo
// Auth: ?token= (segredo SENTINELA_DRE_TOKEN). Body: {dia?, de?, ate?} — default D-1
routerAdd('POST', '/backend/v1/sentinela/dre', (e) => {
  const token = e.request.url.query().get('token')
  if (token !== $secrets.get('SENTINELA_DRE_TOKEN')) {
    return e.json(401, { error: 'Token invalido' })
  }
  let body = {}
  try {
    body = e.requestInfo().body
  } catch (errB) {
    body = {}
  }
  const hoje = new Date()
  hoje.setUTCDate(hoje.getUTCDate() - 1)
  const d1 = hoje.toISOString().slice(0, 10)
  const de = (body && body.de) || d1
  const ate = (body && body.ate) || de
  const contasRec = ['1000012', '1000005', '1000004', '1000007', '1000002', '1000003', '1000010']
  const contasByCodigo = {}
  try {
    const recs = $app.findRecordsByFilter('plano_contas_itens', 'codigo != ""', '', 2000, 0)
    for (const r of recs) contasByCodigo[String(r.get('codigo'))] = r.id
  } catch (errC) {
    return e.json(500, { error: 'falha ao ler plano_contas_itens — ' + String(errC) })
  }
  const idsRec = contasRec.map((c) => contasByCodigo[c]).filter(Boolean)
  const nomesFilial = {}
  try {
    const fis = $app.findRecordsByFilter('filiais', '', '', 100, 0)
    for (const f of fis) nomesFilial[f.id] = String(f.get('nome') || f.id)
  } catch (errF2) {}
  const res = { de: de, ate: ate, dias: [], alertas: [] }
  // varredura de lancamentos de receita no período
  // filtro de data NO SQL (lição 08/11: sem ele a varredura pagina a história inteira
  // e o guard de 100 páginas corta os dias recentes — 21/10 via só R$ 4.471,58 de 7.341,74)
  const ateMais1L = new Date(ate + 'T00:00:00Z')
  ateMais1L.setUTCDate(ateMais1L.getUTCDate() + 1)
  const ate1L = ateMais1L.toISOString().slice(0, 10)
  const filt =
    "ativo = true && (lote_id ~ 'vendas-granular-' || lote_id ~ 'assinada-vendas-' || lote_id ~ 'banco-vendas-') && data_competencia >= {:de} && data_competencia < {:ate1}"
  let page = 1
  const lancs = []
  while (true) {
    let rows = []
    try {
      rows = $app.findRecordsByFilter('lancamentos', filt, 'created', 500, (page - 1) * 500, {
        de: de,
        ate1: ate1L,
      })
    } catch (errF) {
      break
    }
    if (!rows.length) break
    for (const r of rows) {
      const conta = String(r.get('conta') || '')
      if (!idsRec.includes(conta)) continue
      const dc = String(r.get('data_competencia') || '').slice(0, 10)
      if (dc < de || dc > ate) continue
      lancs.push({
        doc: String(r.get('documento') || ''),
        conta: conta,
        dc: dc,
        filial: String(r.get('filial') || ''),
        valor: Math.round(Number(r.get('valor') || 0) * 100) / 100,
      })
    }
    page++
    if (page > 100) break // guard
  }
  // E1: Σ receita por (filial, dia) vs Σ vendas bruto
  const porDiaF = {}
  for (const l of lancs) {
    const k = l.dc + '|' + (nomesFilial[l.filial] || l.filial)
    porDiaF[k] = (porDiaF[k] || 0) + l.valor
  }
  // vendas bruto por (dia, filial) — filtro por STRING (lição 07/11: data é datetime,
  // 'data <= ate' exclui o dia; usar de <= data < ate+1)
  const ateMais1 = new Date(ate + 'T00:00:00Z')
  ateMais1.setUTCDate(ateMais1.getUTCDate() + 1)
  const ate1 = ateMais1.toISOString().slice(0, 10)
  let pageV = 1
  const vendasBy = {}
  while (true) {
    let rowsV = []
    try {
      rowsV = $app.findRecordsByFilter(
        'vendas',
        'data >= {:de} && data < {:ate1}',
        'id',
        500,
        (pageV - 1) * 500,
        { de: de, ate1: ate1 },
      )
    } catch (errV) {
      break
    }
    if (!rowsV.length) break
    for (const v of rowsV) {
      const mod = String(v.get('modalidade') || '')
      if (mod === 'Desconto' || mod === 'Cortesia') continue
      const d = String(v.get('data') || '').slice(0, 10)
      const f = String(v.get('filial') || '')
      const b =
        Math.round(
          (Number(v.get('valor') || 0) +
            Number(v.get('desconto_ifood') || 0) +
            Number(v.get('desconto_loja') || 0)) *
            100,
        ) / 100
      vendasBy[d + '|' + (nomesFilial[f] || f)] =
        (vendasBy[d + '|' + (nomesFilial[f] || f)] || 0) + b
    }
    pageV++
    if (pageV > 100) break
  }
  const diasSet = new Set(
    Object.keys(porDiaF)
      .map(function (k) {
        return k.split('|')[0]
      })
      .concat(
        Object.keys(vendasBy).map(function (k) {
          return k.split('|')[0]
        }),
      ),
  )
  const diasSorted = Array.from(diasSet).sort()
  for (const d of diasSorted) {
    for (const f in nomesFilial) {
      const k = d + '|' + nomesFilial[f]
      const lanc = Math.round((porDiaF[k] || 0) * 100) / 100
      const vend = Math.round((vendasBy[k] || 0) * 100) / 100
      const dif = Math.round((lanc - vend) * 100) / 100
      if (Math.abs(dif) > 1.0) {
        // tolerância R$ 1,00
        res.dias.push({ dia: d, filial: nomesFilial[f], lanc: lanc, vendas: vend, dif: dif })
        res.alertas.push(
          nomesFilial[f] +
            ' ' +
            d +
            ': receita R$ ' +
            lanc.toFixed(2) +
            ' vs vendas R$ ' +
            vend.toFixed(2) +
            ' (Δ R$ ' +
            dif.toFixed(2) +
            ')',
        )
      }
    }
  }
  // E2: duplicados por (np, conta, dia)
  const porNp = {}
  for (const l of lancs) {
    if (!l.doc) continue
    const k = l.doc + '|' + l.conta + '|' + l.dc
    porNp[k] = (porNp[k] || 0) + 1
  }
  const dups = []
  for (const k in porNp) {
    if (porNp[k] > 1) dups.push(k + ' ×' + porNp[k])
  }
  if (dups.length)
    res.alertas.push(
      'duplicados (np+conta+dia): ' + dups.length + ' — ' + dups.slice(0, 5).join(' · '),
    )
  return e.json(200, res)
})
