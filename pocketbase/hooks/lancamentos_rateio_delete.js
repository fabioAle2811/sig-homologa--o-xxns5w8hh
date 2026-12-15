// Server-side route: DELETE /backend/v1/lancamentos/rateio/{id}
// Exclui lançamento rateado (registro mestre e todas as suas parcelas) em transação única.
// Requer autenticação ($apis.requireAuth()).
//
// Regras JSVM do PocketBase:
// - Toda a lógica auxiliar deve viver inline no callback (nenhuma função auxiliar top-level pode ser referenciada dentro do callback).
// - Atomicidade com $app.runInTransaction.
// - Mensagens de erro em PT-BR sem detalhes técnicos vazados.

routerAdd(
  'DELETE',
  '/backend/v1/lancamentos/rateio/{id}',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    try {
      var mestreId = toStr(e.request.pathValue('id'))
      if (!mestreId) {
        return e.json(400, {
          success: false,
          message: 'Identificador do rateio não fornecido.',
        })
      }

      // Buscar mestre
      var mestreRec = null
      try {
        mestreRec = $app.findRecordById('lancamentos', mestreId)
      } catch (_) {
        mestreRec = null
      }

      if (!mestreRec) {
        return e.json(404, {
          success: false,
          message: 'Registro de rateio não encontrado.',
        })
      }

      var isMaster = mestreRec.getBool
        ? mestreRec.getBool('is_rateio_master')
        : Boolean(mestreRec.get('is_rateio_master'))

      if (!isMaster) {
        return e.json(400, {
          success: false,
          message: 'O registro informado não é um registro mestre de rateio.',
        })
      }

      // Buscar parcelas vinculadas pelo campo origem_rateio
      var safeId = mestreId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      var filterParcelas = 'origem_rateio = "' + safeId + '"'
      var parcelas = []
      try {
        parcelas = $app.findRecordsByFilter('lancamentos', filterParcelas, '', 500, 0)
      } catch (errParcelas) {
        console.error('[lancamentos-rateio-delete] Erro ao buscar parcelas:', errParcelas)
        parcelas = []
      }

      // Trava (decisão do dono 15/12/2026): rateio com qualquer parte paga ou conciliada
      // não se exclui. Desconcilie e reabra antes.
      var todosRateio = parcelas.concat([mestreRec])
      for (var t = 0; t < todosRateio.length; t++) {
        var rt = todosRateio[t]
        if (rt.getBool('liquidado') || rt.getBool('conciliado')) {
          console.log('[lancamentos-rateio-delete] bloqueado=true id=' + rt.id)
          return e.json(400, {
            success: false,
            message:
              'Este rateio tem parte paga ou conciliada e não pode ser excluído. Desconcilie e reabra o pagamento antes.',
          })
        }
      }

      var totalExcluidos = 0

      $app.runInTransaction((txApp) => {
        // 1. Excluir todas as parcelas
        for (var i = 0; i < parcelas.length; i++) {
          txApp.delete(parcelas[i])
          totalExcluidos++
        }

        // 2. Excluir o mestre
        txApp.delete(mestreRec)
        totalExcluidos++
      })

      return e.json(200, {
        success: true,
        message: 'Rateio e parcelas excluídos com sucesso.',
        totalExcluidos: totalExcluidos,
      })
    } catch (err) {
      console.error('[lancamentos-rateio-delete] Erro ao excluir rateio:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível excluir o rateio.',
      })
    }
  },
  $apis.requireAuth(),
)
