/// <reference path="../pb_data/types.d.ts" />
// Fixes stale perfis_display and tipo_favorecido for record mfgk41qrmz0j88x (Adalberto Alves)
// and recomputes perfis_display and tipo_favorecido for all fornecedores records.

migrate(
  (app) => {
    // 1. Target fix for Adalberto Alves
    try {
      const adalberto = app.findRecordById('fornecedores', 'mfgk41qrmz0j88x')
      adalberto.set('perfis_display', 'Cliente')
      adalberto.set('tipo_favorecido', 'Cliente')
      app.save(adalberto)
    } catch (_) {
      // Record not found or already deleted — safe to ignore
    }

    // 2. Cleanup: recompute perfis_display and tipo_favorecido for ALL records in fornecedores
    const records = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    for (const rec of records) {
      const parts = []
      const isForn = Boolean(rec.getBool('isFornecedor'))
      const isCli = Boolean(rec.getBool('isCliente'))
      const isFunc = Boolean(rec.getBool('isFuncionario'))

      if (isForn) parts.push('Fornecedor')
      if (isCli) parts.push('Cliente')
      if (isFunc) parts.push('Funcionario')

      const display = parts.length > 0 ? parts.join(', ') : 'Sem perfil'
      rec.set('perfis_display', display)

      if (isForn && isCli) {
        rec.set('tipo_favorecido', 'Ambos')
      } else if (isForn) {
        rec.set('tipo_favorecido', 'Fornecedor')
      } else if (isCli) {
        rec.set('tipo_favorecido', 'Cliente')
      } else {
        if (!rec.getString('tipo_favorecido')) {
          rec.set('tipo_favorecido', 'Fornecedor')
        }
      }

      app.save(rec)
    }
  },
  (app) => {
    // No-op rollback: data cleanup does not have a previous schema to revert
  },
)
