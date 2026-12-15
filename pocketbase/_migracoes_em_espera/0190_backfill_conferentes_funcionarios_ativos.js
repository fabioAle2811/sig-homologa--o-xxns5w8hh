// Sincronização e backfill idempotente da coleção conferentes a partir de fornecedores
// cujo perfil contenha Funcionario (ID 'sb5ocl0aho8fzno') e ativo = true.
//
// Diferença em relação à 0087: novos registros são criados ATIVOS (ativo: true),
// conforme decisão do dono do produto.
// Idempotente: se já existir em conferentes pelo nome normalizado, não duplica nem altera.

migrate(
  (app) => {
    if (!app.hasTable('conferentes') || !app.hasTable('fornecedores')) {
      return
    }

    const conferentesCol = app.findCollectionByNameOrId('conferentes')
    const ID_PERFIL_FUNCIONARIO = 'sb5ocl0aho8fzno'

    // Remove sufixos entre parênteses no final do nome, como "(Func)", "(funcionária)", "(Funci)", etc.
    function limparNome(raw) {
      if (!raw) return ''
      return String(raw)
        .replace(/\s*\([^)]*\)\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    // Normalização para chave de comparação (sem acentos, lowercase, sem espaços extras)
    function normalizarChave(raw) {
      const limpo = limparNome(raw)
      return limpo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    }

    // 1. Carregar todos os conferentes já existentes para deduplicação e idempotência
    const existingConferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
    const existingMap = {}
    for (let i = 0; i < existingConferentes.length; i++) {
      const nomeExistente = existingConferentes[i].getString('nome') || ''
      const key = normalizarChave(nomeExistente)
      if (key) {
        existingMap[key] = true
      }
    }

    // 2. Buscar fornecedores onde perfis contém o perfil Funcionario e ativo = true
    let candidatosRecords = app.findRecordsByFilter(
      'fornecedores',
      `perfis ~ '${ID_PERFIL_FUNCIONARIO}' && ativo = true`,
      'nome',
      0,
      0,
    )

    // Fallback defensivo caso o operador ~ falhe por indexação
    if (candidatosRecords.length === 0) {
      const todosAtivos = app.findRecordsByFilter('fornecedores', 'ativo = true', 'nome', 0, 0)
      candidatosRecords = todosAtivos.filter((r) => {
        const perfis = r.get('perfis')
        if (Array.isArray(perfis)) {
          return perfis.includes(ID_PERFIL_FUNCIONARIO)
        }
        if (typeof perfis === 'string') {
          return perfis.indexOf(ID_PERFIL_FUNCIONARIO) !== -1
        }
        return false
      })
    }

    console.log(
      `[0190_backfill_conferentes_funcionarios_ativos] Total de candidatos encontrados: ${candidatosRecords.length}`,
    )

    // 3. Deduplicar candidatos por nome normalizado (preferindo nome canônico sem sufixo)
    const candidatosDeduplicados = {}

    for (let i = 0; i < candidatosRecords.length; i++) {
      const rec = candidatosRecords[i]
      const rawNome = rec.getString('nome') || ''
      const cleanedNome = limparNome(rawNome)
      const key = normalizarChave(rawNome)

      if (!key || !cleanedNome) continue

      const hadSuffix = /\([^)]*\)/.test(rawNome)
      const score = (hadSuffix ? 0 : 1000) + cleanedNome.length

      if (!candidatosDeduplicados[key]) {
        candidatosDeduplicados[key] = {
          nome: cleanedNome,
          score: score,
        }
      } else if (score > candidatosDeduplicados[key].score) {
        candidatosDeduplicados[key] = {
          nome: cleanedNome,
          score: score,
        }
      }
    }

    // 4. Inserir os que ainda não existem na coleção conferentes (ativo = true)
    let criadosCount = 0
    const criadosNomes = []
    const chaves = Object.keys(candidatosDeduplicados)

    for (let i = 0; i < chaves.length; i++) {
      const key = chaves[i]
      if (existingMap[key]) {
        // Já existe na coleção conferentes — não duplicar
        continue
      }

      const candidato = candidatosDeduplicados[key]
      const novoRecord = new Record(conferentesCol)
      novoRecord.set('nome', candidato.nome)
      novoRecord.set('ativo', true)
      app.save(novoRecord)

      existingMap[key] = true
      criadosCount++
      criadosNomes.push(candidato.nome)
    }

    const totalFinalConferentes = app.countRecords('conferentes')
    console.log(
      `[0190_backfill_conferentes_funcionarios_ativos] Candidatos: ${candidatosRecords.length}, ` +
        `Únicos: ${chaves.length}, Criados: ${criadosCount}, Total conferentes: ${totalFinalConferentes}. ` +
        `Nomes criados: ${JSON.stringify(criadosNomes)}`,
    )
  },
  (_app) => {
    // Reversão (down) não remove dados para manter integridade
  },
)
