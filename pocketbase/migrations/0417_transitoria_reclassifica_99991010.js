/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0417: move para a conta de SUSPENSO (99991010) tudo que o fallback
 * antigo gravou nas contas erradas do grupo 9999.
 *
 * PROBLEMA (diagnóstico 12/11/2026):
 * Os hooks nfe_auto_receive.js e nfe_batch_import.js resolviam a conta de
 * suspenso varrendo `tipo='Analitica'` em ordem de `codigo` e escolhendo a
 * primeira com `chave_contabil='9999'` ou nome contendo TRANSIT. Das 10 contas
 * do grupo 9999 apenas a 99991006 "Transferência de Valores entre Contas" é
 * Analítica — então compra de mercadoria foi debitada na conta de transferência
 * entre contas, e o resumo de nota (sem item) caiu na TRANSITÓRIA de nível 1.
 *
 * Escala medida no preview: 333 das 480 linhas de NF-e (69,1%), R$ 166.007,64.
 *
 * O código já foi corrigido (v0.0.1826): os hooks agora buscam a conta por
 * CÓDIGO FIXO 99991010. Esta migração limpa o que ficou para trás.
 *
 * REGRAS:
 * 1. Só toca lançamento cujo `origem_importacao = 'importacao-automatica-nfe'`.
 *    Qualquer outro lançamento nessas contas é humano/conciliado e fica.
 * 2. Na 99991006 preserva as TRANSFERÊNCIAS (descrição "Transferência ..."):
 *    essa conta é o lugar certo delas.
 * 3. Idempotente: rodar de novo não move nada.
 */

migrate(
  (app) => {
    const alvoCodigo = 99991010
    const contasOrigem = ['99991006', '99991000']

    // Conta de destino: o suspenso. Se não existir, aborta sem tocar em nada.
    const destino = app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:cod}', {
      cod: alvoCodigo,
    })
    if (!destino) {
      throw new Error('Conta 99991010 (suspenso) nao existe — migracao abortada sem alterar dados.')
    }

    let movidos = 0

    for (let i = 0; i < contasOrigem.length; i++) {
      const codigo = contasOrigem[i]
      let origem = null
      try {
        origem = app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:cod}', {
          cod: codigo,
        })
      } catch (_) {
        origem = null
      }
      if (!origem) continue

      const filtro = "conta = {:conta} && origem_importacao = 'importacao-automatica-nfe'"

      let registros = []
      try {
        registros = app.findRecordsByFilter('lancamentos', filtro, 'created', 0, 0, {
          conta: origem.id,
        })
      } catch (err) {
        console.log('[0417] falha ao listar conta ' + codigo + ': ' + String(err))
        continue
      }

      for (let r = 0; r < registros.length; r++) {
        const rec = registros[r]

        // Preserva transferência entre contas: a 99991006 é o lugar certo.
        const descricao = String(rec.getString('descricao') || '').toUpperCase()
        if (descricao.indexOf('TRANSFER') !== -1) continue

        rec.set('conta', destino.id)
        try {
          app.save(rec)
          movidos++
        } catch (err) {
          console.log('[0417] falha ao mover ' + rec.id + ': ' + String(err))
        }
      }
    }

    console.log('[0417] lancamentos movidos para 99991010: ' + movidos)
  },
  (app) => {
    // Sem rollback de dados: reverter a conta exigiria saber a origem de cada
    // linha, e a informação já não é confiável depois do fato. A migração é de
    // correção de dado; o código novo continua gravando no destino certo.
    console.log('[0417] rollback sem acao (correcao de dados)')
  },
)
