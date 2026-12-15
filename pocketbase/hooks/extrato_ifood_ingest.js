// Server-side route: POST /backend/v1/import/extrato-ifood
// INGEST DO CSV DA CONTA iFOOD (Fábio, 11/10 — "segue o baile").
//
// Fonte: CSV exportado do Portal iFood = extrato REAL da conta virtual
// iFood Digital (uma conta por filial/marca). Formato:
//   "data da transação","descrição","valor","categoria"
//   valor SEMPRE positivo; a DIREÇÃO vem da CATEGORIA (mapeada abaixo).
//   Separador decimal vírgula; possível BOM no início do arquivo.
//
// Categorias (anatomia provada no CSV 180d, 11/10):
//   Repasse iFood            → Credito, receita 1000012 (não vira lançamento
//                              aqui — conciliação bancária: extrato × lancamento)
//   Retenção de crédito      → Debito, baixa do financiamento (passivo 6210001)
//   Transferência recebida   → Credito, CASHBACK = redução do encargo do
//                              financiamento (Fábio 11/10) — conta 2101119
//                              Antecipações de Recebíveis (ajustável)
//   Pix enviado              → Debito, transferência iFood Digital → Sicredi
//                              (concilia 1:1 com o Pix CNPJ próprio do extrato)
//   Pagamento de Contas      → Debito, conta 9999 (a definir por documento)
//   Anúncios patrocinados    → Debito, 2101117 (quando aparecer no CSV)
//   Cancelamentos            → Debito, 2101120 (quando aparecer)
//   Reembolso por cancelado  → Credito, 1000013 (quando aparecer)
// Categoria desconhecida → grava com conta vazia e cai na conferência.
//
// Idempotência: hash sha256 (conta|data|valor|tipo|descrição) — igual ao
// import-extrato OFX. Reenvio do mesmo CSV não duplica.
//
// Auth: segredo IFOOD_EXTRATO_TOKEN via X-IfToken ou ?token=.
// Body: { csv_base64, filial: "Santo Disco" } — ou { csv_base64, autodetect: true }
// (autodetect: conta SD se o CSV for da 43678 — hoje só existe o da SD).
// Resposta: { criados, duplicados, ignorados, por_categoria }
routerAdd(
  'POST',
  '/backend/v1/import/extrato-ifood',
  (e) => {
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
      expected = $secrets.get('IFOOD_EXTRATO_TOKEN') || ''
    } catch (errS) {
      expected = ''
    }
    const authRecord = e.requestInfo().auth
    // Token de serviço (scripts) OU usuário autenticado do sistema (UI Conciliação)
    if (!authRecord && (!expected || token !== expected)) {
      return e.json(401, { error: 'Token inválido' })
    }

    const body = e.requestInfo().body || {}
    const csvB64 = String(body.csv_base64 || '')
    const autodetect = body.autodetect === true
    let filial = String(body.filial || '').trim()

    if (!csvB64) return e.json(400, { error: 'csv_base64 obrigatório' })

    // ---- decode base64 (atob+escape: padrão provado nos hooks F360) ----
    let csvTxt = ''
    try {
      csvTxt = decodeURIComponent(escape(atob(csvB64)))
    } catch (errD) {
      return e.json(400, { error: 'csv_base64 inválido — ' + String(errD) })
    }
    if (csvTxt.charCodeAt(0) === 0xfeff) csvTxt = csvTxt.substring(1)

    // ---- parse CSV simples (4 colunas, campos entre aspas) ----
    function parseCSV(text) {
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
        } else if (ch === ',') {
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

    const linhas = parseCSV(csvTxt)
    if (linhas.length < 2) return e.json(400, { error: 'CSV sem dados' })
    const header = linhas[0].map((h) => h.trim().toLowerCase())
    const idxData = header.indexOf('data da transação')
    const idxDesc = header.indexOf('descrição')
    const idxVal = header.indexOf('valor')
    const idxCat = header.indexOf('categoria')
    if (idxData < 0 || idxDesc < 0 || idxVal < 0 || idxCat < 0) {
      return e.json(400, { error: 'colunas esperadas não encontradas: ' + header.join(' | ') })
    }

    // ---- resolve conta iFood Digital pela filial ----
    function contaIFood(nomeChave) {
      try {
        const recs = $app.findRecordsByFilter(
          'contas_pagamento',
          "nome ~ {:n} && tipo = 'Conta Corrente'",
          '',
          1,
          0,
          { n: nomeChave },
        )
        return recs.length > 0 ? recs[0].id : ''
      } catch (errC) {
        return ''
      }
    }
    let contaId = ''
    if (filial === 'Santo Disco') contaId = contaIFood('iFood Digital Santo Disco')
    else if (filial === 'Spazio') contaId = contaIFood('iFood Digital Spazio')
    else if (autodetect || !filial) {
      contaId = contaIFood('iFood Digital Santo Disco')
      filial = 'Santo Disco'
    }
    if (!contaId)
      return e.json(400, { error: 'conta iFood Digital não encontrada p/ filial ' + filial })

    // ---- de-para categoria → {tipo, conta_codigo, papel} ----
    function normKey(s) {
      let out = String(s || '').toLowerCase()
      const acentos = {
        à: 'a',
        á: 'a',
        â: 'a',
        ã: 'a',
        é: 'e',
        ê: 'e',
        í: 'i',
        ó: 'o',
        ô: 'o',
        õ: 'o',
        ú: 'u',
        ü: 'u',
        ç: 'c',
      }
      let r = ''
      for (let i = 0; i < out.length; i++) {
        const ch = out[i]
        r += acentos[ch] !== undefined ? acentos[ch] : ch
      }
      return r
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function contaIdByCodigo(codigo) {
      if (!codigo) return ''
      try {
        const recs = $app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
          c: codigo,
        })
        return recs.length > 0 ? recs[0].id : ''
      } catch (errP) {
        return ''
      }
    }

    const DEPARA = {}
    const regras = [
      ['repasse ifood', 'Credito', '1000012', 'repasse'],
      ['retencao de credito', 'Debito', '6210001', 'financiamento'],
      ['transferencia recebida', 'Credito', '2101119', 'cashback'],
      ['pix enviado', 'Debito', '', 'transferencia'],
      ['pix cancelado', 'Credito', '', 'transferencia-estorno'],
      ['pagamento de contas', 'Debito', '', 'pagamento'],
      // Fábio 12/11: o CSV do portal usa "Pagamento de conta" (SINGULAR) em
      // parte dos arquivos — sem esta regra o fallback gravava CREDITO
      // (sinal invertido: saída entrando como entrada). 45 movs corrigidos.
      ['pagamento de conta', 'Debito', '', 'pagamento'],
      // Categorias do financiamento iFood (provadas na base 12/11):
      // desembolso = o banco LIBERA o dinheiro (entrada); devolução de
      // retidos = entrada; ambas Credito para não caírem no fallback.
      ['desembolso de credito', 'Credito', '', 'financiamento-liberacao'],
      ['devolucao de valores retidos', 'Credito', '', 'financiamento-devolucao'],
      ['transferencia', 'Credito', '', 'transferencia-generica'],
      ['anuncios patrocinados', 'Debito', '2101117', 'anuncios'],
      ['cancelamentos', 'Debito', '2101120', 'cancelamento'],
      ['reembolso por pedidos cancelados', 'Credito', '1000013', 'reembolso'],
    ]
    for (const r of regras) {
      DEPARA[r[0]] = { tipo: r[1], conta: r[2], papel: r[3] }
    }

    // ---- gravação (dedupe por hash) ----
    const col = $app.findCollectionByNameOrId('movimentos_extrato')
    let criados = 0
    let duplicados = 0
    const porCategoria = {}
    const semConta = []
    let batch = 'ifood_extrato_' + new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
    // (origem=OFX por limitação do SELECT; batch identifica a fonte iFood)

    for (let i = 1; i < linhas.length; i++) {
      const row = linhas[i]
      if (row.length < 4) continue
      const data = row[idxData].trim()
      const desc = row[idxDesc].trim()
      const valStr = row[idxVal].trim().replace(/\./g, '').replace(',', '.')
      const cat = row[idxCat].trim()
      if (!data || !desc) continue
      const valor = Number(valStr)
      if (!(valor > 0)) continue

      const regra = DEPARA[normKey(cat)]
      const tipo = regra
        ? regra.tipo
        : cat.toLowerCase().indexOf('pix') === 0
          ? 'Debito'
          : 'Credito'
      const papel = regra ? regra.papel : 'desconhecido'
      const contaCod = regra ? regra.conta : ''

      // hash inclui o ÍNDICE da linha: o CSV tem movimentos LEGITIMAMENTE idênticos
      // (4 Pix de 15k no mesmo dia; 3× 20.927,74 enviados e cancelados em 08/07) —
      // sem o índice, o dedupe engolia movimentos reais (29 perdidos na 1ª rodada)
      const hash = $security.sha256(
        [contaId, data, valor.toFixed(2), tipo, desc.trim().toUpperCase(), String(i)].join('|'),
      )
      let existe = []
      try {
        existe = $app.findRecordsByFilter('movimentos_extrato', 'hash = {:h}', '', 1, 0, {
          h: hash,
        })
      } catch (errH) {
        existe = []
      }
      if (existe.length > 0) {
        duplicados++
        continue
      }

      const rec = new Record(col)
      rec.set('ativo', true)
      rec.set('conta', contaId)
      rec.set('data', data + ' 00:00:00.000Z')
      rec.set('valor', valor)
      rec.set('tipo', tipo)
      rec.set(
        'descricao',
        desc + (papel !== 'desconhecido' ? ' [' + papel + ']' : ' [SEM DE-PARA: ' + cat + ']'),
      )
      rec.set('num_documento', cat) // categoria original preservada
      rec.set('origem', 'OFX') // origem é SELECT (OFX/F360); a fonte real fica no import_batch_id (ifood_extrato_...)
      rec.set('import_batch_id', batch)
      rec.set('importado_em', new Date().toISOString())
      rec.set('conciliado_com', '')
      rec.set('conciliado_por', '')
      rec.set('conciliado_via', '')
      rec.set('f360_status', '')
      rec.set('hash', hash)
      $app.save(rec)
      criados++

      const ck = cat
      porCategoria[ck] = (porCategoria[ck] || 0) + valor
      if (!contaCod && papel !== 'transferencia' && papel !== 'pagamento') semConta.push(cat)
    }

    return e.json(200, {
      success: true,
      filial: filial,
      conta: contaId,
      criados: criados,
      duplicados: duplicados,
      por_categoria: porCategoria,
      sem_conta: semConta.filter((v, i, a) => a.indexOf(v) === i),
    })
  },
  // Auth própria por token de serviço (padrão das rotas de ingest).
)
