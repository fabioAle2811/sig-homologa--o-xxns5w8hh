// pocketbase/hooks/estornar_transferencia.js
// Server-side route: POST /backend/v1/estornar-transferencia
// Endpoint atômico para estorno de transferências entre contas bancárias (lancamentos).
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - Transação atômica via $app.runInTransaction
// - Mensagens de erro em PT-BR sem detalhes técnicos

routerAdd(
  'POST',
  '/backend/v1/estornar-transferencia',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var round2 = function (num) {
      return Math.round(Number(num) * 100) / 100
    }

    try {
      var body = e.requestInfo().body || {}
      var transferenciaId = toStr(body.transferenciaId)

      if (!transferenciaId) {
        return e.json(400, {
          success: false,
          message: 'Identificador da transferência não informado.',
        })
      }

      var deletedIds = []

      $app.runInTransaction((txApp) => {
        // 1. Busca todos os lançamentos com esse transferencia_id
        var records = txApp.findRecordsByFilter(
          'lancamentos',
          'transferencia_id = {:tid}',
          '',
          10,
          0,
          { tid: transferenciaId },
        )

        if (!records || records.length !== 2) {
          throw new Error('A transferência deve possuir exatamente 2 lançamentos vinculados.')
        }

        var debitoRec = null
        var creditoRec = null

        for (var i = 0; i < records.length; i++) {
          var rec = records[i]
          var nat = rec.getString('natureza')
          if (nat === 'Debito' && !debitoRec) {
            debitoRec = rec
          } else if (nat === 'Credito' && !creditoRec) {
            creditoRec = rec
          }
        }

        if (!debitoRec || !creditoRec) {
          throw new Error('A transferência deve conter um lançamento de débito e um de crédito.')
        }

        var valDebito = round2(debitoRec.getFloat('valor'))
        var valCredito = round2(creditoRec.getFloat('valor'))
        if (valDebito !== valCredito) {
          throw new Error('Os valores de débito e crédito da transferência são divergentes.')
        }

        var dataDebito = toStr(debitoRec.getString('data')).slice(0, 10)
        var dataCredito = toStr(creditoRec.getString('data')).slice(0, 10)
        if (dataDebito && dataCredito && dataDebito !== dataCredito) {
          throw new Error('As datas dos lançamentos da transferência são divergentes.')
        }

        // Validação de conciliação: se algum estiver conciliado, exige desconciliação prévia
        if (debitoRec.getBool('conciliado') || creditoRec.getBool('conciliado')) {
          throw new Error('Desconcilie a transferência antes de estornar.')
        }

        // 2. Para cada registro, limpa vínculos em movimentos_extrato caso algum aponte para ele
        var pair = [debitoRec, creditoRec]
        for (var p = 0; p < pair.length; p++) {
          var item = pair[p]
          var movsVinculados = txApp.findRecordsByFilter(
            'movimentos_extrato',
            'conciliado_com = {:id}',
            '',
            10,
            0,
            { id: item.id },
          )

          if (movsVinculados && movsVinculados.length > 0) {
            for (var m = 0; m < movsVinculados.length; m++) {
              var mov = movsVinculados[m]
              mov.set('conciliado_com', null)
              mov.set('conciliado_via', null)
              mov.set('conciliado_por', '')
              txApp.save(mov)
            }
            item.set('conciliado', false)
            txApp.save(item)
          }
        }

        // 3. Deleta ambos os lançamentos
        txApp.delete(debitoRec)
        txApp.delete(creditoRec)

        deletedIds.push(debitoRec.id)
        deletedIds.push(creditoRec.id)
      })

      return e.json(200, {
        success: true,
        message: 'Transferência estornada com sucesso.',
        transferencia_id: transferenciaId,
        deleted_ids: deletedIds,
      })
    } catch (err) {
      var errMessage = 'Não foi possível estornar a transferência.'
      if (err && err.message) {
        var msg = String(err.message)
        if (
          msg.indexOf('Desconcilie a transferência antes de estornar.') !== -1 ||
          msg.indexOf('A transferência deve possuir exatamente 2 lançamentos vinculados.') !== -1 ||
          msg.indexOf('A transferência deve conter um lançamento de débito e um de crédito.') !==
            -1 ||
          msg.indexOf('Os valores de débito e crédito da transferência são divergentes.') !== -1 ||
          msg.indexOf('As datas dos lançamentos da transferência são divergentes.') !== -1
        ) {
          errMessage = msg
        }
      }

      console.error('[estornar_transferencia] Erro ao estornar:', err)
      return e.json(400, {
        success: false,
        message: errMessage,
      })
    }
  },
  $apis.requireAuth(),
)
