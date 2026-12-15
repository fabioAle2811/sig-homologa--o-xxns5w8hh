migrate(
  (app) => {
    const movimentoId = 'onksh8qb4dethz9'
    const targetIds = ['eseaux3xu0sxsg2', 'w3807ou6ncgzw8o', '915zcglint1r1hg']

    for (let i = 0; i < targetIds.length; i++) {
      const id = targetIds[i]
      try {
        const rec = app.findRecordById('lancamentos', id)
        if (rec) {
          rec.set('conciliado', true)
          rec.set('conciliado_mov_id', movimentoId)
          app.save(rec)
        }
      } catch (err) {
        console.log('Erro ao restaurar conciliação do lançamento ' + id + ':', err)
      }
    }
  },
  (app) => {
    const targetIds = ['eseaux3xu0sxsg2', 'w3807ou6ncgzw8o', '915zcglint1r1hg']
    for (let i = 0; i < targetIds.length; i++) {
      const id = targetIds[i]
      try {
        const rec = app.findRecordById('lancamentos', id)
        if (rec) {
          rec.set('conciliado', false)
          rec.set('conciliado_mov_id', '')
          app.save(rec)
        }
      } catch (_) {}
    }
  },
)
