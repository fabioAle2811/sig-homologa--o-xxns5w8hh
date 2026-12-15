// Hook: garante `editado = false` na CRIAÇÃO de lancamento.
//
// ============================ POR QUE EXISTE (13/12/2026) ====================
// `editado` deveria significar uma coisa só: "alguém EDITOU isto depois de
// criado". Mas o campo aceita `true` em qualquer POST — provado com sonda:
// criar um lançamento com `editado: true` no payload grava `editado: true`.
//
// Resultado medido em 11/12: 6 lançamentos da perna assinada nasceram com
// `created == updated` (a casa do segundo) e `editado = true`. Nunca foram
// editados — a marca veio de carona no payload de criação. Isso travou a
// re-consolidação do dia e deixou a dedução fora do DRE.
//
// REGRA: criação é criação. Quem cria não decide que o registro "foi editado".
// Só um UPDATE real, feito em onRecordUpdate, pode marcar.
//
// Coerência com o resto:
//  - `lancamentos_editado_guard.js` marca em UPDATE de conteúdo com auth (humano)
//  - este hook garante que a marca NÃO nasce junto com o registro
// ============================================================================

onRecordCreate((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()

    // Só age quando a marca veio no payload — não escreve em todo registro.
    let veio = null
    try {
      veio = rec.get('editado')
    } catch (_) {
      veio = null
    }

    if (veio === true || veio === 'true') {
      rec.set('editado', false)
    }

    return e.next()
  } catch (err) {
    console.log('[editado_create_guard] erro: ' + String(err))
    return e.next()
  }
}, 'lancamentos')
