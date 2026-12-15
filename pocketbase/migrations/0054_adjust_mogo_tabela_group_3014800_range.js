/// <reference path="../pb_data/types.d.ts" />
// Ajusta o fim da faixa do grupo 3014800 (MPP MATERIA-PRIMA) para 4010309 na coleção 'mogo_tabela',
// removendo a colisão com o código do grupo seguinte (4010310), e recalcula o campo 'limite_itens' para 995509.

migrate(
  (app) => {
    try {
      const rec = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (rec) {
        rec.set('itens_ate', 4010309)
        rec.set('limite_itens', 995509)
        app.save(rec)
      }
    } catch (_) {
      // Registro não encontrado ou tabela não existe
    }
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (rec) {
        rec.set('itens_ate', 4010310)
        rec.set('limite_itens', 995510)
        app.save(rec)
      }
    } catch (_) {}
  },
)
