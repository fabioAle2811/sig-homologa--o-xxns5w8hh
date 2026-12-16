// pocketbase/hooks/lancamentos_exclusao_guard.js
//
// TRAVA DE EXCLUSÃO NO SERVIDOR (decisão do dono, 15/12/2026 — frente Lançamentos, onda 1)
//
// Regra: lançamento NÃO pago e NÃO conciliado pode ser editado e excluído.
// Lançamento liquidado ou conciliado NÃO se exclui: primeiro desconcilia, depois reabre
// (hierarquia de consistência dos estados, Hades v0.0.1316).
//
// Por que no servidor: até 15/12 a condição existia só na tela (barra de seleção em massa,
// filtro `liquidado !== true`). A coleção aceitava DELETE de qualquer usuário logado pela
// API — inclusive de lançamento pago, pelo console do navegador.
//
// Alcance: onRecordDeleteRequest só dispara para exclusões que chegam pela API REST.
// Rotinas internas do servidor ($app.delete em consolidação de vendas, CMV, ingestões)
// não passam por aqui. A rota de rateio tem a mesma checagem dentro dela.
//
// A exclusão permitida continua estornando o estoque (lancamentos_custo_movel.js,
// onRecordAfterDeleteSuccess).
//
// JSVM Goja: lógica inline; e.next() no caminho de sucesso; erro inesperado relança.

onRecordDeleteRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    var liquidado = record.getBool ? record.getBool('liquidado') : Boolean(record.get('liquidado'))
    var conciliado = record.getBool
      ? record.getBool('conciliado')
      : Boolean(record.get('conciliado'))

    if (liquidado || conciliado) {
      var estado =
        conciliado && liquidado ? 'pago e conciliado' : conciliado ? 'conciliado' : 'pago'
      console.log(
        '[lancamentos_exclusao_guard] bloqueado=true id=' + record.id + ' estado=' + estado,
      )
      throw new BadRequestError(
        'Lançamento ' +
          estado +
          ' não pode ser excluído. Desconcilie e reabra o pagamento antes de excluir.',
      )
    }

    // COMPENSAÇÃO (16/12/2026): settlement_itens tem relação OBRIGATÓRIA com o lançamento.
    // Sem esta checagem o banco recusava com "Failed to delete record... required relation
    // reference" e a tela mostrava só "Não foi possível excluir". Agora diz qual compensação.
    var itensComp = []
    try {
      itensComp = e.app.findRecordsByFilter('settlement_itens', 'lancamento = {:id}', '', 1, 0, {
        id: record.id,
      })
    } catch (_) {
      itensComp = []
    }
    if (itensComp && itensComp.length > 0) {
      var refComp = ''
      var statusComp = ''
      try {
        var comp = e.app.findRecordById('settlements', itensComp[0].getString('settlement'))
        refComp = String(comp.getString('referencia') || comp.id)
        statusComp = String(comp.getString('status') || '')
      } catch (_) {
        refComp = itensComp[0].getString('settlement')
      }
      console.log(
        '[lancamentos_exclusao_guard] bloqueado=true id=' + record.id + ' compensacao=' + refComp,
      )
      throw new BadRequestError(
        'Lançamento faz parte da compensação ' +
          refComp +
          (statusComp ? ' (' + statusComp + ')' : '') +
          '. Cancele a compensação e remova este item dela antes de excluir.',
      )
    }

    console.log('[lancamentos_exclusao_guard] bloqueado=false id=' + record.id)
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[lancamentos_exclusao_guard] erro inesperado:', err)
    throw err
  }

  return e.next()
}, 'lancamentos')
