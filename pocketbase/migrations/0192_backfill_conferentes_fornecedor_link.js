/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    if (!app.hasTable('conferentes') || !app.hasTable('fornecedores')) {
      return
    }

    const FUNCIONARIO_PROFILE_ID = 'sb5ocl0aho8fzno'

    function normalizeName(str) {
      if (!str) return ''
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ')
    }

    const conferentesCol = app.findCollectionByNameOrId('conferentes')

    // 1. Carregar todos os fornecedores ativos com perfil de funcionário
    const fornecedoresAtivos = app.findRecordsByFilter(
      'fornecedores',
      `perfis ~ '${FUNCIONARIO_PROFILE_ID}' && ativo = true`,
      'nome',
      0,
      0,
    )

    // Mapa de fornecedores ativos por nome normalizado (primeiro fornecedor encontrado para cada nome)
    const fornecedoresPorNome = {}
    // Mapa de fornecedores ativos por ID
    const fornecedoresPorId = {}

    for (let i = 0; i < fornecedoresAtivos.length; i++) {
      const f = fornecedoresAtivos[i]
      const fId = f.id
      const fNome = (f.getString('nome') || '').trim()
      const fNorm = normalizeName(fNome)

      fornecedoresPorId[fId] = f
      if (fNorm && !fornecedoresPorNome[fNorm]) {
        fornecedoresPorNome[fNorm] = f
      }
    }

    // 2. Carregar todos os conferentes existentes
    const conferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
    const conferentesPorFornecedorId = {}

    // Processar cada conferente
    for (let i = 0; i < conferentes.length; i++) {
      const c = conferentes[i]
      const currentFornId = c.getString('fornecedor_id') || ''
      const cNome = (c.getString('nome') || '').trim()
      const cNorm = normalizeName(cNome)

      if (currentFornId) {
        // Já tem fornecedor_id vinculado
        conferentesPorFornecedorId[currentFornId] = c
        // Se o fornecedor vinculado existe no mapa de ativos, sincronizar nome e ativo
        const matchedF = fornecedoresPorId[currentFornId]
        if (matchedF) {
          const matchNome = (matchedF.getString('nome') || '').trim()
          let changed = false
          if (c.getString('nome') !== matchNome) {
            c.set('nome', matchNome)
            changed = true
          }
          if (c.getBool('ativo') !== true) {
            c.set('ativo', true)
            changed = true
          }
          if (changed) {
            app.save(c)
          }
        }
      } else {
        // Não tem fornecedor_id: tentar dar match por nome normalizado
        const matchedF = fornecedoresPorNome[cNorm]
        if (matchedF) {
          const matchNome = (matchedF.getString('nome') || '').trim()
          c.set('fornecedor_id', matchedF.id)
          c.set('nome', matchNome)
          c.set('ativo', true)
          app.save(c)
          conferentesPorFornecedorId[matchedF.id] = c
        }
      }
    }

    // 3. Garantir que qualquer fornecedor ativo com perfil de Funcionario sem conferente vinculado receba um
    for (let i = 0; i < fornecedoresAtivos.length; i++) {
      const f = fornecedoresAtivos[i]
      const fId = f.id
      if (!conferentesPorFornecedorId[fId]) {
        const fNome = (f.getString('nome') || '').trim()
        const novo = new Record(conferentesCol)
        novo.set('nome', fNome)
        novo.set('ativo', true)
        novo.set('fornecedor_id', fId)
        app.save(novo)
        conferentesPorFornecedorId[fId] = novo
      }
    }
  },
  (app) => {
    // Reverter: limpa fornecedor_id dos conferentes
    try {
      if (!app.hasTable('conferentes')) return
      const conferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
      for (let i = 0; i < conferentes.length; i++) {
        const c = conferentes[i]
        if (c.getString('fornecedor_id')) {
          c.set('fornecedor_id', '')
          app.save(c)
        }
      }
    } catch (_) {}
  },
)
