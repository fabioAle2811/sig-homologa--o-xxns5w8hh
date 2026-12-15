// Server-side route: POST /backend/v1/conciliar-sem-extrato
// Conciliação MANUAL sem movimento de extrato (fatura de cartão de crédito).
//
// Caso de uso (Fábio, 11/12/2026): dois lançamentos do sistema — um crédito e
// um débito da fatura do cartão que se anulam — precisam ser conciliados entre
// si ANTES de o extrato do cartão ser importado. Nenhum movimento bancário
// existe para o período, então o endpoint tradicional /conciliar-movimento
// (que exige movimento_id) não se aplica.
//
// Parâmetros no body JSON:
// - lancamentos_ids (array de strings, obrigatório): IDs dos lançamentos a
//   conciliar. Devem fechar em zero (soma líquida assinada ±0,01) e pertencer
//   à mesma conta de liquidação/pagamento informada.
// - conta_id (string, obrigatório): conta bancária do contexto da tela
//   (valida que os lançamentos pertencem a ela).
// - conciliado_por (string, opcional): descrição do autor.
//
// Grava: lancamentos.conciliado = true, conciliado_via = 'manual',
// conciliado_mov_id = 'sem_movimento' (sentinela legível).
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - try/catch defensivo
// - Mensagens de erro em PT-BR sem detalhes técnicos

routerAdd(
  'POST',
  '/backend/v1/conciliar-sem-extrato',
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
      var body = e.requestInfo().body || {}
      var conciliadoPor = toStr(body.conciliado_por) || 'manual (sem extrato)'
      var contaContextoId = toStr(body.conta_id)

      if (!contaContextoId) {
        return e.json(400, {
          success: false,
          message: 'Conta bancária do contexto não informada.',
        })
      }

      // Normaliza lista de IDs dos lançamentos
      var lancamentosIdsList = []
      if (Array.isArray(body.lancamentos_ids)) {
        for (var i = 0; i < body.lancamentos_ids.length; i++) {
          var idItem = toStr(body.lancamentos_ids[i])
          if (idItem && lancamentosIdsList.indexOf(idItem) === -1) {
            lancamentosIdsList.push(idItem)
          }
        }
      }

      if (lancamentosIdsList.length < 2) {
        return e.json(400, {
          success: false,
          message:
            'A conciliação sem movimento de extrato exige ao menos 2 lançamentos (crédito e débito que se anulam).',
        })
      }

      // 1. Busca e valida os lançamentos
      var records = []
      for (var r = 0; r < lancamentosIdsList.length; r++) {
        var rec = null
        try {
          rec = $app.findRecordById('lancamentos', lancamentosIdsList[r])
        } catch (_) {
          rec = null
        }
        if (!rec) {
          return e.json(404, {
            success: false,
            message: 'Lançamento não encontrado (' + lancamentosIdsList[r] + ').',
          })
        }

        if (rec.getBool('conciliado')) {
          return e.json(409, {
            success: false,
            message:
              'O lançamento "' +
              (toStr(rec.getString('descricao')) || rec.id) +
              '" já se encontra conciliado. Desconcilie primeiro se quiser refazer.',
          })
        }

        records.push(rec)
      }

      // 2. Soma líquida assinada deve fechar em zero (±0,01) — mesma matemática
      // da passada 8 de encontrarParesEGruposConciliacao (frontend).
      var somaCents = 0
      for (var s = 0; s < records.length; s++) {
        var rawVal = Number(records[s].get('valor') || 0)
        var absCents = Math.round(Math.abs(rawVal) * 100)
        somaCents += toStr(records[s].getString('tipo')) === 'Credito' ? absCents : -absCents
      }
      if (Math.abs(somaCents) > 1) {
        return e.json(409, {
          success: false,
          message:
            'A soma dos lançamentos selecionados não fecha em zero — crédito e débito precisam se anular para conciliar sem movimento de extrato.',
        })
      }

      // 3. Todos os lançamentos devem pertencer à conta bancária do contexto
      // (conta_liquidacao OU conta_pagamento).
      for (var c = 0; c < records.length; c++) {
        var contaLanc =
          toStr(records[c].getString('conta_liquidacao')) ||
          toStr(records[c].getString('conta_pagamento'))
        if (contaLanc && contaLanc !== contaContextoId) {
          return e.json(409, {
            success: false,
            message:
              'O lançamento "' +
              (toStr(records[c].getString('descricao')) || records[c].id) +
              '" pertence a outra conta bancária.',
          })
        }
      }

      // 4. Grava a conciliação manual em cada lançamento.
      var reconciledIds = []
      for (var g = 0; g < records.length; g++) {
        var lanc = records[g]
        lanc.set('conciliado', true)
        lanc.set('conciliado_via', 'manual')
        lanc.set('conciliado_por', conciliadoPor)
        lanc.set('conciliado_mov_id', 'sem_movimento')
        $app.save(lanc)
        reconciledIds.push(lanc.id)
      }

      return e.json(200, {
        success: true,
        message: 'Lançamentos conciliados com sucesso (sem movimento de extrato).',
        data: {
          lancamentos_ids: reconciledIds,
          conciliado_via: 'manual',
          conciliado: true,
        },
      })
    } catch (err) {
      console.error('Erro na conciliação sem extrato:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível processar a conciliação.',
      })
    }
  },
  $apis.requireAuth(),
)
