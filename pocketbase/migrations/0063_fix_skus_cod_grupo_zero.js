/// <reference path="../pb_data/types.d.ts" />
// Corrige registros de skus com cod_grupo zerado ou nulo, buscando o cod_grupo correto na coleção mogo_tabela pelo nome do grupo.

migrate(
  (app) => {
    try {
      const skus = app.findRecordsByFilter(
        'skus',
        'cod_grupo = 0 || cod_grupo = null || cod_grupo = ""',
        'codigo',
        0,
        0,
      )

      for (const sku of skus) {
        const grupoNome = (sku.getString('grupo') || '').trim()
        if (!grupoNome) continue

        try {
          const mogoRecord = app.findFirstRecordByData('mogo_tabela', 'grupo', grupoNome)
          if (mogoRecord) {
            const codGrupo = mogoRecord.getInt('cod_grupo')
            if (codGrupo) {
              sku.set('cod_grupo', codGrupo)
              app.save(sku)
            }
          }
        } catch (_) {
          // Se não encontrado em mogo_tabela, mantém o registro intacto
        }
      }
    } catch (_) {
      // Coleções não encontradas ou nenhum registro
    }
  },
  (app) => {
    // Reversão opcional se necessário
  },
)
