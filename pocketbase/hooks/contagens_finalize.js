// Server-side route: POST /backend/v1/contagens/finalize
//
// Finaliza uma contagem. NÃO altera saldo (fase 2, 14/12/2026 — ver Passo C abaixo).
// O cabeçalho de passos abaixo é o desenho original; o Passo C foi substituído.
//
// Passos:
//   Passo A — Validar Contagem:
//     - contagemId obrigatório.
//     - Ler registro em contagens. Se não existir: 404 "Contagem nao encontrada."
//     - Se status for "Finalizada" ou "Conferida": 400 "Esta contagem ja foi finalizada."
//   Passo B — Validar Itens:
//     - Ler registros de contagem_itens onde contagem = contagemId.
//     - Contar quantos têm conferido != true.
//     - Se houver não conferidos: 400 "Nao e possivel finalizar: X itens ainda nao foram conferidos."
//     - Nenhuma alteração se a validação falhar.
//   Passo C — Aplicar Ajustes:
//     - Em transação atômica ($app.runInTransaction):
//       - Para cada item com conferido = true:
//         - sku = item.getString('sku')
//         - Atualizar SKU: estoque_atual = item.get('estoque_fisico')
//         - Atualizar item: processado = true (ou 1)
//   Passo D — Atualizar Contagem:
//     - status = "Finalizada"
//     - itens_conferidos = total de itens
//     - dataContagem = today (YYYY-MM-DD) se ainda não preenchido
//   Passo E — Resposta:
//     - JSON: { contagemId, totalItens, itensAjustados }

routerAdd(
  'POST',
  '/backend/v1/contagens/finalize',
  (e) => {
    // a) Authenticate user
    const authRecord = e.auth
    if (!authRecord) {
      return e.json(401, { message: 'Não autorizado' })
    }

    try {
      const info = e.requestInfo()
      const body = info.body || {}
      const contagemId = String(body.contagemId || body.id || '').trim()

      if (!contagemId) {
        return e.json(400, { message: 'ID da contagem é obrigatório.' })
      }

      // Passo A — VALIDAR CONTAGEM
      let contagemRecord = null
      try {
        contagemRecord = $app.findRecordById('contagens', contagemId)
      } catch (_) {
        return e.json(404, { message: 'Contagem nao encontrada.' })
      }

      const currentStatus = contagemRecord.getString('status')
      if (currentStatus === 'Finalizada' || currentStatus === 'Conferida') {
        return e.json(400, { message: 'Esta contagem ja foi finalizada.' })
      }

      // Passo B — VALIDAR ITENS
      let itens = []
      try {
        itens = $app.findRecordsByFilter(
          'contagem_itens',
          'contagem = {:cid}',
          'ordem,created',
          0,
          0,
          { cid: contagemId },
        )
      } catch (err) {
        console.log('[contagens_finalize] erro ao buscar itens da contagem', String(err))
        return e.json(500, { message: 'Nao foi possivel carregar os itens da contagem.' })
      }

      const totalItens = itens.length
      let naoConferidos = 0
      for (let i = 0; i < itens.length; i++) {
        if (!itens[i].getBool('conferido')) {
          naoConferidos++
        }
      }

      if (naoConferidos > 0) {
        return e.json(400, {
          message:
            'Nao e possivel finalizar: ' + naoConferidos + ' itens ainda nao foram conferidos.',
        })
      }

      // Passo C e D — FECHAR A CONTAGEM EM TRANSAÇÃO ATÔMICA
      //
      // FASE 2 da frente Lista de Compras (14/12/2026): esta rota NÃO escreve mais
      // estoque_atual. Antes, gravava o contado de UMA filial no saldo GLOBAL do item
      // (que é a soma das filiais) — apagando as outras filiais do espelho.
      // Regras Hades: "Inventário é o único movimento arbitrado, e só a contagem Mensal
      // o gera" e "Contagem Semanal não movimenta estoque".
      //   - Semanal: a leitura fica gravada em contagem_itens; saldo intocado.
      //   - Mensal: o ajuste de inventário nasce quando o gestor CONFERE a contagem
      //     (contagens_ajuste_estoque.js), na filial da contagem, por id.
      const itensAjustados = 0
      const tipoContagem = contagemRecord.getString('tipo') || 'Semanal'
      // fuso horário America/Sao_Paulo: UTC-3 — data de contagem é o dia de Brasília
      const today = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)

      $app.runInTransaction((txApp) => {
        for (let i = 0; i < itens.length; i++) {
          const item = itens[i]
          item.set('processado', 1)
          txApp.save(item)
        }

        contagemRecord.set('status', 'Finalizada')
        contagemRecord.set('itens_conferidos', totalItens)
        contagemRecord.set('total_itens', totalItens)
        if (!contagemRecord.getString('dataContagem')) {
          contagemRecord.set('dataContagem', today)
        }
        txApp.save(contagemRecord)
      })

      // Passo E — RESPOSTA
      return e.json(200, {
        contagemId: contagemId,
        totalItens: totalItens,
        itensAjustados: itensAjustados,
        tipo: tipoContagem,
        mensagem:
          tipoContagem === 'Mensal'
            ? 'Inventário finalizado. O saldo da filial é ajustado quando o gestor conferir a contagem.'
            : 'Contagem semanal finalizada. A leitura foi registrada; o saldo de estoque não muda.',
      })
    } catch (err) {
      console.log('[contagens_finalize] erro inesperado:', String(err))
      return e.json(500, { message: 'Nao foi possivel finalizar a contagem.' })
    }
  },
  $apis.requireAuth(),
)
