// Server-side route: POST /backend/v1/ifood/pedidos-import
//
// IMPORTADOR DO RELATÓRIO DE PEDIDOS DO iFOOD -> coleção `ifood_pedidos`.
//
// MOTIVO (Fábio, 09/11/2026): a régua do iFood é aplicada PEDIDO A PEDIDO.
// O Mogo não tem taxa_servico (é TABELA: 0,99/1,99/2,49), nem
// produto_logistico (ENTREGA PROPRIA x SOB DEMANDA ON), nem o split correto
// incentivo_loja x incentivo_iFood. Só o relatório tem os três.
//
// FÓRMULA PROVADA (1.135 de 1.135 pedidos de out/26, casados por GUID):
//   bruto (itens+entrega) = total_pago_cliente + incentivo_loja + incentivo_ifood - taxa_servico
//
// ÂNCORA DE FILIAL (ordem do Fábio, 06/11): NUNCA por nome.
//   ID DA LOJA (do próprio relatório) -> CNPJ -> filial_id pelo campo `cnpj`
//   da coleção `filiais`. O relatório NÃO traz CNPJ, traz o ID DA LOJA — o mapa
//   abaixo é explícito. Loja nova cai em `sem_filial` e NÃO é gravada.
//
// Idempotência: UNIQUE INDEX em guid. Reimportar é no-op (atualiza, não duplica).
// NUNCA deleta.
//
// Auth: segredo IFOOD_PEDIDOS_TOKEN via ?token= (X-IfToken morre no proxy)
//       OU usuário autenticado do sistema.
// Body: { csv_base64, arquivo? }
// Resp: { criados, atualizados, ignorados, sem_filial, por_filial, erros }

routerAdd('POST', '/backend/v1/ifood/pedidos-import', (e) => {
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
  const arquivo = String(body.arquivo || 'relatorio-pedidos')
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
    guid: idxOf('ID COMPLETO DO PEDIDO'),
    loja: idxOf('ID DA LOJA'),
    dataHora: idxOf('DATA E HORA DO PEDIDO'),
    display: idxOf('ID CURTO DO PEDIDO'),
    status: idxOf('STATUS FINAL DO PEDIDO'),
    itens: idxOf('VALOR DOS ITENS (R$)'),
    pago: idxOf('TOTAL PAGO PELO CLIENTE (R$)'),
    entrega: idxOf('TAXA DE ENTREGA PAGA PELO CLIENTE (R$)'),
    incIF: idxOf('INCENTIVO PROMOCIONAL DO IFOOD (R$)'),
    incLoja: idxOf('INCENTIVO PROMOCIONAL DA LOJA (R$)'),
    incRede: idxOf('INCENTIVO PROMOCIONAL DA REDE (R$)'),
    servico: idxOf('TAXA DE SERVIÇO (R$)'),
    taxas: idxOf('TAXAS E COMISSOES (R$)'),
    liquido: idxOf('VALOR LIQUIDO (R$)'),
    forma: idxOf('FORMA DE PAGAMENTO'),
    tipoEntrega: idxOf('TIPO DE ENTREGA'),
    logistica: idxOf('PRODUTO LOGISTICO'),
    canal: idxOf('CANAL DE VENDA'),
  }
  if (IX.guid < 0 || IX.loja < 0 || IX.itens < 0) {
    return e.json(400, {
      error: 'colunas obrigatorias ausentes (ID COMPLETO DO PEDIDO / ID DA LOJA / VALOR DOS ITENS)',
      header: header.join(' | '),
    })
  }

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
    const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
    if (m) return m[3] + '-' + m[2] + '-' + m[1] + ' 00:00:00.000Z'
    const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (m2) return m2[1] + '-' + m2[2] + '-' + m2[3] + ' 00:00:00.000Z'
    return ''
  }

  const batch = 'ifood_pedidos_' + new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
  const col = $app.findCollectionByNameOrId('ifood_pedidos')

  let criados = 0
  let atualizados = 0
  let ignorados = 0
  let semFilial = 0
  const porFilial = {}
  const lojasDesconhecidas = {}
  const erros = []

  for (let i = 1; i < linhas.length; i++) {
    const row = linhas[i]
    if (!row || row.length < 5) {
      ignorados++
      continue
    }
    const guid = String(row[IX.guid] || '').trim()
    if (!guid) {
      ignorados++
      continue
    }
    const lojaId = String(row[IX.loja] || '').trim()
    const cnpj = LOJA_CNPJ[lojaId] || ''
    const filialId = cnpj ? filialPorCnpj[cnpj] || '' : ''
    if (!filialId) {
      semFilial++
      lojasDesconhecidas[lojaId] = (lojasDesconhecidas[lojaId] || 0) + 1
      continue
    }
    const dataPed = toData(row[IX.dataHora])
    if (!dataPed) {
      ignorados++
      continue
    }

    const forma = String(row[IX.forma] || '').trim()
    const pagoOnline = forma.toLowerCase().indexOf('pgto via app') === 0

    let rec = null
    let existe = false
    try {
      const found = $app.findRecordsByFilter('ifood_pedidos', 'guid = {:g}', '', 1, 0, { g: guid })
      if (found && found.length > 0) {
        rec = found[0]
        existe = true
      }
    } catch (errQ) {
      erros.push('guid=' + guid + ' busca: ' + String(errQ))
      continue
    }
    if (!existe) rec = new Record(col)

    try {
      rec.set('guid', guid)
      rec.set('data_pedido', dataPed)
      rec.set('filial', filialId)
      rec.set('loja_id', lojaId)
      rec.set('display_id', String(row[IX.display] || '').trim())
      rec.set('status_final', String(row[IX.status] || '').trim())
      rec.set('canal_venda', String(row[IX.canal] || '').trim())
      rec.set('produto_logistico', String(row[IX.logistica] || '').trim())
      rec.set('tipo_entrega', String(row[IX.tipoEntrega] || '').trim())
      rec.set('forma_pagamento', forma)
      rec.set('pago_online', pagoOnline)
      rec.set('valor_itens', toNum(row[IX.itens]))
      rec.set('valor_entrega', toNum(row[IX.entrega]))
      rec.set('total_pago_cliente', toNum(row[IX.pago]))
      rec.set('incentivo_ifood', toNum(row[IX.incIF]))
      rec.set('incentivo_loja', toNum(row[IX.incLoja]))
      rec.set('incentivo_rede', toNum(row[IX.incRede]))
      rec.set('taxa_servico', toNum(row[IX.servico]))
      rec.set('taxas_comissoes', toNum(row[IX.taxas]))
      rec.set('valor_liquido', toNum(row[IX.liquido]))
      rec.set('origem_arquivo', arquivo)
      rec.set('import_batch_id', batch)
      $app.save(rec)
      if (existe) atualizados++
      else criados++
      porFilial[filialId] = (porFilial[filialId] || 0) + 1
    } catch (errSave) {
      erros.push('guid=' + guid + ': ' + String(errSave))
    }
  }

  return e.json(200, {
    success: true,
    arquivo: arquivo,
    batch: batch,
    criados: criados,
    atualizados: atualizados,
    ignorados: ignorados,
    sem_filial: semFilial,
    lojas_desconhecidas: lojasDesconhecidas,
    por_filial: porFilial,
    erros: erros.slice(0, 20),
    erros_total: erros.length,
  })
})
