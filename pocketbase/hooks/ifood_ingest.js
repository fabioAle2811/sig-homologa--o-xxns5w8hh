/// <reference path="../pb_data/types.d.ts" />
// Server-side route: POST /backend/v1/ifood/ingest
// Porta de entrada dos dados financeiros do iFood (compilação mensal do Soneca).
// Auth por serviço: header X-IfToken (ou ?token=) deve bater com o segredo
// IFOOD_INGEST_TOKEN. Header é lido case-insensitive e à prova de lista,
// porque o Go canonicaliza chaves (X-IfToken -> X-Iftoken) e pode entregar []string.
//
// Body:
// {
//   competencia: "2026-08",              // obrigatório, YYYY-MM
//   filial: "Santo Disco",               // obrigatório: Santo Disco | Spazio | BSide
//   data: "2026-08-31",                  // opcional; default = último dia da competência
//   documento: "Extrato iFood ago/26",   // opcional
//   favorecido: "<id em fornecedores>",  // opcional
//   lancamentos: [                       // obrigatório, 1..200 itens
//     { descricao: "Comissão iFood", conta_codigo: 2101110,
//       valor: 11931.74, tipo: "Debito", natureza: "Debito" }
//   ]
// }
//
// Idempotência: lote_id = "ifood-<filial-slug>-<competencia>". Reenviar o mesmo
// lote substitui os lançamentos anteriores (delete + insert; padrão dos hooks
// existentes do projeto, sem runInTransaction).
routerAdd(
  'POST',
  '/backend/v1/ifood/ingest',
  (e) => {
    // ---- auth de serviço ----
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
      expected = $secrets.get('IFOOD_INGEST_TOKEN') || ''
    } catch (err) {
      expected = ''
    }
    if (!expected) {
      try {
        expected = $os.getenv('IFOOD_INGEST_TOKEN') || ''
      } catch (err2) {
        expected = ''
      }
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    // ---- parse do body ----
    const body = e.requestInfo().body || {}
    const competencia = String(body.competencia || '').trim()
    const filial = String(body.filial || '').trim()
    const documento = String(body.documento || '').trim()
    let favorecidoId = String(body.favorecido || '').trim()
    const favorecidoNome = String(body.favorecido_nome || '').trim()
    let contaPgtoId = String(body.conta_pagamento || '').trim()
    const contaPgtoNome = String(body.conta_pagamento_nome || '').trim()
    const itens = Array.isArray(body.lancamentos) ? body.lancamentos : []

    // resolve favorecido por nome (exato, depois parcial)
    if (!favorecidoId && favorecidoNome) {
      let fRec = null
      try {
        fRec = $app.findFirstRecordByFilter('fornecedores', 'nome = {:n}', { n: favorecidoNome })
      } catch (errF1) {
        fRec = null
      }
      if (!fRec) {
        try {
          fRec = $app.findFirstRecordByFilter('fornecedores', 'nome ~ {:n}', { n: favorecidoNome })
        } catch (errF2) {
          fRec = null
        }
      }
      if (fRec) favorecidoId = fRec.id
    }
    // resolve conta de pagamento por nome (parcial)
    if (!contaPgtoId && contaPgtoNome) {
      let cRec = null
      try {
        cRec = $app.findFirstRecordByFilter('contas_pagamento', 'nome ~ {:n}', { n: contaPgtoNome })
      } catch (errC1) {
        cRec = null
      }
      if (cRec) contaPgtoId = cRec.id
    }

    if (!/^\d{4}-\d{2}$/.test(competencia)) {
      return e.json(400, { error: 'competencia deve ser YYYY-MM' })
    }
    const filiaisValidas = ['Santo Disco', 'Spazio', 'BSide']
    let filialEhValida = filiaisValidas.indexOf(filial) !== -1
    let filialIdResolvido = filial
    try {
      const recById = $app.findFirstRecordByFilter('filiais', 'id = {:id}', { id: filial })
      if (recById) {
        filialEhValida = true
        filialIdResolvido = recById.id
      }
    } catch (_) {}
    if (!filialEhValida) {
      return e.json(400, { error: 'filial inválida' })
    }
    // Se não era id, tenta resolver por nome (exato ou sem acento/normalizado)
    if (filialIdResolvido === filial) {
      try {
        let fRec = null
        try {
          fRec = $app.findFirstRecordByFilter('filiais', 'nome = {:n}', { n: filial })
        } catch (_) {}
        if (!fRec) {
          try {
            fRec = $app.findFirstRecordByFilter('filiais', 'nome ~ {:n}', { n: filial })
          } catch (_) {}
        }
        if (fRec) filialIdResolvido = fRec.id
      } catch (_) {}
    }
    if (
      body.delete_lote !== true &&
      body.get_lote !== true &&
      (itens.length === 0 || itens.length > 200)
    ) {
      return e.json(400, { error: 'lancamentos deve ter entre 1 e 200 itens' })
    }

    // ---- data default: último dia da competência ----
    const y = parseInt(competencia.slice(0, 4), 10)
    const m = parseInt(competencia.slice(5, 7), 10)
    let dataStr = String(body.data || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
      dataStr = competencia + '-' + String(lastDay).padStart(2, '0')
    }
    // vencimento: opcional; default = data do lote (campo virou obrigatório no schema)
    let vencStr = String(body.vencimento || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(vencStr)) {
      vencStr = dataStr
    }

    const slug = filial.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const loteId = 'ifood-' + slug + '-' + competencia

    // ---- modo leitura de lote (conferência) ----
    if (body.get_lote === true) {
      try {
        const recs = $app.findRecordsByFilter('lancamentos', 'lote_id = {:lote}', 'data', 200, 0, {
          lote: loteId,
        })
        const itens2 = []
        let creditos = 0
        let debitos = 0
        for (let j = 0; j < recs.length; j++) {
          const v = Number(recs[j].get('valor') || 0)
          if (String(recs[j].get('tipo')) === 'Credito') creditos += v
          else debitos += v
          itens2.push({
            descricao: String(recs[j].get('descricao') || ''),
            conta: String(recs[j].get('conta') || ''),
            valor: v,
            tipo: String(recs[j].get('tipo') || ''),
          })
        }
        return e.json(200, {
          success: true,
          lote_id: loteId,
          total: recs.length,
          creditos: Math.round(creditos * 100) / 100,
          debitos: Math.round(debitos * 100) / 100,
          itens: itens2,
        })
      } catch (err) {
        return e.json(500, { error: 'falha ao ler lote', detalhe: String(err) })
      }
    }

    if (body.delete_lote === true) {
      let removidos = 0
      try {
        const antigos = $app.findRecordsByFilter('lancamentos', 'lote_id = {:lote}', '', 200, 0, {
          lote: loteId,
        })
        for (let j = 0; j < antigos.length; j++) {
          $app.delete(antigos[j])
          removidos++
        }
      } catch (err) {
        return e.json(500, { error: 'falha ao remover lote', detalhe: String(err) })
      }
      return e.json(200, { success: true, lote_id: loteId, removidos: removidos })
    }

    // ---- resolve contas por código (cache) ----
    // DE-PARA de contas legadas: códigos antigos que a compilação ainda envia → contas vigentes.
    // 2101117 Anúncios iFood → 4900024 (mig 0381, 07/11/2026: conta migrada p/ MARKETING,
    // N4 sob 4900018 Mídia Paga Digital). Manter o mapa quando novas migrações acontecerem.
    const DEPARA_CONTAS = { 2101117: 4900024 }
    const contaCache = {}
    function resolveConta(codigo) {
      const key = String(codigo)
      if (contaCache[key] !== undefined) return contaCache[key]
      const codEfetivo =
        DEPARA_CONTAS[Number(key)] !== undefined ? DEPARA_CONTAS[Number(key)] : Number(key)
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:codigo}', {
          codigo: codEfetivo,
        })
      } catch (err) {
        rec = null
      }
      contaCache[key] = rec ? rec.id : null
      if (rec && Number(key) !== codEfetivo) {
        console.log('[ifood_ingest] de-para de conta aplicado: ' + key + ' → ' + codEfetivo)
      }
      return contaCache[key]
    }

    // ---- valida itens antes de tocar no banco ----
    const erros = []
    const preparados = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const descricao = String(it.descricao || '').trim()
      const tipo = String(it.tipo || '').trim()
      const natureza = String(it.natureza || '').trim()
      const valor = Number(it.valor)
      const contaId = resolveConta(it.conta_codigo)

      if (!descricao) erros.push('item ' + i + ': descricao obrigatória')
      if (tipo !== 'Credito' && tipo !== 'Debito')
        erros.push('item ' + i + ': tipo deve ser Credito ou Debito')
      if (natureza !== 'Credito' && natureza !== 'Debito')
        erros.push('item ' + i + ': natureza deve ser Credito ou Debito')
      if (!(valor > 0)) erros.push('item ' + i + ': valor deve ser > 0')
      if (!contaId)
        erros.push(
          'item ' + i + ': conta_codigo ' + it.conta_codigo + ' não encontrada no plano de contas',
        )

      preparados.push({ descricao, tipo, natureza, valor, contaId })
    }
    if (erros.length > 0) {
      return e.json(400, { error: 'validação falhou', erros: erros })
    }

    // ---- gravação: substitui o lote (padrão dos hooks do projeto) ----
    let substituidos = 0
    let inseridos = 0
    try {
      const col = $app.findCollectionByNameOrId('lancamentos')
      const antigos = $app.findRecordsByFilter('lancamentos', 'lote_id = {:lote}', '', 200, 0, {
        lote: loteId,
      })
      for (let j = 0; j < antigos.length; j++) {
        $app.delete(antigos[j])
        substituidos++
      }
      for (let k = 0; k < preparados.length; k++) {
        const p = preparados[k]
        const rec = new Record(col)
        rec.set('data', dataStr)
        rec.set('vencimento', vencStr)
        rec.set('conta', p.contaId)
        rec.set('filial', filialIdResolvido)
        rec.set('valor', p.valor)
        rec.set('tipo', p.tipo)
        rec.set('natureza', p.natureza)
        rec.set('descricao', p.descricao)
        if (documento) rec.set('documento', documento)
        if (favorecidoId) rec.set('favorecido', favorecidoId)
        if (contaPgtoId) rec.set('conta_pagamento', contaPgtoId)
        rec.set('lote_id', loteId)
        rec.set('conciliado', true)
        rec.set('ativo', true)
        $app.save(rec)
        inseridos++
      }
    } catch (err) {
      return e.json(500, { error: 'falha ao gravar lote', detalhe: String(err) })
    }

    return e.json(200, {
      success: true,
      lote_id: loteId,
      competencia: competencia,
      filial: filialIdResolvido,
      data: dataStr,
      inseridos: inseridos,
      substituidos: substituidos,
    })
  },
  // Sem $apis.requireAuth: autenticação é feita pelo header X-IfToken ou ?token=.
)
