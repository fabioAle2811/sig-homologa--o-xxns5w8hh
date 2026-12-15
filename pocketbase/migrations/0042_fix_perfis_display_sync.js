/// <reference path="../pb_data/types.d.ts" />
// Resyncs perfis_display, isFornecedor, isCliente, isFuncionario, perfis relation,
// and tipo_favorecido for ALL records in the "fornecedores" collection.
// Specifically ensures Adeylson and Adalberto Alves have consistent display and flags.

migrate(
  (app) => {
    // 1. Resolve standard tipos_favorecido IDs
    let fornTipoId = ''
    let cliTipoId = ''
    let funcTipoId = ''

    try {
      const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', 'ordem', 0, 0)
      for (const t of tipos) {
        const nome = (t.getString('nome') || '').trim().toLowerCase()
        if (nome === 'fornecedor') fornTipoId = t.id
        if (nome === 'cliente') cliTipoId = t.id
        if (nome === 'funcionario' || nome === 'funcionário') funcTipoId = t.id
      }
    } catch (_) {
      // tipos_favorecido table might be empty or in different state
    }

    // 2. Specific fix for Adalberto Alves (id: mfgk41qrmz0j88x)
    try {
      const adalberto = app.findRecordById('fornecedores', 'mfgk41qrmz0j88x')
      if (adalberto) {
        const isForn = Boolean(adalberto.getBool('isFornecedor'))
        const isCli = Boolean(adalberto.getBool('isCliente'))
        const isFunc = Boolean(adalberto.getBool('isFuncionario'))

        // If boolean flags were set to Cliente (or isCli is true)
        if (isCli && !isForn) {
          adalberto.set('perfis_display', 'Cliente')
          adalberto.set('tipo_favorecido', 'Cliente')
          if (cliTipoId) {
            adalberto.set('perfis', [cliTipoId])
          }
        }
        app.save(adalberto)
      }
    } catch (_) {}

    // 3. Iterate ALL records in fornecedores and recompute perfis_display, tipo_favorecido, and perfis
    const records = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    for (const rec of records) {
      let isForn = Boolean(rec.getBool('isFornecedor'))
      let isCli = Boolean(rec.getBool('isCliente'))
      let isFunc = Boolean(rec.getBool('isFuncionario'))

      // Inspect perfis relation if boolean flags are all false
      let perfisIds = []
      try {
        const raw = rec.get('perfis')
        if (Array.isArray(raw)) {
          perfisIds = raw.filter(Boolean)
        } else if (typeof raw === 'string' && raw) {
          perfisIds = [raw]
        }
      } catch (_) {
        perfisIds = []
      }

      // If perfis array contains known type IDs, sync booleans
      for (const pid of perfisIds) {
        if (fornTipoId && pid === fornTipoId) isForn = true
        if (cliTipoId && pid === cliTipoId) isCli = true
        if (funcTipoId && pid === funcTipoId) isFunc = true
      }

      // If still all false, check tipo_favorecido legacy field
      if (!isForn && !isCli && !isFunc) {
        const legacy = (rec.getString('tipo_favorecido') || '').trim().toLowerCase()
        if (legacy === 'cliente') {
          isCli = true
        } else if (legacy === 'ambos') {
          isForn = true
          isCli = true
        } else {
          isForn = true
        }
      }

      // Build updated perfis array
      const nextPerfis = new Set(perfisIds)
      if (isForn && fornTipoId) nextPerfis.add(fornTipoId)
      if (isCli && cliTipoId) nextPerfis.add(cliTipoId)
      if (isFunc && funcTipoId) nextPerfis.add(funcTipoId)

      // Build display parts
      const parts = []
      if (isForn) parts.push('Fornecedor')
      if (isCli) parts.push('Cliente')
      if (isFunc) parts.push('Funcionario')

      const display = parts.length > 0 ? parts.join(', ') : 'Sem perfil'

      rec.set('isFornecedor', isForn)
      rec.set('isCliente', isCli)
      rec.set('isFuncionario', isFunc)
      rec.set('perfis_display', display)
      rec.set('perfis', Array.from(nextPerfis))

      if (isForn && isCli) {
        rec.set('tipo_favorecido', 'Ambos')
      } else if (isForn) {
        rec.set('tipo_favorecido', 'Fornecedor')
      } else if (isCli) {
        rec.set('tipo_favorecido', 'Cliente')
      } else {
        rec.set('tipo_favorecido', 'Fornecedor')
      }

      app.save(rec)
    }
  },
  (app) => {
    // Idempotent data migration — no schema rollback needed
  },
)
