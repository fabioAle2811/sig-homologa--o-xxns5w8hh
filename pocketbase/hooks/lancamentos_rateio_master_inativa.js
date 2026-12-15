// pocketbase/hooks/lancamentos_rateio_master_inativa.js
//
// Blindagem da fila de conferência de lançamentos (coleção "lancamentos").
// Regra: quando um registro MESTRE de rateio (is_rateio_master = true e
// origem_rateio apontando para o próprio id) entra pendente de conferência
// (aguardando_aprovacao = true) e o próprio lote é validado
// (aguardando_aprovacao passa a false E validado true), o mestre nunca deve
// permanecer isento do estado pendente — ele é INATIVADO (ativo = false).
//
// Regras rígidas:
// - NÃO deleta nada.
// - Só roda em UPDATE (nunca no create).
// - NÃO toca em registros cujo is_rateio_master não seja true.
// - NÃO toca em registros cujo origem_rateio não aponte para si mesmos.
// - Corpo inteiro em try/catch; nunca lança exceção (o guard nunca bloqueia o
//   update); log em português com id do registro e ação tomada.
//
// JSVM PocketBase (Goja): JS puro, callbacks isolados, nada top-level
// referenciado dentro do callback de evento.

onRecordUpdate((e) => {
  try {
    var rec = e.record
    if (!rec) {
      return e.next()
    }

    var recId = String(rec.id || '')
    if (!recId) {
      return e.next()
    }

    // Estado ENTRANTE (o que está sendo salvo agora)
    var aguardandoEntrante = false
    var validadoEntrante = false
    try {
      aguardandoEntrante = rec.get('aguardando_aprovacao') === true
    } catch (_) {
      aguardandoEntrante = false
    }
    try {
      validadoEntrante = rec.get('validado') === true
    } catch (_) {
      validadoEntrante = false
    }

    // Só age quando o estado entrante já não é mais pendente:
    // aguardando_aprovacao = false E validado = true.
    if (aguardandoEntrante !== false || validadoEntrante !== true) {
      return e.next()
    }

    // Registro ARMAZENADO (original, antes do update)
    var antes = null
    try {
      antes = rec.original()
    } catch (_) {
      antes = null
    }
    if (!antes) {
      return e.next()
    }

    var isRateioMasterOrig = false
    var origemRateioOrig = ''
    try {
      isRateioMasterOrig = antes.get('is_rateio_master') === true
    } catch (_) {
      isRateioMasterOrig = false
    }
    try {
      origemRateioOrig = String(antes.get('origem_rateio') || '').trim()
    } catch (_) {
      origemRateioOrig = ''
    }

    // Só mestres de rateio autorreferentes participam.
    if (isRateioMasterOrig !== true || origemRateioOrig !== recId) {
      return e.next()
    }

    var ativoAtual = true
    try {
      ativoAtual = antes.get('ativo') !== false
    } catch (_) {
      ativoAtual = true
    }
    if (!ativoAtual) {
      console.log('[inativa_rateio_master] lancamento_id=' + recId + ' acao=nenhum (ja inativo)')
      return e.next()
    }

    // Inativa o mestre de rateio autorreferente (nunca deleta).
    try {
      rec.set('ativo', false)
      console.log(
        '[inativa_rateio_master] lancamento_id=' +
          recId +
          ' acao=inativado (mestre de rateio autorreferente saiu do estado pendente)',
      )
    } catch (errSet) {
      console.log(
        '[inativa_rateio_master] lancamento_id=' +
          recId +
          ' acao=nenhum (falha ao inativar: ' +
          String(errSet) +
          ')',
      )
    }
  } catch (errH) {
    console.log('[inativa_rateio_master] erro: ' + String(errH))
  }

  return e.next()
}, 'lancamentos')
