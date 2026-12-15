/// <reference path="../pb_data/types.d.ts" />
// Resyncs perfis_display, isFornecedor, isCliente, isFuncionario, and tipo_favorecido
// for ALL records in the "fornecedores" collection, using the 'perfis' relation as the single source of truth.
// Sets isFornecedor/isCliente/isFuncionario to TRUE ONLY when the corresponding perfil ID is in 'perfis'.

migrate(
  (app) => {
    // 1. Build a map of all tipos_favorecido by ID
    const tiposMap = {}
    try {
      const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', 'ordem', 0, 0)
      for (const t of tipos) {
        tiposMap[t.id] = (t.getString('nome') || '').trim()
      }
    } catch (err) {
      console.error('[0044 migration] Error loading tipos_favorecido:', err)
    }

    // 2. Iterate ALL records in fornecedores and update them based on perfis relation
    const records = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)

    for (const rec of records) {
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

      let isFornecedor = false
      let isCliente = false
      let isFuncionario = false
      const names = []

      for (const id of perfisIds) {
        let nome = tiposMap[id]
        if (!nome) {
          try {
            const t = app.findRecordById('tipos_favorecido', id)
            if (t) {
              nome = (t.getString('nome') || '').trim()
              tiposMap[id] = nome
            }
          } catch (_) {}
        }

        if (nome) {
          names.push(nome)
          const lower = nome.toLowerCase()
          if (lower === 'fornecedor') isFornecedor = true
          if (lower === 'cliente') isCliente = true
          if (lower === 'funcionario' || lower === 'funcionário') isFuncionario = true
        }
      }

      // Se nenhum perfil na relação, verifica se havia flags booleanas legadas
      if (perfisIds.length === 0) {
        if (rec.getBool('isFornecedor')) isFornecedor = true
        if (rec.getBool('isCliente')) isCliente = true
        if (rec.getBool('isFuncionario')) isFuncionario = true

        if (isFornecedor) names.push('Fornecedor')
        if (isCliente) names.push('Cliente')
        if (isFuncionario) names.push('Funcionario')
      }

      const display = names.length > 0 ? names.join(', ') : 'Sem perfil'

      rec.set('perfis_display', display)
      rec.set('isFornecedor', isFornecedor)
      rec.set('isCliente', isCliente)
      rec.set('isFuncionario', isFuncionario)

      // tipo_favorecido é select enum: 'Fornecedor' | 'Cliente' | 'Ambos'
      if (isFornecedor && isCliente) {
        rec.set('tipo_favorecido', 'Ambos')
      } else if (isCliente && !isFornecedor) {
        rec.set('tipo_favorecido', 'Cliente')
      } else {
        rec.set('tipo_favorecido', 'Fornecedor')
      }

      app.save(rec)
    }
  },
  (app) => {
    // Idempotent data migration
  },
)
