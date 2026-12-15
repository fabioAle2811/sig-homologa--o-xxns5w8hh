/// <reference path="../pb_data/types.d.ts" />
// Corrige a colisão de faixas na gestão de Grupos (mogo_tabela):
// A faixa de itens de um grupo (itens_de até itens_ate) NUNCA deve incluir o código identificador (cod_grupo) de nenhum grupo.
// Como itens_de é sempre cod_grupo + 1, o itens_ate deve ser no máximo o cod_grupo do PRÓXIMO grupo menos 1.
// Ajusta grupos com itens_ate >= próximo cod_grupo (ex: MPP LIMPEZA 4031100 deve terminar em 4031499, e não 4031500).

migrate(
  (app) => {
    const chaves = [3000, 4000]

    for (let c = 0; c < chaves.length; c++) {
      const codChave = chaves[c]
      let records = []
      try {
        records = app.findRecordsByFilter(
          'mogo_tabela',
          'cod_chave = ' + codChave,
          'cod_grupo',
          0,
          0,
        )
      } catch (err) {
        records = []
      }

      records.sort((a, b) => Number(a.get('cod_grupo')) - Number(b.get('cod_grupo')))

      for (let i = 0; i < records.length - 1; i++) {
        const current = records[i]
        const next = records[i + 1]

        const nextCodGrupo = Number(next.get('cod_grupo'))
        const expectedItensAte = nextCodGrupo - 1
        const currentItensAte = Number(current.get('itens_ate'))
        const currentItensDe = Number(current.get('itens_de'))

        if (currentItensAte !== expectedItensAte) {
          current.set('itens_ate', expectedItensAte)
          current.set('limite_itens', expectedItensAte - currentItensDe + 1)
          app.save(current)
        }
      }
    }
  },
  (app) => {
    // Reverter MPP LIMPEZA especificamente se necessário
    try {
      const recLimpeza = app.findFirstRecordByData('mogo_tabela', 'cod_grupo', 4031100)
      if (recLimpeza) {
        recLimpeza.set('itens_ate', 4031500)
        recLimpeza.set('limite_itens', 400)
        app.save(recLimpeza)
      }
    } catch (_) {}
  },
)
