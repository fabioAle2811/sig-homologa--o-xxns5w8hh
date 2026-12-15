/// <reference path="../pb_data/types.d.ts" />
// Corrige a faixa dos grupos MPP na coleção 'mogo_tabela':
// - Grupo 3014800 (MPP MATERIA-PRIMA): itens_ate = 3999999, limite_itens = 985199 (3999999 - 3014801 + 1)
// - Grupo 4010310 (MPP FUNCIONÁRIOS): itens_de = 4000000

migrate(
  (app) => {
    try {
      const recMateriaPrima = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (recMateriaPrima) {
        recMateriaPrima.set('itens_ate', 3999999)
        recMateriaPrima.set('limite_itens', 985199)
        app.save(recMateriaPrima)
      }
    } catch (_) {
      // Registro não encontrado
    }

    try {
      const recFuncionarios = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 4010310)
      if (recFuncionarios) {
        recFuncionarios.set('itens_de', 4000000)
        app.save(recFuncionarios)
      }
    } catch (_) {
      // Registro não encontrado
    }
  },
  (app) => {
    try {
      const recMateriaPrima = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 3014800)
      if (recMateriaPrima) {
        recMateriaPrima.set('itens_ate', 4010309)
        recMateriaPrima.set('limite_itens', 995509)
        app.save(recMateriaPrima)
      }
    } catch (_) {}

    try {
      const recFuncionarios = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 4010310)
      if (recFuncionarios) {
        recFuncionarios.set('itens_de', 4010311)
        app.save(recFuncionarios)
      }
    } catch (_) {}
  },
)
