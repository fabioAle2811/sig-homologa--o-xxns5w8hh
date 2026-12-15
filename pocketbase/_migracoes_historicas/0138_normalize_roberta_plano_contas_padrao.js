/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0138: Normaliza plano_contas_padrao do favorecido Roberta Santos Luque (id: 1ooxccn5hkhe6nn)
 * e quaisquer outros favorecidos que tenham valor texto legado não resolvido.
 *
 * O registro 1ooxccn5hkhe6nn tinha plano_contas_padrao = "Sócios" (texto livre).
 * Resolve para o ID da conta folha correspondente em plano_contas_itens (ou limpa se não houver match).
 *
 * Idempotente: se já contiver ID válido de 15 caracteres ou se o texto já tiver sido normalizado,
 * a migration não altera ou mantém o ID resolvido.
 */
migrate(
  (app) => {
    // 1. Carregar contas ativas de plano_contas_itens
    const itens = app.findRecordsByFilter('plano_contas_itens', 'ativo = true', 'codigo', 0, 0)

    // Identificar contas folha (aquelas que não aparecem como conta_pai de nenhuma conta ativa)
    const parentIds = new Set()
    for (const item of itens) {
      const p = item.getString('conta_pai')
      if (p) {
        parentIds.add(p)
      }
    }

    const folhaContas = []
    const allContas = []
    for (const item of itens) {
      const id = item.id
      const nome = item.getString('nome') || ''
      const isFolha = !parentIds.has(id)
      const data = { id, nome: nome.trim(), isFolha }
      allContas.push(data)
      if (isFolha) {
        folhaContas.push(data)
      }
    }

    // Função de resolução por termo de texto
    const resolveContaId = (text) => {
      if (!text) return ''
      const norm = text.toLowerCase().trim()

      // Prioridade 1: Match exato em contas folha por nome
      const matchFolha = folhaContas.find((c) => c.nome.toLowerCase() === norm)
      if (matchFolha) return matchFolha.id

      // Prioridade 2: Match que contém "sócio" / "socio" em contas folha
      if (norm.includes('sócio') || norm.includes('socio')) {
        const matchSocio = folhaContas.find((c) => {
          const cNorm = c.nome.toLowerCase()
          return cNorm.includes('sócio') || cNorm.includes('socio')
        })
        if (matchSocio) return matchSocio.id
      }

      // Prioridade 3: Match em qualquer conta ativa
      const matchAll = allContas.find((c) => c.nome.toLowerCase() === norm)
      if (matchAll) return matchAll.id

      if (norm.includes('sócio') || norm.includes('socio')) {
        const matchAllSocio = allContas.find((c) => {
          const cNorm = c.nome.toLowerCase()
          return cNorm.includes('sócio') || cNorm.includes('socio')
        })
        if (matchAllSocio) return matchAllSocio.id
      }

      return ''
    }

    // 2. Tratar favorecido específico da Roberta (1ooxccn5hkhe6nn)
    try {
      const roberta = app.findRecordById('fornecedores', '1ooxccn5hkhe6nn')
      if (roberta) {
        const currentVal = roberta.getString('plano_contas_padrao') || ''
        const isAlreadyId = /^[a-z0-9]{15}$/.test(currentVal)

        if (!isAlreadyId && currentVal) {
          const resolvedId = resolveContaId(currentVal)
          roberta.set('plano_contas_padrao', resolvedId)
          app.save(roberta)
        } else if (!isAlreadyId && !currentVal) {
          // Se estiver vazio, nada a fazer
        }
      }
    } catch (e) {
      // Registro pode não existir em outros ambientes de teste
    }

    // 3. Normalizar defensivamente qualquer outro registro em fornecedores que tenha texto livre em plano_contas_padrao
    const fornecedores = app.findRecordsByFilter(
      'fornecedores',
      'plano_contas_padrao != ""',
      'created',
      0,
      0,
    )

    for (const fav of fornecedores) {
      const val = fav.getString('plano_contas_padrao') || ''
      if (!val) continue

      // Se já for um ID de 15 chars alfanuméricos
      if (/^[a-z0-9]{15}$/.test(val)) {
        continue
      }

      // Se for texto livre, resolver para ID ou limpar
      const resolved = resolveContaId(val)
      fav.set('plano_contas_padrao', resolved)
      app.save(fav)
    }
  },
  (app) => {
    // Reversão não é necessária pois os IDs válidos são a representação correta
  },
)
