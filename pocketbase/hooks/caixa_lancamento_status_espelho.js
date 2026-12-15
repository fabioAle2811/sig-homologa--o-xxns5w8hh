// pocketbase/hooks/caixa_lancamento_status_espelho.js
//
// CAMINHO DE VOLTA da ponte Caixa Diário -> Lançamentos.
//
// Quando a administração resolve a ocorrência na fila (aprova ou rejeita),
// o caixa precisa refletir: senão a movimentação fica "Pendente" para sempre.
//
// Mapa:
//   aguardando_aprovacao = true              -> movimentação 'pendente'
//   aprovado (aguardando = false, ativo)     -> movimentação 'aprovado'
//   inativo (ativo = false)                  -> movimentação 'rejeitado'
//
// ANTI-LAÇO: só age em lançamento com origem_importacao = 'caixa_diario'.
// Quando a ponte salva o espelho, este hook roda de novo, mas a movimentação
// já está no status desejado e o update não acontece — o laço morre sozinho.
//
// JSVM PocketBase (Goja): todo o código dentro do callback.

onRecordUpdate((e) => {
  try {
    var ORIGEM_CAIXA = 'caixa_diario'

    var rec = e.record
    if (!rec) return e.next()

    var origem = ''
    try {
      origem = String(rec.get('origem_importacao') || '')
    } catch (_) {
      origem = ''
    }
    if (origem !== ORIGEM_CAIXA) return e.next()

    var lancId = String(rec.id || '')
    if (!lancId) return e.next()

    var movs = []
    try {
      movs = $app.findRecordsByFilter('movimentacoes_caixa', 'lancamento_id = {:id}', '', 1, 0, {
        id: lancId,
      })
    } catch (errBusca) {
      console.log('[caixa_espelho] erro_busca=' + String(errBusca))
      return e.next()
    }
    if (!movs || !movs.length) return e.next()

    var mov = movs[0]

    var ativo = true
    var aguardando = false
    try {
      ativo = rec.get('ativo') !== false
    } catch (_) {
      ativo = true
    }
    try {
      aguardando = rec.get('aguardando_aprovacao') === true
    } catch (_) {
      aguardando = false
    }

    var desejado = 'aprovado'
    if (ativo === false) desejado = 'rejeitado'
    else if (aguardando === true) desejado = 'pendente'

    var atual = ''
    try {
      atual = String(mov.get('status') || '')
    } catch (_) {
      atual = ''
    }
    if (atual === desejado) return e.next()

    try {
      mov.set('status', desejado)
      $app.save(mov)
      console.log(
        '[caixa_espelho] mov=' + String(mov.id) + ' status=' + desejado + ' lanc=' + lancId,
      )
    } catch (errSave) {
      console.log('[caixa_espelho] erro_save=' + String(errSave))
    }
  } catch (errH) {
    console.log('[caixa_espelho] erro: ' + String(errH))
  }

  return e.next()
}, 'lancamentos')
