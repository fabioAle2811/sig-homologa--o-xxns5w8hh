/// <reference path="../pb_data/types.d.ts" />
// Correção idempotente:
// 1) Eleva de nivel 2 para nivel 3 todas as contas de DESPESAS FIXAS (chave_contabil = 4000),
//    para que o endpoint backfill-skus-filial-plano encontre o plano_conta_pai dos SKUs da faixa 4000.
// 2) Corrige o SKU "Velas Salão" (codigo 4030472): cod_chave 3000 -> 4000 e chave "CUSTOS VARIAVEIS" -> "DESPESAS FIXAS".

migrate(
  (app) => {
    // 1) Contas DESPESAS FIXAS (chave_contabil = 4000) que estão em nivel 2 -> nivel 3
    try {
      const contas = app.findRecordsByFilter(
        'plano_contas_itens',
        'chave_contabil = 4000 && nivel = 2',
        'codigo',
        0,
        0,
      )
      for (const conta of contas) {
        const nivelAtual = conta.getInt('nivel')
        if (nivelAtual === 2) {
          conta.set('nivel', 3)
          app.save(conta)
        }
      }
    } catch (err) {
      console.error('[0064] Erro ao corrigir nivel das contas 4000:', err)
    }

    // 2) Velas Salão (codigo 4030472): corrigir cod_chave e chave
    try {
      const velas = app.findFirstRecordByData('skus', 'codigo', 4030472)
      if (velas) {
        velas.set('cod_chave', 4000)
        velas.set('chave', 'DESPESAS FIXAS')
        app.save(velas)
      }
    } catch (err) {
      console.error('[0064] Erro ao corrigir Velas Salão:', err)
    }
  },
  (app) => {
    // Reversão opcional (não necessária — manter vazia para idempotência)
  },
)
