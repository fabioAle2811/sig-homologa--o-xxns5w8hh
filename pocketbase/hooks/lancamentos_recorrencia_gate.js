// pocketbase/hooks/lancamentos_recorrencia_gate.js
//
// Gate de validação de recorrência na coleção "lancamentos":
// Bloqueia marcação de recorrência 'Sempre' quando a conta do lançamento não está habilitada para recorrência.
// 'Mais de uma vez' e 'Nao se repete' continuam funcionando inalterados.
//
// No UPDATE, o gate só vale quando recorrencia está sendo MARCADA como 'Sempre' (ou a conta troca
// com 'Sempre' já marcado): updates que não alteram recorrencia nem conta (ex. toggle de validado,
// conciliação, liquidação) passam direto, mesmo se o registro já nasceu 'Sempre' numa conta não
// habilitada — estado legado não pode travar o ciclo de vida do lançamento.
//
// JSVM PocketBase (Goja):
// - JS puro, sem TypeScript.
// - Callbacks isolados.
// - NADA top-level referenciado dentro dos callbacks de evento.
// - Só as falhas DA validação deste gate são envolvidas em try/catch. O e.next() fica FORA do try,
//   para que erros de outros hooks (ex. permissoes_enforcement, gate de filial) propaguem com a
//   mensagem original, sem serem mascarados por esta validação.
// - Log com prefixo [gate_recorrencia] nomeando o id do lançamento, o código da conta e se foi bloqueado ou não.
// - Nunca mutar nenhum campo — só validar.

onRecordCreateRequest((e) => {
  try {
    var record = e.record
    var recorrenciaVal = ''
    if (record) {
      recorrenciaVal = String(
        (record.getString
          ? record.getString('recorrencia')
          : record.get
            ? record.get('recorrencia')
            : record.recorrencia) || '',
      ).trim()
    }

    // Só valida quando a recorrência é exatamente 'Sempre'
    if (record && recorrenciaVal === 'Sempre') {
      var lancamentoId = String(record.id || '(novo)')

      var contaId = String(
        (record.getString
          ? record.getString('conta')
          : record.get
            ? record.get('conta')
            : record.conta) || '',
      ).trim()

      var contaRecord = null
      if (contaId) {
        try {
          contaRecord = $app.findRecordById('plano_contas_itens', contaId)
        } catch (_) {
          contaRecord = null
        }
      }

      if (!contaRecord) {
        console.log(
          '[gate_recorrencia] lancamento_id=' +
            lancamentoId +
            ' conta_codigo=(inexistente) bloqueado=true',
        )
        throw new BadRequestError('Não foi possível validar a conta deste lançamento.')
      }

      var contaCodigo = String(contaRecord.get('codigo') || '')
      var habilitaRecorrencia = Boolean(contaRecord.get('habilita_recorrencia'))

      if (!habilitaRecorrencia) {
        console.log(
          '[gate_recorrencia] lancamento_id=' +
            lancamentoId +
            ' conta_codigo=' +
            contaCodigo +
            ' bloqueado=true',
        )
        throw new BadRequestError(
          'Esta conta não está habilitada para recorrência. Habilite no Plano de Contas antes de marcar como recorrente.',
        )
      }

      console.log(
        '[gate_recorrencia] lancamento_id=' +
          lancamentoId +
          ' conta_codigo=' +
          contaCodigo +
          ' bloqueado=false',
      )
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[gate_recorrencia] erro inesperado em onRecordCreateRequest:', err)
    throw new BadRequestError('Não foi possível validar a conta deste lançamento.')
  }

  return e.next()
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  try {
    var record = e.record
    var recorrenciaVal = ''
    if (record) {
      recorrenciaVal = String(
        (record.getString
          ? record.getString('recorrencia')
          : record.get
            ? record.get('recorrencia')
            : record.recorrencia) || '',
      ).trim()
    }

    // Só valida quando a recorrência é exatamente 'Sempre'
    if (record && recorrenciaVal === 'Sempre') {
      var lancamentoId = String(record.id || '')

      // Escape hatch: se é update e nem recorrencia nem conta mudaram, não re-valida estado legado
      var pularValidacao = false
      var antes = null
      try {
        if (typeof record.original === 'function') {
          antes = record.original()
        }
      } catch (_) {
        antes = null
      }

      if (!antes && lancamentoId) {
        try {
          antes = $app.findRecordById('lancamentos', lancamentoId)
        } catch (_) {
          antes = null
        }
      }

      if (antes) {
        var recorrenciaAnterior = String(
          (antes.getString
            ? antes.getString('recorrencia')
            : antes.get
              ? antes.get('recorrencia')
              : antes.recorrencia) || '',
        ).trim()

        if (recorrenciaAnterior === 'Sempre') {
          var contaAnterior = String(
            (antes.getString
              ? antes.getString('conta')
              : antes.get
                ? antes.get('conta')
                : antes.conta) || '',
          ).trim()

          var novaContaIdPre = String(
            (record.getString
              ? record.getString('conta')
              : record.get
                ? record.get('conta')
                : record.conta) || '',
          ).trim()

          if (!contaAnterior || contaAnterior === novaContaIdPre) {
            pularValidacao = true
          }
        }
      }

      if (!pularValidacao) {
        var contaId = String(
          (record.getString
            ? record.getString('conta')
            : record.get
              ? record.get('conta')
              : record.conta) || '',
        ).trim()

        var contaRecord = null
        if (contaId) {
          try {
            contaRecord = $app.findRecordById('plano_contas_itens', contaId)
          } catch (_) {
            contaRecord = null
          }
        }

        if (!contaRecord) {
          console.log(
            '[gate_recorrencia] lancamento_id=' +
              lancamentoId +
              ' conta_codigo=(inexistente) bloqueado=true',
          )
          throw new BadRequestError('Não foi possível validar a conta deste lançamento.')
        }

        var contaCodigo = String(contaRecord.get('codigo') || '')
        var habilitaRecorrencia = Boolean(contaRecord.get('habilita_recorrencia'))

        if (!habilitaRecorrencia) {
          console.log(
            '[gate_recorrencia] lancamento_id=' +
              lancamentoId +
              ' conta_codigo=' +
              contaCodigo +
              ' bloqueado=true',
          )
          throw new BadRequestError(
            'Esta conta não está habilitada para recorrência. Habilite no Plano de Contas antes de marcar como recorrente.',
          )
        }

        console.log(
          '[gate_recorrencia] lancamento_id=' +
            lancamentoId +
            ' conta_codigo=' +
            contaCodigo +
            ' bloqueado=false',
        )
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
    console.error('[gate_recorrencia] erro inesperado em onRecordUpdateRequest:', err)
    throw new BadRequestError('Não foi possível validar a conta deste lançamento.')
  }

  return e.next()
}, 'lancamentos')
