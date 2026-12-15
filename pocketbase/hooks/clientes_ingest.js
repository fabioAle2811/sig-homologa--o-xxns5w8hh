// Server-side route: POST /backend/v1/clientes/ingest
// CRM Bloco 1 — ingest de clientes do Mogo (rel 82) na base favorecidos.
//
// Regras de dedupe (provadas com dados 2026-10-08):
//   1. telefone real (11 9xxx, normalizado p/ 5511...) = chave primária 1:1
//   2. nome normalizado (NFKD sem acento, upper, sem pontuação) = secundária
//      — procura TODA a base, IGNORA sinalização (91% dos clientes da base
//        estão classificados como Fornecedor — contaminação F360)
//   3. 0800 (iFood) = ALEATÓRIO → descartado, nunca gravado nem usado como chave
//   4. match ambíguo (2+ candidatos) → NÃO cria, marca revisar=true no 1º
//      candidato e retorna na lista de revisão
//   5. update = MERGE (enriquece telefone/nome_norm, reclassifica isCliente),
//      nunca duplica registro
//
// v2: nome_norm é DERIVADO do campo nome de todos os registros carregados
// (o campo novo nasce vazio na base herdada). Gravado nos registros tocados.
// v3 (2026-10-08): tipo_pessoa é REQUIRED na coleção → novo registro grava
// 'PF' (cliente do Mogo é pessoa física; se vier CNPJ no texto, PJ).
//
// Auth: ?token= ou header X-IfToken com segredo CLIENTES_INGEST_TOKEN.
// Body: { clientes: [ { nome, telefone, filial } ], dry_run: true? }
// Resposta: { created, merged, reclassified, skipped_0800, revisao[], erros[] }
routerAdd('POST', '/backend/v1/clientes/ingest', (e) => {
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
    expected = $secrets.get('CLIENTES_INGEST_TOKEN') || ''
  } catch (err) {
    expected = ''
  }
  if (!expected || token !== expected) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const clientes = Array.isArray(body.clientes) ? body.clientes : []
  const dryRun = body.dry_run === true
  if (clientes.length === 0 || clientes.length > 2000) {
    return e.json(400, { error: 'clientes deve ter entre 1 e 2000 itens' })
  }

  // ---- normalização (mesma do sandbox: NFKD, sem acento, upper, sem pontuação)
  function normalizaNome(s) {
    let out = String(s || '').normalize('NFKD')
    out = out.replace(/[\u0300-\u036f]/g, '')
    out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
    out = out.replace(/\s+/g, ' ').trim()
    return out
  }
  function normalizaTelefone(s) {
    let t = String(s || '').replace(/\D/g, '')
    if (!t) return ''
    if (t.indexOf('0800') === 0) return '' // 0800 = aleatório iFood → descarta
    if (t.length === 10 || t.length === 11) t = '55' + t // DDD+numero → +55
    return t
  }

  const col = $app.findCollectionByNameOrId('fornecedores')

  // ---- carrega a base INTEIRA PAGINADA e deriva os índices.
  // FIX 27/10 (Fábio): a carga única tinha teto de 6.000 e a coleção passou
  // disso (7.033) — quem caía fora da janela era invisível ao dedupe e o
  // ingest criava duplicata por nome (nasceram Luciano/Ariane/Adriano no
  // mesmo segundo, 2º lote do backfill). Paginação sem teto + índices
  // construídos incrementalmente durante a varredura.
  const idxByTel = {}
  const idxByNome = {}
  let todos = []
  try {
    const PAGE = 2000
    let offset = 0
    while (true) {
      const lote = $app.findRecordsByFilter('fornecedores', 'id != ""', 'id', PAGE, offset)
      if (!lote || lote.length === 0) break
      for (let i = 0; i < lote.length; i++) todos.push(lote[i])
      if (lote.length < PAGE) break
      offset += PAGE
    }
  } catch (err) {
    return e.json(500, { error: 'falha ao ler base', detalhe: String(err) })
  }
  for (let i = 0; i < todos.length; i++) {
    const r = todos[i]
    const tel = String(r.get('telefone') || '').trim()
    if (tel) (idxByTel[tel] = idxByTel[tel] || []).push(r)
    let nn = String(r.get('nome_norm') || '').trim()
    if (!nn) nn = normalizaNome(r.get('nome'))
    if (nn) (idxByNome[nn] = idxByNome[nn] || []).push(r)
  }

  let created = 0
  let merged = 0
  let reclassified = 0
  const skipped0800 = { count: 0, exemplos: [] }
  const revisao = []
  const erros = []

  for (let i = 0; i < clientes.length; i++) {
    const it = clientes[i] || {}
    const nome = String(it.nome || '').trim()
    const tel = normalizaTelefone(it.telefone)
    const filial = String(it.filial || '').trim()
    if (!nome) {
      erros.push('item ' + i + ': nome vazio')
      continue
    }
    if (!tel) {
      skipped0800.count++
      if (skipped0800.exemplos.length < 5) {
        skipped0800.exemplos.push({ nome: nome, telefone_cru: String(it.telefone || '') })
      }
    }
    const nn = normalizaNome(nome)

    // ---- 1) match por telefone
    let alvo = null
    let ambiguo = false
    if (tel && idxByTel[tel] && idxByTel[tel].length > 0) {
      alvo = idxByTel[tel][0]
      if (idxByTel[tel].length > 1) ambiguo = true
    }

    // ---- 2) match por nome normalizado (varre TODA a base, ignora sinalização)
    if (!alvo && idxByNome[nn] && idxByNome[nn].length > 0) {
      if (idxByNome[nn].length === 1) {
        alvo = idxByNome[nn][0]
      } else {
        alvo = idxByNome[nn][idxByNome[nn].length - 1]
        ambiguo = true
      }
    }

    if (alvo && !dryRun) {
      // MERGE: enriquece telefone/nome_norm + reclassifica cliente
      let mudou = false
      if (!String(alvo.get('telefone') || '').trim() && tel) {
        alvo.set('telefone', tel)
        mudou = true
        ;(idxByTel[tel] = idxByTel[tel] || []).push(alvo)
      }
      if (!String(alvo.get('nome_norm') || '').trim() && nn) {
        alvo.set('nome_norm', nn)
        mudou = true
        ;(idxByNome[nn] = idxByNome[nn] || []).push(alvo)
      }
      if (alvo.get('isCliente') !== true) {
        alvo.set('isCliente', true)
        alvo.set('tipo_favorecido', 'Cliente')
        reclassified++
        mudou = true
      }
      if (ambiguo) alvo.set('revisar', true)
      if (mudou) {
        const obs = String(alvo.get('observacao') || '')
        const tag = 'crm:' + (filial || 'mogo')
        if (obs.indexOf(tag) === -1) {
          alvo.set('observacao', (obs ? obs + ' | ' : '') + tag)
        }
        alvo.set('origem_crm', 'mogo-rel82')
        $app.save(alvo)
        merged++
      }
      if (ambiguo) {
        revisao.push({
          nome: nome,
          telefone: tel,
          favorecido_id: alvo.id,
          favorecido_nome: String(alvo.get('nome') || ''),
          motivo:
            idxByNome[nn] && idxByNome[nn].length > 1
              ? 'nome duplicado na base'
              : 'telefone em 2+ cadastros',
        })
      }
      continue
    }

    if (alvo && dryRun) {
      if (ambiguo)
        revisao.push({
          nome: nome,
          telefone: tel,
          favorecido_id: alvo.id,
          motivo: 'ambíguo (dry_run)',
        })
      continue
    }

    // ---- 3) sem match → cria cliente novo
    if (dryRun) continue
    const rec = new Record(col)
    rec.set('nome', nome)
    rec.set('nome_norm', nn)
    rec.set('telefone', tel)
    rec.set('isCliente', true)
    rec.set('isFornecedor', false)
    rec.set('isFuncionario', false)
    rec.set('tipo_favorecido', 'Cliente')
    rec.set('tipo_pessoa', 'PF')
    rec.set('ativo', true)
    rec.set('revisar', ambiguo)
    rec.set('origem_crm', 'mogo-rel82')
    rec.set('observacao', 'crm:' + (filial || 'mogo'))
    $app.save(rec)
    created++
    if (tel) (idxByTel[tel] = idxByTel[tel] || []).push(rec)
    idxByNome[nn] = idxByNome[nn] || []
    idxByNome[nn].push(rec)
  }

  return e.json(200, {
    success: true,
    dry_run: dryRun,
    recebidos: clientes.length,
    created: created,
    merged: merged,
    reclassified: reclassified,
    skipped_0800: skipped0800,
    revisao: revisao,
    erros: erros,
  })
})
