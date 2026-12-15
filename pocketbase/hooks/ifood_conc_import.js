// Server-side route: POST /backend/v1/ifood/conc-import
//
// IMPORTADOR DO RELATÓRIO DE CONCILIAÇÃO DO iFOOD -> coleção `ifood_conc`.
//
// É a SEGUNDA fonte da régua. O relatório de pedidos não tem 6 dos 10 eventos
// que o iFood cobra: mensalidade, anúncios, reembolsos, ressarcimentos e
// cancelamentos só existem aqui.
//
// REGRA CONTÁBIL (resolvida linha a linha no import — auditável):
//   Comissão do iFood + pedido ENTREGA      -> 2101110 (exclusividade)
//   Comissão do iFood + pedido PARA RETIRAR -> 2101114 (retirada)
//   Taxa de transação                       -> 2101113 (pagamento online)
//   Taxa de conveniência parcelado          -> 2101113
//   Mensalidade                             -> 2101115
//   pacote de anúncios (Ocorrência)         -> 4900024 (era 2101117, desativada
//                                              na mig 0381 — de-para aplicado)
//   Solicitação/Cobrança Sob Demanda        -> 2101118
//   Promoção custeada pela loja (+delivery) -> 2101116
//   Promoção custeada pelo iFood            -> SUBSIDIO_IFOOD (fora do DRE)
//   Taxa de serviço cobrada do cliente      -> RETENCAO_CLIENTE (não é custo)
//   Reembolso / Reembolso subsídio / Ressarcimento / Cancelamentos -> 1000012
//   Entrada Financeira                      -> '' (lado caixa, não gera lançamento)
//
// ATENÇÃO: `responsavel_transacao = LOJA` NÃO é retirada — marca os pedidos
// pagos FORA do marketplace (63 na SD em out/26). Quem decide 2101110 x 2101114
// é o `tipo_entrega` do PEDIDO, provado Δ0,00 contra o resumo financeiro.
//
// Idempotência: por CONTAGEM de ocorrências do `linha_hash` (linhas idênticas
// legítimas existem). Reimportar o mesmo arquivo é no-op. NUNCA deleta.

routerAdd('POST', '/backend/v1/ifood/conc-import', (e) => {
  function readVal(map, wantKey) {
    if (!map) return ''
    for (const k in map) {
      if (String(k).toLowerCase() === wantKey) {
        const v = map[k]
        if (v === null || v === undefined) return ''
        if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
        return String(v)
      }
    }
    return ''
  }

  const token =
    readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
  let expected = ''
  try {
    expected = $secrets.get('IFOOD_PEDIDOS_TOKEN') || ''
  } catch (errS) {
    expected = ''
  }
  const authRecord = e.requestInfo().auth
  if (!authRecord && (!expected || token !== expected)) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const csvB64 = String(body.csv_base64 || '')
  const arquivo = String(body.arquivo || 'relatorio-conciliacao')
  if (!csvB64) return e.json(400, { error: 'csv_base64 obrigatório' })

  let txt = ''
  try {
    txt = decodeURIComponent(escape(atob(csvB64)))
  } catch (errD) {
    return e.json(400, { error: 'csv_base64 inválido - ' + String(errD) })
  }
  if (txt.charCodeAt(0) === 0xfeff) txt = txt.substring(1)

  function parseDelim(text, delim) {
    const rows = []
    let row = []
    let field = ''
    let inQuotes = false
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"'
            i++
          } else {
            inQuotes = false
          }
        } else {
          field += ch
        }
      } else if (ch === '"') {
        inQuotes = true
      } else if (ch === delim) {
        row.push(field)
        field = ''
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++
        row.push(field)
        field = ''
        if (row.length > 1 || (row.length === 1 && row[0] !== '')) rows.push(row)
        row = []
      } else {
        field += ch
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field)
      if (row.length > 1) rows.push(row)
    }
    return rows
  }

  const firstLine = txt.split(/\r?\n/)[0] || ''
  const nTab = (firstLine.match(/\t/g) || []).length
  const nSemi = (firstLine.match(/;/g) || []).length
  const nComma = (firstLine.match(/,/g) || []).length
  let delim = ','
  if (nTab > nComma && nTab > nSemi) delim = '\t'
  else if (nSemi > nComma) delim = ';'

  const linhas = parseDelim(txt, delim)
  if (linhas.length < 2) return e.json(400, { error: 'arquivo sem dados' })

  function normHeader(s) {
    return String(s || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ')
  }
  const header = linhas[0].map(normHeader)
  function idxOf(nome) {
    for (let i = 0; i < header.length; i++) if (header[i] === nome) return i
    return -1
  }

  const IX = {
    comp: idxOf('COMPETENCIA'),
    fato: idxOf('FATO_GERADOR'),
    tipo: idxOf('TIPO_LANCAMENTO'),
    desc: idxOf('DESCRICAO_LANCAMENTO'),
    valor: idxOf('VALOR'),
    base: idxOf('BASE_CALCULO'),
    pct: idxOf('PERCENTUAL_TAXA'),
    guid: idxOf('PEDIDO_ASSOCIADO_IFOOD'),
    curto: idxOf('PEDIDO_ASSOCIADO_IFOOD_CURTO'),
    motivo: idxOf('MOTIVO_CANCELAMENTO'),
    dPed: idxOf('DATA_CRIACAO_PEDIDO_ASSOCIADO'),
    dRep: idxOf('DATA_REPASSE_ESPERADA'),
    vTx: idxOf('VALOR_TRANSACAO'),
    loja: idxOf('LOJA_ID_CURTO'),
    cnpj: idxOf('CNPJ'),
    cesta: idxOf('VALOR_CESTA_FINAL'),
    resp: idxOf('RESPONSAVEL_TRANSACAO'),
    imp: idxOf('IMPACTO_NO_REPASSE'),
    metodo: idxOf('METODO_PAGAMENTO'),
    bandeira: idxOf('BANDEIRA_PAGAMENTO'),
    saldo: idxOf('ID_SALDO'),
  }
  if (IX.fato < 0 || IX.tipo < 0 || IX.valor < 0) {
    return e.json(400, {
      error: 'colunas obrigatórias ausentes (fato_gerador / tipo_lancamento / valor)',
      header: header.join(' | ').substring(0, 600),
    })
  }

  // ---- âncora loja -> filial por CNPJ (nunca por nome) ----
  const LOJA_CNPJ = {
    43678: '23875111000147',
    94024: '26894096000172',
    296680: '26894096000172',
    1124814: '26894096000172',
  }
  const filialPorCnpj = {}
  try {
    const filiais = $app.findRecordsByFilter('filiais', '', '', 100, 0)
    for (let i = 0; i < filiais.length; i++) {
      const f = filiais[i]
      let cnpj = ''
      try {
        cnpj = String(f.getString('cnpj') || '').replace(/\D/g, '')
      } catch (_) {
        cnpj = ''
      }
      if (cnpj) filialPorCnpj[cnpj] = f.id
    }
  } catch (errF) {
    return e.json(500, { error: 'nao foi possivel ler filiais: ' + String(errF) })
  }

  // ---- tipo_entrega do PEDIDO (decide 2101110 x 2101114) ----
  const tipoEntregaPorGuid = {}
  try {
    const pedidos = $app.findRecordsByFilter('ifood_pedidos', 'guid != ""', '', 0, 0)
    for (let i = 0; i < pedidos.length; i++) {
      const p = pedidos[i]
      let g = ''
      let te = ''
      try {
        g = String(p.getString('guid') || '')
      } catch (_) {
        g = ''
      }
      try {
        te = String(p.getString('tipo_entrega') || '')
      } catch (_) {
        te = ''
      }
      if (g) tipoEntregaPorGuid[g] = te
    }
  } catch (errP) {
    // segue: sem o mapa, a comissão cai em 2101110 e o relatório avisa
  }

  function toNum(v) {
    if (v === null || v === undefined) return 0
    if (typeof v === 'number') return v
    let s = String(v).trim()
    if (s === '') return 0
    s = s.replace(/^R\$\s*/i, '').replace(/\s/g, '')
    if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) {
      s = s.replace(/\./g, '').replace(',', '.')
    } else if (s.indexOf(',') >= 0) {
      s = s.replace(',', '.')
    }
    const n = Number(s)
    return isNaN(n) ? 0 : n
  }

  function toData(v) {
    const s = String(v || '').trim()
    if (!s) return ''
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (m) return m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00.000Z'
    const m2 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
    if (m2) return m2[3] + '-' + m2[2] + '-' + m2[1] + ' 00:00:00.000Z'
    return ''
  }

  // ---------- REGRA CONTÁBIL: linha -> conta ----------
  function resolverConta(fato, tipo, desc, tipoEntrega) {
    const d = String(desc || '').trim()
    const t = String(tipo || '').trim()

    // Entrada Financeira = lado caixa; não gera lançamento de DRE
    if (t === 'Entrada Financeira') return ''
    // Promoção do iFood: fora do DRE (regra 4)
    if (d === 'Promoção custeada pelo iFood') return 'SUBSIDIO_IFOOD'
    // Taxa de serviço é cobrada DO CLIENTE — não é custo da loja
    if (d === 'Taxa de serviço iFood cobrada do cliente') return 'RETENCAO_CLIENTE'

    if (d === 'Comissão do iFood') {
      return String(tipoEntrega || '').toUpperCase() === 'PARA RETIRAR' ? '2101114' : '2101110'
    }
    if (d === 'Taxa de transação') return '2101113'
    // PROVADO (delta 0,00 contra o print do resumo financeiro): a conveniência
    // de parcelado NAO e custo da loja. Se entrar em 2101113 o liquido fica
    // R$ 79,46 abaixo do total do iFood.
    if (d === 'Taxa de conveniência por pagamento parcelado') return 'RETENCAO_CLIENTE'
    if (d === 'Mensalidade') return '2101115'
    // DE-PARA: 2101117 "Anuncios iFood" foi DESATIVADA em 07/11 (mig 0381);
    // o destino e 4900024 (N4 sob 4900018 Midia Paga Digital -> 4900001
    // MARKETING). Gravar a conta vigente evita que a linha nasca orfa.
    // O consolidar tambem aplica o de-para (dupla protecao para o historico
    // que ja esta na base com o codigo antigo).
    if (d.indexOf('anúncios') >= 0) return '4900024'
    if (d.indexOf('Sob Demanda') >= 0) return '2101118'
    if (d.indexOf('Promoção custeada pela loja') >= 0) return '2101116'
    // Promocao custeada pela INDUSTRIA: nao e custo da loja nem do iFood —
    // quem paga e o industriario. Fica fora do DRE (mesma familia do subsidio).
    // PROVADO: o pedido 5050 do Spazio tem +15,00 disso; mandando para 2101116
    // o total da loja fechava -914,86 em vez de -929,86 do print.
    if (d === 'Promoção custeada pela Indústria') return 'SUBSIDIO_IFOOD'
    if (d === 'Reembolso taxa de serviço iFood cobrada do cliente') return '1000012'
    if (d === 'Reembolso subsídio') return '1000012'
    if (d === 'Ressarcimento iFood') return '1000012'
    // cancelamentos (as linhas de estorno herdam a conta do evento original)
    if (String(fato || '').indexOf('Cancelamento') >= 0) return '1000012'
    return ''
  }

  const batch = 'ifood_conc_' + new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
  const col = $app.findCollectionByNameOrId('ifood_conc')

  // hash estável da linha (para dedupe por contagem)
  function hashLinha(campos) {
    const s = campos.join('|')
    let h1 = 0x811c9dc5
    let h2 = 0x01000193
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      h1 = (h1 ^ c) * 16777619
      h1 = h1 >>> 0
      h2 = (h2 + c * (i + 1)) >>> 0
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8)
  }

  let criados = 0
  let existentes = 0
  let semFilial = 0
  let semConta = 0
  const porConta = {}
  const lojasDesconhecidas = {}
  const erros = []
  const contagemPorHash = {}

  for (let i = 1; i < linhas.length; i++) {
    const row = linhas[i]
    if (!row || row.length < 4) continue
    const fato = String(row[IX.fato] || '').trim()
    const tipo = String(row[IX.tipo] || '').trim()
    const desc = String(row[IX.desc] || '').trim()
    const valor = toNum(row[IX.valor])
    if (fato === '' && tipo === '' && desc === '') continue

    const guid = String(row[IX.guid] || '').trim()
    const tipoEntrega = guid ? tipoEntregaPorGuid[guid] || '' : ''
    const conta = resolverConta(fato, tipo, desc, tipoEntrega)
    if (conta === '') semConta++

    const loja = String(row[IX.loja] || '').trim()
    const cnpj = String(row[IX.cnpj] || '').replace(/\D/g, '') || LOJA_CNPJ[loja] || ''
    const filialId = cnpj ? filialPorCnpj[cnpj] || '' : ''
    if (!filialId) {
      semFilial++
      lojasDesconhecidas[loja || '(vazio)'] = (lojasDesconhecidas[loja || '(vazio)'] || 0) + 1
      continue
    }

    const hash = hashLinha([
      String(row[IX.comp] || ''),
      fato,
      tipo,
      desc,
      String(valor),
      String(row[IX.base] || ''),
      guid,
      loja,
      String(row[IX.metodo] || ''),
      String(row[IX.saldo] || ''),
      String(row[IX.motivo] || ''),
    ])

    // dedupe por CONTAGEM de ocorrências: a n-ésima linha com o mesmo hash
    // cria o n-ésimo registro; reimportar cai no mesmo índice e é no-op.
    contagemPorHash[hash] = (contagemPorHash[hash] || 0) + 1
    const nOcorrencia = contagemPorHash[hash]
    const hashOcorrencia = hash + '#' + nOcorrencia

    let rec = null
    let existe = false
    try {
      const found = $app.findRecordsByFilter('ifood_conc', 'linha_hash = {:h}', '', 1, 0, {
        h: hashOcorrencia,
      })
      if (found && found.length > 0) {
        rec = found[0]
        existe = true
      }
    } catch (errQ) {
      erros.push('hash=' + hashOcorrencia + ' busca: ' + String(errQ))
      continue
    }
    if (!existe) rec = new Record(col)

    try {
      rec.set('linha_hash', hashOcorrencia)
      rec.set('competencia', String(row[IX.comp] || '').trim())
      rec.set('fato_gerador', fato)
      rec.set('tipo_lancamento', tipo)
      rec.set('descricao_lancamento', desc)
      rec.set('valor', valor)
      rec.set('base_calculo', toNum(row[IX.base]))
      rec.set('percentual_taxa', toNum(row[IX.pct]))
      rec.set('pedido_guid', guid)
      rec.set('pedido_curto', String(row[IX.curto] || '').trim())
      rec.set('loja_id_curto', loja)
      rec.set('cnpj', cnpj)
      rec.set('filial', filialId)
      const dp = toData(row[IX.dPed])
      if (dp) rec.set('data_pedido', dp)
      const dr = toData(row[IX.dRep])
      if (dr) rec.set('data_repasse_esperada', dr)
      rec.set('valor_transacao', toNum(row[IX.vTx]))
      rec.set('valor_cesta_final', toNum(row[IX.cesta]))
      rec.set('responsavel_transacao', String(row[IX.resp] || '').trim())
      rec.set('impacto_no_repasse', String(row[IX.imp] || '').trim())
      rec.set('metodo_pagamento', String(row[IX.metodo] || '').trim())
      rec.set('bandeira_pagamento', String(row[IX.bandeira] || '').trim())
      rec.set('motivo_cancelamento', String(row[IX.motivo] || '').trim())
      rec.set('id_saldo', String(row[IX.saldo] || '').trim())
      rec.set('conta_codigo', conta)
      rec.set('pedido_tipo_entrega', tipoEntrega)
      rec.set('origem_arquivo', arquivo)
      rec.set('import_batch_id', batch)
      $app.save(rec)
      if (existe) existentes++
      else criados++
      if (conta) porConta[conta] = (porConta[conta] || 0) + 1
    } catch (errSave) {
      erros.push('hash=' + hashOcorrencia + ': ' + String(errSave))
    }
  }

  return e.json(200, {
    success: true,
    arquivo: arquivo,
    batch: batch,
    criados: criados,
    ja_existiam: existentes,
    sem_filial: semFilial,
    linhas_sem_conta: semConta,
    lojas_desconhecidas: lojasDesconhecidas,
    por_conta: porConta,
    erros: erros.slice(0, 20),
    erros_total: erros.length,
  })
})
