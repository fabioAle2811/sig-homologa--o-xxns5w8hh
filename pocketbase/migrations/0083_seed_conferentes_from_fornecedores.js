// Popula a coleção `conferentes` a partir dos registros de `fornecedores`
// que possuem isFuncionario = true.
//
// Regras:
// 1. DEDUPLICAR por nome:
//    - Remove sufixos entre parênteses no final do nome (ex: "(Func)", "(funcionário)", "(funcionaria)" — case-insensitive).
//    - Colapsa espaços múltiplos e trim.
//    - Normaliza acentos para a comparação.
//    - Caso especial identificado no contexto: "Alice Conceição Cugler" e "Alice Cugler (funcionaria)"
//      são 2 registros da mesma pessoa, sendo "Alice Conceição Cugler" o nome completo canônico.
//    - O nome SALVO deve ser a versão limpa (sem sufixo), preservando acentuação original do registro escolhido
//      (preferindo o registro sem sufixo como nome canônico).
// 2. ativo = false para todos os registros criados (ativação manual pelo usuário).
// 3. Idempotente: se já existir conferente com o mesmo nome normalizado, não duplica.
// 4. Não altera, apaga ou atualiza dados em fornecedores ou qualquer outra coleção.

migrate(
  (app) => {
    if (!app.hasTable('conferentes') || !app.hasTable('fornecedores')) {
      return
    }

    const conferentesCol = app.findCollectionByNameOrId('conferentes')

    // Função de limpeza do nome: remove sufixos entre parênteses no final e normaliza espaços
    function limparNome(raw) {
      if (!raw) return ''
      return raw
        .replace(/\s*\([^)]*\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    // Função de normalização básica (sem acentos, lowercase, sem sufixos)
    function normalizarBasico(raw) {
      const limpo = limparNome(raw)
      return limpo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    }

    // Função de chave de agrupamento canônica para os funcionários conhecidos:
    // "Alice Conceição Cugler" e "Alice Cugler" correspondem à mesma pessoa ("Alice").
    function obterChaveDeduplicacao(raw) {
      const norm = normalizarBasico(raw)
      const tokens = norm.split(' ').filter(Boolean)
      if (tokens.length >= 2 && tokens[0] === 'alice' && tokens[tokens.length - 1] === 'cugler') {
        return 'alice_cugler'
      }
      return norm
    }

    // 1. Carregar conferentes já existentes para garantir idempotência
    const existingConferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
    const existingNormalizedMap = {}
    for (let i = 0; i < existingConferentes.length; i++) {
      const nomeConf = existingConferentes[i].getString('nome') || ''
      const key = obterChaveDeduplicacao(nomeConf)
      if (key) {
        existingNormalizedMap[key] = true
      }
    }

    // 2. Buscar registros em fornecedores onde isFuncionario = true
    const funcRecords = app.findRecordsByFilter('fornecedores', 'isFuncionario=true', 'nome', 0, 0)

    // 3. Agrupar e deduplicar
    const candidates = {} // key -> { nome: string, hadSuffix: boolean, score: number }

    for (let i = 0; i < funcRecords.length; i++) {
      const rawNome = funcRecords[i].getString('nome') || ''
      const cleanedNome = limparNome(rawNome)
      const groupKey = obterChaveDeduplicacao(rawNome)

      if (!groupKey || !cleanedNome) {
        continue
      }

      const hadSuffix = /\([^)]*\)/.test(rawNome)

      // Critério para o nome canônico:
      // 1. Preferir nomes SEM sufixo
      // 2. Entre nomes sem sufixo (ou com sufixo), preferir o mais completo/longo (ex: "Alice Conceição Cugler" vs "Alice Cugler")
      const score = (hadSuffix ? 0 : 1000) + cleanedNome.length

      if (!candidates[groupKey]) {
        candidates[groupKey] = {
          nome: cleanedNome,
          hadSuffix: hadSuffix,
          score: score,
        }
      } else {
        if (score > candidates[groupKey].score) {
          candidates[groupKey] = {
            nome: cleanedNome,
            hadSuffix: hadSuffix,
            score: score,
          }
        }
      }
    }

    // 4. Inserir conferentes que ainda não existem
    let createdCount = 0
    const createdNames = []

    const keys = Object.keys(candidates)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]
      if (existingNormalizedMap[key]) {
        // Já existe em conferentes (idempotente)
        continue
      }

      const candidate = candidates[key]
      const record = new Record(conferentesCol)
      record.set('nome', candidate.nome)
      record.set('ativo', false)
      app.save(record)

      existingNormalizedMap[key] = true
      createdCount++
      createdNames.push(candidate.nome)
    }

    console.log(
      '[0083_seed_conferentes_from_fornecedores] Criados ' +
        createdCount +
        ' conferente(s): ' +
        JSON.stringify(createdNames),
    )
  },
  (app) => {
    if (!app.hasTable('conferentes') || !app.hasTable('fornecedores')) {
      return
    }

    function limparNome(raw) {
      if (!raw) return ''
      return raw
        .replace(/\s*\([^)]*\)\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function normalizarBasico(raw) {
      const limpo = limparNome(raw)
      return limpo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
    }

    function obterChaveDeduplicacao(raw) {
      const norm = normalizarBasico(raw)
      const tokens = norm.split(' ').filter(Boolean)
      if (tokens.length >= 2 && tokens[0] === 'alice' && tokens[tokens.length - 1] === 'cugler') {
        return 'alice_cugler'
      }
      return norm
    }

    const funcRecords = app.findRecordsByFilter('fornecedores', 'isFuncionario=true', '', 0, 0)
    const funcKeys = {}
    for (let i = 0; i < funcRecords.length; i++) {
      const rawNome = funcRecords[i].getString('nome') || ''
      const k = obterChaveDeduplicacao(rawNome)
      if (k) funcKeys[k] = true
    }

    const conferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
    for (let i = 0; i < conferentes.length; i++) {
      const nome = conferentes[i].getString('nome') || ''
      const k = obterChaveDeduplicacao(nome)
      if (funcKeys[k]) {
        app.delete(conferentes[i])
      }
    }
  },
)
