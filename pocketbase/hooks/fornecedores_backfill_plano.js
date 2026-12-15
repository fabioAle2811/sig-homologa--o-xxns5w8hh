// Server-side route: POST /backend/v1/fornecedores/backfill-plano
// Backfill do plano_contas_padrao em clientes — gravação por SQL DIRETO
// (sem hooks, sem rate-limit de PATCH, sem janela de 60s).
// Auth: ?token= (BACKFILL_PLANO_TOKEN) ou superuser.
// Body: { itens: [{ id, conta_codigo }] }
// GUARD: só grava se plano_contas_padrao estiver VAZIO (nunca sobrescreve).
// Conta validada contra plano_contas_itens (código existente).
// Idempotente: reenvio do mesmo item é no-op.
routerAdd('POST', '/backend/v1/fornecedores/backfill-plano', (e) => {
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
    expected = $secrets.get('BACKFILL_PLANO_TOKEN') || ''
  } catch (err) {
    expected = ''
  }
  if (!expected || token !== expected) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const itens = Array.isArray(body.itens) ? body.itens : []
  if (itens.length === 0 || itens.length > 5000) {
    return e.json(400, { error: 'itens deve ter entre 1 e 5000 registros' })
  }

  // valida códigos de conta em memória
  const contasOk = {}
  try {
    const contas = $app.findRecordsByFilter('plano_contas_itens', '1=1', '', 0, 0)
    for (let i = 0; i < contas.length; i++) {
      contasOk[String(contas[i].getString('codigo') || '')] = contas[i].id
    }
  } catch (errC) {
    return e.json(500, { error: 'falha ao ler plano de contas: ' + String(errC) })
  }

  let gravados = 0
  let jaPreenchidos = 0
  const erros = []
  const contasAplicadas = {}

  for (let i = 0; i < itens.length; i++) {
    const it = itens[i] || {}
    const id = String(it.id || '').trim()
    const cod = String(it.conta_codigo || '').trim()
    if (!id || !cod) {
      erros.push('item ' + i + ': id/conta_codigo vazios')
      continue
    }
    if (!contasOk[cod]) {
      erros.push('item ' + i + ': conta ' + cod + ' inexistente no plano')
      continue
    }
    try {
      $app
        .db()
        .newQuery(
          "UPDATE fornecedores SET plano_contas_padrao = {:cod} WHERE id = {:id} AND (plano_contas_padrao = '' OR plano_contas_padrao IS NULL)",
        )
        .bind({ cod: cod, id: id })
        .execute()
      const rec = $app.findRecordById('fornecedores', id)
      if (String(rec.getString('plano_contas_padrao') || '') === cod) {
        gravados++
        contasAplicadas[cod] = (contasAplicadas[cod] || 0) + 1
      } else {
        jaPreenchidos++
      }
    } catch (errW) {
      erros.push(id + ': ' + String(errW))
    }
  }

  console.log(
    '[backfill-plano] itens=' +
      itens.length +
      ' gravados=' +
      gravados +
      ' ja_preenchidos=' +
      jaPreenchidos +
      ' erros=' +
      erros.length,
  )
  return e.json(200, {
    success: true,
    recebidos: itens.length,
    gravados: gravados,
    ja_preenchidos: jaPreenchidos,
    contas_aplicadas: contasAplicadas,
    erros: erros.slice(0, 20),
    total_erros: erros.length,
  })
})
