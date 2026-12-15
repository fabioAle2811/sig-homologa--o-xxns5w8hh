/// <reference path="../pb_data/types.d.ts" />
// Limpa e recalcula perfis_display, isFornecedor, isCliente e isFuncionario
// para todos os registros da coleção "fornecedores" com base nos IDs em "perfis"
// e na tabela "tipos_favorecido".

migrate(
  (app) => {
    // 1. Carregar todos os tipos_favorecido e criar mapa ID -> dados
    const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', 'ordem,nome', 0, 0)
    const tiposMap = {}
    for (const t of tipos) {
      tiposMap[t.id] = {
        id: t.id,
        nome: (t.getString('nome') || '').trim(),
      }
    }

    // 2. Iterar todos os registros de fornecedores
    const records = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    for (const rec of records) {
      let perfisIds = []
      try {
        const raw = rec.get('perfis')
        if (Array.isArray(raw)) {
          perfisIds = raw
            .map(function (v) {
              return String(v)
            })
            .filter(Boolean)
        } else if (typeof raw === 'string' && raw.trim()) {
          perfisIds = [raw.trim()]
        }
      } catch (_) {
        perfisIds = []
      }

      const names = []
      let isFornecedor = false
      let isCliente = false
      let isFuncionario = false

      for (const id of perfisIds) {
        const tipo = tiposMap[id]
        if (tipo && tipo.nome) {
          names.push(tipo.nome)
          const nomeLower = tipo.nome.toLowerCase()
          if (nomeLower.indexOf('fornecedor') !== -1) isFornecedor = true
          if (nomeLower.indexOf('cliente') !== -1) isCliente = true
          if (nomeLower.indexOf('funcionario') !== -1 || nomeLower.indexOf('funcionário') !== -1) {
            isFuncionario = true
          }
        }
      }

      const perfisDisplay = names.length > 0 ? names.join(', ') : 'Sem perfil'

      rec.set('perfis_display', perfisDisplay)
      rec.set('isFornecedor', isFornecedor)
      rec.set('isCliente', isCliente)
      rec.set('isFuncionario', isFuncionario)

      app.save(rec)
    }
  },
  (app) => {
    // Rollback no-op (dados recalculados)
  },
)
