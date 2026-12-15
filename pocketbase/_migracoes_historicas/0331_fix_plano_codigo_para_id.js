/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0331 — Correção do backfill do plano de contas (27/10/2026).
 *
 * ERRO: `plano_contas_padrao` é campo RELATION (espera o ID do registro em
 * plano_contas_itens), mas o backfill gravou o CÓDIGO da conta (1000012 etc.).
 * Prova: 2.126 registros com valor que não resolve para nenhuma conta.
 *
 * FIX: para cada código de conta folha usado no backfill, trocar o valor
 * código pelo ID real da conta. Idempotente: só toca em registros cujo valor
 * é exatamente o código; depois da 1ª execução não sobra nenhum.
 */

migrate(
  (app) => {
    const MIG = '[0331_fix_plano_codigo_para_id]'
    const CODIGOS = ['1000002', '1000003', '1000004', '1000005', '1000007', '1000010', '1000012']

    let total = 0
    for (let i = 0; i < CODIGOS.length; i++) {
      const cod = CODIGOS[i]
      try {
        const conta = app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c}', { c: cod })
        if (!conta) {
          console.log(MIG + ' conta ' + cod + ' não encontrada — pulando')
          continue
        }
        const res = app
          .db()
          .newQuery(
            'UPDATE fornecedores SET plano_contas_padrao = {:id} WHERE plano_contas_padrao = {:cod}',
          )
          .bind({ id: conta.id, cod: cod })
          .execute()
        total++
        console.log(MIG + ' ' + cod + ' -> ' + conta.id)
      } catch (err) {
        console.log(MIG + ' erro em ' + cod + ': ' + err)
      }
    }
    console.log(MIG + ' concluído — códigos processados: ' + total + '/7')
  },
  (app) => {
    // Down: não reverte (a troca código->id é a correção canônica; reverter
    // recriaria o defeito).
  },
)
