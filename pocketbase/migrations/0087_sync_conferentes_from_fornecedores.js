// Sincroniza conferentes a partir de fornecedores que possuem o perfil Funcionario (sb5ocl0aho8fzno) e ativo = true.
//
// Critério definido pelo dono:
// - Candidato = registro de `fornecedores` onde a relation `perfis` contém 'sb5ocl0aho8fzno' E `ativo = true`.
// - Normalizar o nome base: remover sufixos de importação "(Func)", "(funcionária)", "(Funci)", "(funcionário)"
//   e variações com/sem acento e maiúsculas/minúsculas, colapsando espaços.
// - Deduplicação por nome normalizado (case-insensitive).
// - Para cada pessoa não existente em `conferentes` (match por nome normalizado), criar registro com nome limpo e ativo = false.
// - Já existentes: não duplicar, não alterar. Idempotente.
// - Não toca em fornecedores nem em nenhum registro de conferentes existente.
// - Down (reversão) não remove dados.

migrate(
  (app) => {
    if (!app.hasTable('conferentes') || !app.hasTable('fornecedores')) {
      return
    }

    const conferentesCol = app.findCollectionByNameOrId('conferentes')
    const ID_PERFIL_FUNCIONARIO = 'sb5ocl0aho8fzno'

    // Remove sufixos entre parênteses no final do nome, como "(Func)", "(funcionária)", etc.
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
    // Utiliza filtro do PocketBase para relação multi-select
    let candidatosRecords = app.findRecordsByFilter(
      'fornecedores',
      `perfis ~ '${ID_PERFIL_FUNCIONARIO}' && ativo = true`,
      'nome',
      0,
      0,
    )

    // Se o operador ~ não trouxer registros por qualquer motivo de índice, fazemos varredura defensiva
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
      `[0087_sync_conferentes_from_fornecedores] Total de candidatos encontrados: ${candidatosRecords.length}`,
    )

    // 3. Deduplicar candidatos por nome normalizado (preferindo o nome canônico sem sufixo ou mais completo)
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

    // 4. Inserir os que ainda não existem na coleção conferentes (ativo = false)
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
      novoRecord.set('ativo', false)
      app.save(novoRecord)

      existingMap[key] = true
      criadosCount++
      criadosNomes.push(candidato.nome)
    }

    const totalFinalConferentes = app.countRecords('conferentes')
    console.log(
      `[0087_sync_conferentes_from_fornecedores] Candidatos: ${candidatosRecords.length}, ` +
        `Únicos: ${chaves.length}, Criados: ${criadosCount}, Total conferentes: ${totalFinalConferentes}. ` +
        `Nomes criados: ${JSON.stringify(criadosNomes)}`,
    )
  },
  (_app) => {
    // Reversão (down) não remove dados para manter integridade
  },
)
