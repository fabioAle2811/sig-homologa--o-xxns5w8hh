/// <reference path="../pb_data/types.d.ts" />
// Corrige a inconsistência de faixas na coleção "mogo_tabela" para o grupo 'MPP MATERIA-PRIMA'
// e atualiza os skus no intervalo de invasão caso existam.

migrate(
  (app) => {
    // 1. Localizar o registro com cod_grupo = 3014800 na coleção mogo_tabela
    try {
      const rec = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (rec) {
        // Atualiza itens_ate para 4010310
        rec.set('itens_ate', 4010310)
        // Recalcula limite_itens: 4010310 - 3014801 + 1 = 995510
        const itensDe = rec.getInt('itens_de') || 3014801
        rec.set('limite_itens', 4010310 - itensDe + 1)
        app.save(rec)
      }
    } catch (_) {
      // Registro não encontrado ou tabela não existe
    }

    // 2. Verificar se existem registros na coleção skus com codigo entre 4000000 e 4010310
    // Se houver, atualizar chave para 'DESPESAS FIXAS' e cod_chave para 4000
    try {
      const skus = app.findRecordsByFilter(
        'skus',
        'codigo >= 4000000 && codigo <= 4010310',
        'codigo',
        0,
        0,
      )
      for (const sku of skus) {
        sku.set('chave', 'DESPESAS FIXAS')
        sku.set('cod_chave', 4000)
        app.save(sku)
      }
    } catch (_) {
      // Tabela skus não existe ou sem registros
    }
  },
  (app) => {
    // Rollback: restaurar o valor anterior de MPP MATERIA-PRIMA
    try {
      const rec = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (rec) {
        rec.set('itens_ate', 4010309)
        rec.set('limite_itens', 995508)
        app.save(rec)
      }
    } catch (_) {}
  },
)
