/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0187: Limpeza de movimentos duplicados F360 na conciliação bancária.
 *
 * DIAGNÓSTICO:
 * Os 4 lançamentos de 01/10/2026 entraram na coleção movimentos_extrato por duas origens:
 * OFX (lote batch_1790990962975_3id4bh, valores negativos, descrições em MAIÚSCULAS)
 * e F360 (lote f360_extrato_2026-10-07, valores positivos, descrições capitalizadas).
 * Ambos foram conciliados aos mesmos 4 lançamentos do sistema.
 *
 * AÇÕES:
 * 1. Para cada uma das 4 cópias F360 duplicadas:
 *    - gz27qo75zstr6nh (Iof Adicional 186,72 -> lancamento e91ycxip72rqmyq)
 *    - zj21l9syjghujv7 (Iof Imposto 11,91 -> lancamento he6qjs5lenxfx27)
 *    - g6kllm6ydeo5ji3 (Boleto 20,64 -> lancamento ho0xixuap35v5fw)
 *    - p3rahajmlop3j0r (Boleto 253,51 -> lancamento yh80zqspnvzl9cn)
 *    Desconcilia (limpa conciliado_com, conciliado_via, conciliado_por) e exclui/descarta
 *    o registro em movimentos_extrato.
 *
 * 2. As 4 cópias legítimas OFX (scxnsmfe1iinixh, g6504vroqqltsn9, qux0nqqirolscxy, a5k77mxmdzmyle6)
 *    permanecem conciliadas.
 *
 * 3. Os 4 lançamentos legítimos em lancamentos (e91ycxip72rqmyq, he6qjs5lenxfx27, ho0xixuap35v5fw, yh80zqspnvzl9cn)
 *    permanecem ativos e com conciliado = true.
 *
 * 4. Os 2 movimentos legítimos F360 de 05/10/2026 (Claro 177,00 e Verisure 262,91) NÃO são tocados.
 *
 * Idempotente.
 */

migrate(
  (app) => {
    const f360DuplicadosIds = [
      'gz27qo75zstr6nh', // IOF ADICIONAL 186,72
      'zj21l9syjghujv7', // IOF IMPOSTO 11,91
      'g6kllm6ydeo5ji3', // Boleto 20,64
      'p3rahajmlop3j0r', // Boleto 253,51
    ]

    for (let i = 0; i < f360DuplicadosIds.length; i++) {
      const id = f360DuplicadosIds[i]
      try {
        const mov = app.findRecordById('movimentos_extrato', id)
        if (mov) {
          // Desconciliar
          mov.set('conciliado_com', null)
          mov.set('conciliado_via', null)
          mov.set('conciliado_por', null)
          // Se existir campo ativo na coleção, marca como false
          if (
            mov.fields &&
            typeof mov.fields.getByName === 'function' &&
            mov.fields.getByName('ativo')
          ) {
            mov.set('ativo', false)
          }
          // Salva para persistir desconciliação e remove o registro do extrato
          try {
            app.delete(mov)
          } catch (delErr) {
            console.log(
              'Tentando desconciliar e salvar antes de deletar movimento ' + id + ':',
              delErr,
            )
            app.save(mov)
          }
        }
      } catch (err) {
        console.log('Movimento F360 já removido ou não encontrado: ' + id, err)
      }
    }

    // Garante que os lançamentos legítimos permanecem conciliados = true e ativo = true
    const lancamentosLegitimos = [
      'e91ycxip72rqmyq',
      'he6qjs5lenxfx27',
      'ho0xixuap35v5fw',
      'yh80zqspnvzl9cn',
    ]
    for (let j = 0; j < lancamentosLegitimos.length; j++) {
      const lid = lancamentosLegitimos[j]
      try {
        const lrec = app.findRecordById('lancamentos', lid)
        if (lrec) {
          let updated = false
          if (!lrec.get('conciliado')) {
            lrec.set('conciliado', true)
            updated = true
          }
          if (lrec.get('ativo') !== true) {
            lrec.set('ativo', true)
            updated = true
          }
          if (updated) {
            app.save(lrec)
          }
        }
      } catch (errLanc) {
        console.log('Lançamento legítimo não encontrado: ' + lid, errLanc)
      }
    }
  },
  (app) => {
    // Reversão não necessária para limpeza de duplicatas pontuais
  },
)
