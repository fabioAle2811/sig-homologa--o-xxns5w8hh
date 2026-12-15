// Server-side route: POST /backend/v1/saldos-conta/upsert
// Grava/atualiza o saldo de uma conta (chamado pelo pull do sandbox, que roda
// mTLS no Sicredi e não pode escrever direto: createRule/updateRule da coleção
// são fechados, só rota server-side escreve).
// Auth: usuário do sistema OU token de serviço (SICREDI_SALDO_TOKEN).
routerAdd('POST', '/backend/v1/saldos-conta/upsert', (e) => {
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
  const auth = e.requestInfo().auth
  const path = String(e.request.path || '')
  const modo = String((e.requestInfo().body || {}).modo || '').toLowerCase()

  // DELETE lógico do registro de saldo (a coleção não tem deleteRule aberto:
  // só rota server-side apaga). Usado para remover dado de teste/limpeza.
  if (path.indexOf('/remover') >= 0 || modo === 'remover') {
    let podeRemover = !!auth
    if (!podeRemover) {
      try {
        const esperado = $secrets.get('SICREDI_SALDO_TOKEN') || ''
        const recebido =
          readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
        podeRemover = !!esperado && recebido === esperado
      } catch (_) {
        podeRemover = false
      }
    }
    if (!podeRemover) return e.json(401, { error: 'Não autenticado' })
    const contaRem = String((e.requestInfo().body || {}).conta_id || '')
    try {
      const alvo = $app.findRecordsByFilter('saldos_conta', 'conta = {:c}', '', 20, 0, {
        c: contaRem,
      })
      for (const r of alvo) $app.delete(r)
      return e.json(200, { success: true, removidos: alvo.length })
    } catch (err) {
      return e.json(500, { error: String(err).substring(0, 160) })
    }
  }

  let tokenOk = false
  try {
    const esperado = $secrets.get('SICREDI_SALDO_TOKEN') || ''
    const recebido =
      readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
    tokenOk = !!esperado && recebido === esperado
  } catch (_) {
    tokenOk = false
  }
  if (!auth && !tokenOk) return e.json(401, { error: 'Não autenticado' })

  const body = e.requestInfo().body || {}
  const contaId = String(body.conta_id || '')
  if (!contaId) return e.json(400, { error: 'conta_id obrigatório' })

  try {
    $app.findRecordById('contas_pagamento', contaId)
  } catch (_) {
    return e.json(400, { error: 'conta não encontrada: ' + contaId })
  }

  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v))
  const dados = {
    conta: contaId,
    saldo_atual: num(body.saldo_atual),
    saldo_conta_corrente: num(body.saldo_conta_corrente),
    saldo_retido: num(body.saldo_retido),
    saldo_bloqueio_judicial: num(body.saldo_bloqueio_judicial),
    limite_cheque_especial: num(body.limite_cheque_especial),
    saldo_ultimo_movimento: num(body.saldo_ultimo_movimento),
    data_ultimo_movimento: String(body.data_ultimo_movimento || ''),
    saldo_anterior_periodo: num(body.saldo_anterior_periodo),
    consultado_em: String(body.consultado_em || new Date().toISOString()),
    fonte: String(body.fonte || 'Sicredi API'),
  }

  try {
    const existentes = $app.findRecordsByFilter('saldos_conta', 'conta = {:c}', '', 1, 0, {
      c: contaId,
    })
    if (existentes.length > 0) {
      const rec = existentes[0]
      for (const k in dados) rec.set(k, dados[k])
      $app.save(rec)
      return e.json(200, { success: true, id: rec.id, acao: 'atualizado' })
    }
    const col = $app.findCollectionByNameOrId('saldos_conta')
    const rec = new Record(col)
    for (const k in dados) rec.set(k, dados[k])
    $app.save(rec)
    return e.json(200, { success: true, id: rec.id, acao: 'criado' })
  } catch (err) {
    return e.json(500, { error: String(err).substring(0, 200) })
  }
})
