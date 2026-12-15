// Espelho completo do critério definido pelo dono para a coleção `conferentes`.
//
// Critério do dono:
// Um favorecido de `fornecedores` é candidato a conferente se e somente se:
// 1. O campo relation array `perfis` contém o perfil "Funcionario" (ID `sb5ocl0aho8fzno` na coleção `tipos_favorecido`).
// 2. O campo `ativo` do favorecido é `true`.
//
// Comportamento esperado (espelho completo):
// - Criação: Favorecidos que satisfazem o critério e não existem em `conferentes` (dedup por nome normalizado)
//   são criados com `ativo = false`.
// - Remoção: Conferentes existentes cujo favorecido de origem NÃO satisfaz mais o critério
//   (favorecido desativado, perfil Funcionario removido ou favorecido apagado) são removidos.
//   Exceção de segurança / proteção futura: conferentes com `ativo = true` NÃO são removidos mesmo que a fonte esteja inativa.
// - Idempotente: rodar novamente não duplica nem remove nada indevidamente.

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

    // 1. Buscar todos os fornecedores que atendem rigorosamente ao critério do dono:
    //    perfis contém ID_PERFIL_FUNCIONARIO e ativo = true
    let candidatosRecords = app.findRecordsByFilter(
      'fornecedores',
      `perfis ~ '${ID_PERFIL_FUNCIONARIO}' && ativo = true`,
      'nome',
      0,
      0,
    )

    // Varredura defensiva caso operador ~ não indexe relação em algum ambiente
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

    // 2. Agrupar e deduplicar candidatos válidos por chave normalizada
    const candidatosValidosPorChave = {}
    for (let i = 0; i < candidatosRecords.length; i++) {
      const rec = candidatosRecords[i]
      const rawNome = rec.getString('nome') || ''
      const cleanedNome = limparNome(rawNome)
      const key = normalizarChave(rawNome)

      if (!key || !cleanedNome) continue

      const hadSuffix = /\([^)]*\)/.test(rawNome)
      const score = (hadSuffix ? 0 : 1000) + cleanedNome.length

      if (!candidatosValidosPorChave[key] || score > candidatosValidosPorChave[key].score) {
        candidatosValidosPorChave[key] = {
          nome: cleanedNome,
          score: score,
        }
      }
    }

    // 3. Carregar todos os conferentes existentes atualmente
    const existingConferentes = app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
    const existingKeysMap = {}
    let removidosCount = 0
    const removidosNomes = []

    // 4. Espelhamento inverso: REMOVER conferentes que NÃO satisfazem mais o critério
    // Regra de segurança: NÃO remover conferentes com ativo = true (preserva ativações manuais do dono).
    // Apenas conferentes inativos (ativo = false) sem candidato válido correspondente são removidos.
    for (let i = 0; i < existingConferentes.length; i++) {
      const confRec = existingConferentes[i]
      const confNome = confRec.getString('nome') || ''
      const confKey = normalizarChave(confNome)
      const confAtivo = confRec.getBool('ativo')

      const temCandidatoValido = Boolean(candidatosValidosPorChave[confKey])

      if (temCandidatoValido) {
        // Conferente válido: registrar que já existe na base
        existingKeysMap[confKey] = confRec
      } else {
        // Não tem candidato válido na fonte fornecedores
        if (confAtivo) {
          // Proteção de segurança: conferente ativado pelo dono não é removido
          console.log(
            `[0088_sync_espelho_conferentes] Conferente ativo preservado (sem match em fornecedores ativos): "${confNome}"`,
          )
          existingKeysMap[confKey] = confRec
        } else {
          // Inativo e sem match: remover fantasma/órfão
          app.delete(confRec)
          removidosCount++
          removidosNomes.push(confNome)
          console.log(
            `[0088_sync_espelho_conferentes] Conferente removido (fantasma/órfão inativo): "${confNome}"`,
          )
        }
      }
    }

    // 5. Espelhamento direto: CRIAR conferentes que satisfazem o critério e ainda não existem
    let criadosCount = 0
    const criadosNomes = []
    const chavesCandidatos = Object.keys(candidatosValidosPorChave)

    for (let i = 0; i < chavesCandidatos.length; i++) {
      const key = chavesCandidatos[i]
      if (existingKeysMap[key]) {
        // Já existe em conferentes (não duplicar)
        continue
      }

      const candidato = candidatosValidosPorChave[key]
      const novoRecord = new Record(conferentesCol)
      novoRecord.set('nome', candidato.nome)
      novoRecord.set('ativo', false)
      app.save(novoRecord)

      existingKeysMap[key] = novoRecord
      criadosCount++
      criadosNomes.push(candidato.nome)
      console.log(`[0088_sync_espelho_conferentes] Novo conferente criado: "${candidato.nome}"`)
    }

    const totalFinalConferentes = app.countRecords('conferentes')
    console.log(
      `[0088_sync_espelho_conferentes] Concluído: ` +
        `Removidos: ${removidosCount} (${JSON.stringify(removidosNomes)}), ` +
        `Criados: ${criadosCount} (${JSON.stringify(criadosNomes)}), ` +
        `Total final conferentes: ${totalFinalConferentes}.`,
    )
  },
  (_app) => {
    // Reversão (down) não remove dados para manter integridade
  },
)
