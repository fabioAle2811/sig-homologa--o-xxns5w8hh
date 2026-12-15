/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    if (!app.hasTable('conferentes')) {
      return
    }

    const conferentesCol = app.findCollectionByNameOrId('conferentes')

    // 1. Adicionar campo habilitado (Bool, default true)
    if (!conferentesCol.fields.getByName('habilitado')) {
      conferentesCol.fields.add(
        new BoolField({
          name: 'habilitado',
          required: false,
        }),
      )
      app.save(conferentesCol)
    }

    // Backfill: setar habilitado = true para todas as linhas existentes
    app
      .db()
      .newQuery(
        'UPDATE conferentes SET habilitado = TRUE WHERE habilitado IS NULL OR habilitado = FALSE',
      )
      .execute()

    // 2. Normalização idêntica ao hook para higienizar o espelho de Beatriz
    function normalizeName(str) {
      if (!str) return ''
      return String(str)
        .replace(/\s*\([^)]*\)/g, ' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ')
    }

    const BEATRIZ_CONFERENTE_ID = 'rc8xvk0457o1uqg'
    const BEATRIZ_FORNECEDOR_ID = 'osioy4j624giiy8'

    // Match idempotente da Beatriz
    let beatrizConf = null
    try {
      beatrizConf = app.findRecordById('conferentes', BEATRIZ_CONFERENTE_ID)
    } catch (_) {
      // Se não encontrar por ID, tenta por nome normalizado
      const allConf = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
      for (let i = 0; i < allConf.length; i++) {
        if (normalizeName(allConf[i].getString('nome')) === normalizeName('Beatriz Camargo')) {
          beatrizConf = allConf[i]
          break
        }
      }
    }

    if (beatrizConf) {
      beatrizConf.set('fornecedor_id', BEATRIZ_FORNECEDOR_ID)
      beatrizConf.set('ativo', false)
      beatrizConf.set('habilitado', true)
      app.save(beatrizConf)
    }
  },
  (app) => {
    try {
      if (!app.hasTable('conferentes')) return
      const conferentesCol = app.findCollectionByNameOrId('conferentes')
      if (conferentesCol.fields.getByName('habilitado')) {
        conferentesCol.fields.removeByName('habilitado')
        app.save(conferentesCol)
      }
    } catch (_) {}
  },
)
