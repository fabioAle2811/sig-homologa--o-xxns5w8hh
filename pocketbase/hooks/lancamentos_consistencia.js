// Hook de consistência para desvalidação de lançamentos.
//
// ============================ POR QUE EXISTE, E O QUE MUDOU (14/12/2026) ====
// A regra: `validado true → false` é RECUSADO quando o lançamento está
// liquidado, conciliado ou tem `conciliado_mov_id` preenchido.
// Mensagem exata: "Reabra a liquidacao antes de desvalidar".
//
// O que estava errado: o guard só existia em `onRecordUpdate` (model hook).
// MEDIDO em 14/12 pela rota que a tela usa:
//
//     criar (validado=true, liquidado=true)
//     PATCH /api/collections/lancamentos/records/{id} {validado:false}
//     → 200, e `validado` virou false. Deveria ser 400.
//
// enquanto o mesmo guard era visto atuando em escrita interna:
//     [caixa_espelho] erro: GoError: Reabra a liquidacao antes de desvalidar.
//
// Quem precisa RECUSAR a requisição do usuário tem de estar no hook de REQUEST,
// que é o único que vê o HTTP e responde 400 antes do save. O model hook fica
// como cerca da escrita interna.
//
// JSVM Goja: TODA a lógica INLINE em cada callback. Declaração top-level
// (const/let/function) não é visível em runtime — cada callback roda numa VM
// própria; o QA reprova com "Hook scoping error" (provado em 14/12).
// ============================================================================

// ---- A) REQUISIÇÃO: recusa antes do save (é o que a tela precisa ver) ------
onRecordUpdateRequest((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()

    let antes = null
    try {
      if (typeof rec.original === 'function') antes = rec.original()
    } catch (_) {
      antes = null
    }

    if (antes) {
      function lerBool(r, campo) {
        try {
          if (r && typeof r.getBool === 'function') return r.getBool(campo)
          if (r && typeof r.get === 'function') return Boolean(r.get(campo))
        } catch (_) {}
        return false
      }

      function lerTexto(r, campo) {
        try {
          if (r && typeof r.getString === 'function') return String(r.getString(campo) || '')
          if (r && typeof r.get === 'function') return String(r.get(campo) || '')
        } catch (_) {}
        return ''
      }

      const oldValidado = lerBool(antes, 'validado')
      const newValidado = lerBool(rec, 'validado')

      // Só interessa a transição true -> false.
      if (oldValidado === true && newValidado === false) {
        const liq = lerBool(antes, 'liquidado') || lerBool(rec, 'liquidado')
        const conc = lerBool(antes, 'conciliado') || lerBool(rec, 'conciliado')
        const mov =
          lerTexto(antes, 'conciliado_mov_id').trim() !== '' ||
          lerTexto(rec, 'conciliado_mov_id').trim() !== ''

        if (liq || conc || mov) {
          throw new BadRequestError('Reabra a liquidação antes de desvalidar.')
        }
      }
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[lancamentos_consistencia] erro inesperado (request):', err)
    throw err
  }
  return e.next()
}, 'lancamentos')

// ---- B) MODEL: barra a escrita interna (comportamento que já existia) ------
onRecordUpdate((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()

    let antes = null
    try {
      if (typeof rec.original === 'function') antes = rec.original()
    } catch (_) {
      antes = null
    }

    if (antes) {
      function lerBool(r, campo) {
        try {
          if (r && typeof r.getBool === 'function') return r.getBool(campo)
          if (r && typeof r.get === 'function') return Boolean(r.get(campo))
        } catch (_) {}
        return false
      }

      function lerTexto(r, campo) {
        try {
          if (r && typeof r.getString === 'function') return String(r.getString(campo) || '')
          if (r && typeof r.get === 'function') return String(r.get(campo) || '')
        } catch (_) {}
        return ''
      }

      const oldValidado = lerBool(antes, 'validado')
      const newValidado = lerBool(rec, 'validado')

      if (oldValidado === true && newValidado === false) {
        const liq = lerBool(antes, 'liquidado') || lerBool(rec, 'liquidado')
        const conc = lerBool(antes, 'conciliado') || lerBool(rec, 'conciliado')
        const mov =
          lerTexto(antes, 'conciliado_mov_id').trim() !== '' ||
          lerTexto(rec, 'conciliado_mov_id').trim() !== ''

        if (liq || conc || mov) {
          throw new BadRequestError('Reabra a liquidação antes de desvalidar.')
        }
      }
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[lancamentos_consistencia] erro inesperado (model):', err)
    throw err
  }
  return e.next()
}, 'lancamentos')
