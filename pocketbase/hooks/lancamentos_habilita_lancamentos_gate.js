// pocketbase/hooks/lancamentos_habilita_lancamentos_gate.js
//
// Gate de validação de habilitação para lançamentos na coleção "lancamentos":
// Bloqueia lançamento cuja conta esteja desabilitada para lançamentos (habilita_lancamentos === false).
// Protege dados históricos: em updates onde a referência da conta não foi alterada, a operação é permitida.
//
// JSVM PocketBase (Goja):
// - JS puro, sem TypeScript.
// - Callbacks isolados.
// - NADA top-level referenciado dentro dos callbacks de evento.
// - Handler inteiro em try/catch, sem expor stack trace.
// - Log com prefixo [gate_habilita_lancamentos] nomeando o id do lançamento, o código da conta e status.
// - Nunca mutar nenhum campo — só validar.

onRecordCreateRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    var lancamentoId = String(record.id || '(novo)')

    var contaId = String(
      (record.getString
        ? record.getString('conta')
        : record.get
          ? record.get('conta')
          : record.conta) || '',
    ).trim()

    if (!contaId) {
      return e.next()
    }

    var contaRecord = null
    try {
      contaRecord = $app.findRecordById('plano_contas_itens', contaId)
    } catch (_) {
      contaRecord = null
    }

    // Quando o registro da conta não for encontrado, permita
    if (!contaRecord) {
      return e.next()
    }

    var contaCodigo = String(contaRecord.get('codigo') || '')
    var habilitaLancamentos = contaRecord.get('habilita_lancamentos')

    if (habilitaLancamentos === false) {
      console.log(
        '[gate_habilita_lancamentos] lancamento_id=' +
          lancamentoId +
          ' conta_codigo=' +
          contaCodigo +
          ' bloqueado=true',
      )
      throw new BadRequestError(
        'Esta conta não está habilitada para lançamentos. Habilite no Plano de Contas antes de registrar.',
      )
    }

    console.log(
      '[gate_habilita_lancamentos] lancamento_id=' +
        lancamentoId +
        ' conta_codigo=' +
        contaCodigo +
        ' bloqueado=false',
    )
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    // Nao e bug deste gate: a gravacao em si falhou (ex.: campo obrigatorio
    // ausente). Antes o log dizia "erro inesperado" e parecia defeito do gate.
    console.error(
      '[gate_habilita_lancamentos] gravacao recusada em onRecordCreateRequest (nao e bug do gate): ' +
        String(err),
    )
    // NUNCA engolir erro de gravacao: sem este throw o PocketBase devolve
    // HTTP 200 com corpo vazio e o app acha que salvou (defeito 08/12/2026).
    throw err
  }

  return e.next()
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    var lancamentoId = String(record.id || '')

    var novaContaId = String(
      (record.getString
        ? record.getString('conta')
        : record.get
          ? record.get('conta')
          : record.conta) || '',
    ).trim()

    if (!novaContaId) {
      return e.next()
    }

    // Escape hatch: se é update e a conta não mudou, protege dados históricos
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
      var contaAnterior = String(
        (antes.getString
          ? antes.getString('conta')
          : antes.get
            ? antes.get('conta')
            : antes.conta) || '',
      ).trim()

      if (contaAnterior && contaAnterior === novaContaId) {
        return e.next()
      }
    }

    var contaRecord = null
    try {
      contaRecord = $app.findRecordById('plano_contas_itens', novaContaId)
    } catch (_) {
      contaRecord = null
    }

    // Quando o registro da conta não for encontrado, permita
    if (!contaRecord) {
      return e.next()
    }

    var contaCodigo = String(contaRecord.get('codigo') || '')
    var habilitaLancamentos = contaRecord.get('habilita_lancamentos')

    if (habilitaLancamentos === false) {
      console.log(
        '[gate_habilita_lancamentos] lancamento_id=' +
          lancamentoId +
          ' conta_codigo=' +
          contaCodigo +
          ' bloqueado=true',
      )
      throw new BadRequestError(
        'Esta conta não está habilitada para lançamentos. Habilite no Plano de Contas antes de registrar.',
      )
    }

    console.log(
      '[gate_habilita_lancamentos] lancamento_id=' +
        lancamentoId +
        ' conta_codigo=' +
        contaCodigo +
        ' bloqueado=false',
    )
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error(
      '[gate_habilita_lancamentos] gravacao recusada em onRecordUpdateRequest (nao e bug do gate): ' +
        String(err),
    )
    // NUNCA engolir erro de gravacao: sem este throw o PocketBase devolve
    // HTTP 200 com corpo vazio e o app acha que salvou (defeito 08/12/2026).
    throw err
  }

  return e.next()
}, 'lancamentos')
