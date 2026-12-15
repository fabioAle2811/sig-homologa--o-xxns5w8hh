/// <reference path="../pb_data/types.d.ts" />
// 1733000046_hades_exclusao_e_filial_lancamentos.js
//
// CERBERO RULES SYNC — decisões do dono em 15/12/2026 (frente Lançamentos, onda 1):
//   1. Exclusão: lançamento não pago e não conciliado pode ser editado e excluído;
//      pago ou conciliado não se exclui. Trava no servidor (lancamentos_exclusao_guard.js)
//      e na rota do rateio (lancamentos_rateio_delete.js).
//   2. Filial sem padrão: lançamento novo nasce sem filial e o usuário escolhe; o salvamento
//      recusa filial não resolvida pelo cadastro; a importação de XML não casa filial pelo
//      nome do destinatário (só CNPJ).
// Só regras (nenhuma estrutura). Idempotente; roda em banco vazio. Down devolve o texto
// anterior do rateio e remove as duas regras novas.

migrate(
  (app) => {
    const ORIGEM = 'decisão do dono 15/12/2026 — frente Lançamentos, onda 1'
    const col = app.findCollectionByNameOrId('regras_negocio')
    const REGRAS = [
      {
        modulo: 'Lancamentos',
        titulo: 'Exclusão de lançamento: só o não pago e não conciliado',
        regra:
          'DADO um lançamento, QUANDO alguém pede a exclusão (tela, API ou console do navegador), ENTÃO ela só acontece se o lançamento NÃO estiver liquidado (pago) e NÃO estiver conciliado; ' +
          'pago ou conciliado é recusado com 400 e a orientação de desconciliar e reabrir antes (hierarquia de consistência dos estados). ' +
          'A trava mora no servidor (lancamentos_exclusao_guard.js, onRecordDeleteRequest) e na rota DELETE /backend/v1/lancamentos/rateio; rotinas internas do servidor (consolidação de vendas, CMV, ingestões) não passam pelo portão da API. ' +
          'A exclusão permitida estorna o estoque (lancamentos_custo_movel, after-delete): o lançamento sai, o movimento fica no Kardex com seu estorno. ' +
          '"Nada se apaga" vale para movimento de estoque e histórico; lançamento não pago e não conciliado é rascunho do financeiro e pode sair.',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Rateio entre filiais — exclusão atômica',
        regra:
          'DADO um rateio criado entre filiais com registro mestre e parcelas vinculadas por origem_rateio, QUANDO o usuário aciona a ação Excluir rateio completo em uma parcela, ENTÃO o sistema chama o DELETE /backend/v1/lancamentos/rateio com o id do mestre, apagando o mestre e todas as parcelas numa única transação, sem deixar parcela órfã, e a exclusão individual de uma parcela permanece permitida pelo fluxo normal. ' +
          'Desde 15/12/2026: se o mestre ou QUALQUER parcela estiver liquidado ou conciliado, a rota recusa (400) e nada é apagado.',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Lançamento novo nasce sem filial; filial nunca por nome',
        regra:
          'DADO o modal de lançamento, QUANDO um lançamento novo é aberto, ENTÃO o campo filial nasce VAZIO e o usuário escolhe (não existe filial padrão); ' +
          'QUANDO salva (lote ou série "Sempre"), ENTÃO a filial escolhida tem de resolver para um id do cadastro Filiais, senão o salvamento é recusado com "Escolha a filial do lançamento antes de salvar" — sem cair em Santo Disco e sem deduzir por trecho de nome; ' +
          'QUANDO importa XML, ENTÃO a filial só é preenchida pelo CNPJ do destinatário (exato ou mascarado); casar pelo nome/razão social foi removido e, sem CNPJ que case, a filial fica vazia para escolha. ' +
          'O campo destino (select legado Santo Disco | Spazio | BSide) fica vazio quando a filial não é uma dessas três, nunca preenchido com Santo Disco de reserva. ' +
          'Lançamentos é função de administradores e gestores da Matriz (ADCen).',
      },
    ]
    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: r.modulo,
          t: r.titulo,
        })
      } catch (_) {
        rec = new Record(col)
        rec.set('modulo', r.modulo)
        rec.set('titulo', r.titulo)
        rec.set('filial', '')
      }
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      app.save(rec)
    }
    console.log('[1733000046] regras sincronizadas: ' + REGRAS.length)
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Lancamentos',
        t: 'Rateio entre filiais — exclusão atômica',
      })
      rec.set(
        'regra',
        'DADO um rateio criado entre filiais com registro mestre e parcelas vinculadas por origem_rateio, QUANDO o usuário aciona a ação Excluir rateio completo em uma parcela, ENTÃO o sistema chama o DELETE /backend/v1/lancamentos/rateio com o id do mestre, apagando o mestre e todas as parcelas numa única transação, sem deixar parcela órfã, e a exclusão individual de uma parcela permanece permitida pelo fluxo normal.',
      )
      rec.set('origem', 'v0.0.1143')
      app.save(rec)
    } catch (_) {}
    const remover = [
      { m: 'Lancamentos', t: 'Exclusão de lançamento: só o não pago e não conciliado' },
      { m: 'Lancamentos', t: 'Lançamento novo nasce sem filial; filial nunca por nome' },
    ]
    for (let i = 0; i < remover.length; i++) {
      try {
        app.delete(
          app.findFirstRecordByFilter(
            'regras_negocio',
            'modulo = {:m} && titulo = {:t}',
            remover[i],
          ),
        )
      } catch (_) {}
    }
  },
)
