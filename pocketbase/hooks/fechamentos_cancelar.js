// Server-side route: POST /backend/v1/fechamentos/cancelar
// Cancelamento de fechamento de estoque por ID com auditoria e preservação de histórico.
//
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook.
// - Todas as funções auxiliares e variáveis inline dentro do callback do routerAdd.
// - Operações com banco em try/catch, logando com prefixo [fechamentos/cancelar].
// - Mensagens em Português do Brasil.
// - NENHUMA exclusão de registro (fechamentos_estoque ou fechamento_itens).
// - Histórico congelado permanece intacto.

routerAdd('POST', '/backend/v1/fechamentos/cancelar', (e) => {
  var logPrefix = '[fechamentos/cancelar]'

  try {
    var info = e.requestInfo()
    var body = (info && info.body) || {}

    // STEP 1 — IDENTIFICADOR E MOTIVO
    var fechamentoId = String(body.id || body.fechamento_id || '').trim()
    if (!fechamentoId) {
      return e.json(400, {
        sucesso: false,
        erro: 'O identificador do fechamento (id) é obrigatório.',
      })
    }

    var motivoParam = String(body.motivo || '').trim()

    // Identificação do usuário autenticado (se houver)
    var authRecord = (info && info.auth) || e.auth || null
    var usuarioId = ''
    if (authRecord) {
      usuarioId = String(authRecord.id || authRecord.getString('id') || '').trim()
    }
    if (!usuarioId) {
      usuarioId = String(body.usuario_id || body.usuario || 'sistema').trim()
    }

    // Carregar fechamento por id
    var fechamentoRec = null
    try {
      fechamentoRec = $app.findRecordById('fechamentos_estoque', fechamentoId)
    } catch (errFind) {
      fechamentoRec = null
    }

    if (!fechamentoRec) {
      return e.json(404, {
        sucesso: false,
        erro: 'Fechamento de estoque não encontrado.',
      })
    }

    var statusAtual = String(fechamentoRec.getString('status') || '').trim()
    var referencia = String(fechamentoRec.getString('referencia') || '').trim()
    var filialId = String(fechamentoRec.getString('filial') || '').trim()

    // Se já estiver cancelado, responder amigavelmente sem alterar nada
    if (statusAtual === 'Cancelado') {
      return e.json(200, {
        sucesso: true,
        ja_cancelado: true,
        mensagem: 'O fechamento de estoque já se encontra cancelado.',
        id: fechamentoId,
        status: 'Cancelado',
      })
    }

    // STEP 2 — CANCELAMENTO: Atualizar status e apensar em observacao
    // Prefixo: "Cancelado em" com data/hora, motivo e identificador do usuário
    var timestampStr = ''
    try {
      timestampStr = new Date().toISOString()
    } catch (_) {
      timestampStr = ''
    }

    var linhaCancelamento = 'Cancelado em ' + timestampStr + ' por ' + (usuarioId || 'desconhecido')
    if (motivoParam) {
      linhaCancelamento += ' - Motivo: ' + motivoParam
    }

    var obsAntiga = String(fechamentoRec.getString('observacao') || '').trim()
    var novaObservacao = obsAntiga ? obsAntiga + '\n' + linhaCancelamento : linhaCancelamento

    fechamentoRec.set('status', 'Cancelado')
    fechamentoRec.set('observacao', novaObservacao)

    try {
      $app.save(fechamentoRec)
    } catch (errSave) {
      console.error(
        logPrefix + ' Erro ao salvar fechamento cancelado id=' + fechamentoId + ':',
        errSave,
      )
      return e.json(500, {
        sucesso: false,
        erro: 'Erro interno ao atualizar o fechamento de estoque.',
      })
    }

    // STEP 3 — AUDIT: Log com prefixo [fechamentos/cancelar]
    console.log(
      logPrefix +
        ' id=' +
        fechamentoId +
        ' ref=' +
        referencia +
        ' filial=' +
        filialId +
        ' usuario=' +
        usuarioId,
    )

    return e.json(200, {
      sucesso: true,
      mensagem: 'Fechamento de estoque cancelado com sucesso.',
      id: fechamentoId,
      referencia: referencia,
      filial: filialId,
      status: 'Cancelado',
    })
  } catch (errGeral) {
    console.error(logPrefix + ' Falha inesperada durante a execução:', errGeral)
    return e.json(500, {
      sucesso: false,
      erro: 'Erro inesperado ao processar o cancelamento do fechamento de estoque.',
    })
  }
})
