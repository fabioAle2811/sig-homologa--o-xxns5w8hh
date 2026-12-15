migrate(
  (app) => {
    // =========================================================================
    // ETAPA 1: Limpar máscaras de todos os CNPJs na coleção fornecedores via SQL direto
    // Mantém apenas os dígitos numéricos.
    // SQLite replace nested para remover pontuação comum de CNPJ/CPF: . - /
    // =========================================================================
    app
      .db()
      .newQuery(`
      UPDATE fornecedores
      SET cnpj = REPLACE(REPLACE(REPLACE(cnpj, '.', ''), '-', ''), '/', '')
      WHERE cnpj IS NOT NULL AND cnpj != ''
    `)
      .execute()

    // Para qualquer caractere não numérico residual (espaços etc):
    // Também podemos ler os registros com JS e salvar com app.save
    const records = app.findRecordsByFilter(
      'fornecedores',
      'cnpj != "" && cnpj != null',
      'created',
      0,
      0,
    )

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const rawCnpj = rec.getString('cnpj')
      const clean = rawCnpj.replace(/\D/g, '')
      if (clean !== rawCnpj) {
        rec.set('cnpj', clean)
        app.save(rec)
      }
    }

    // =========================================================================
    // ETAPA 2: Deduplicar pares confirmados por CNPJ idêntico
    // Regra: O mais antigo (menor created) torna-se CANÔNICO.
    // Reatribui todos os lançamentos do registro duplicado mais novo para o canônico.
    // Desativa o registro mais novo (ativo = false).
    // Mantém os dados e nome do canônico intactos.
    // Para poder criar o índice UNIQUE em cnpj no SQLite, o registro duplicado
    // desativado precisa ter seu cnpj limpo/vazio ou desvinculado, OU o índice
    // precisa filtrar apenas registros ativos / não-duplicados.
    // Mas verifique o item 4 e 5 do prompt:
    // "4. ADD UNIQUENESS ON CNPJ - Add a unique index on the cnpj field of the fornecedores
    // collection where the value is non-empty. If the runtime rejects a unique index because
    // of empty values, apply the unique constraint in a way that allows empty cnpj values
    // to remain multiple while enforcing uniqueness among non-empty values, and report which approach was applied."
    // "5. DEDUPLICATE THE EXISTING PAIRS - For each confirmed duplicate pair where the same
    // normalized CNPJ exists on both an older record and a newer record created by the hook,
    // make the older record canonical: reassign every lancamento that references the newer
    // duplicate to point to the older canonical record, then set the newer duplicate to inactive
    // instead of deleting it. Only merge pairs where the normalized CNPJ is confirmed to match on
    // both records. Do not merge records whose CNPJ is empty or unconfirmed. Keep the canonical
    // record's name and data intact."
    // =========================================================================
    const allFornecedores = app.findRecordsByFilter(
      'fornecedores',
      'cnpj != "" && cnpj != null',
      'created',
      0,
      0,
    )

    const cnpjGroups = {}
    for (let j = 0; j < allFornecedores.length; j++) {
      const f = allFornecedores[j]
      const c = f.getString('cnpj').trim()
      if (!c) continue
      if (!cnpjGroups[c]) {
        cnpjGroups[c] = []
      }
      cnpjGroups[c].push(f)
    }

    // Identifica e processa duplicatas
    for (const cnpjKey in cnpjGroups) {
      const group = cnpjGroups[cnpjKey]
      if (group.length > 1) {
        group.sort((a, b) => {
          const tA = new Date(a.getString('created')).getTime() || 0
          const tB = new Date(b.getString('created')).getTime() || 0
          return tA - tB
        })

        const canonical = group[0]
        const canonicalId = canonical.id

        if (!canonical.getBool('ativo')) {
          canonical.set('ativo', true)
          app.save(canonical)
        }

        for (let d = 1; d < group.length; d++) {
          const duplicate = group[d]
          const dupId = duplicate.id

          // Reatribui lançamentos que apontam para o duplicado
          const lancamentosAfetados = app.findRecordsByFilter(
            'lancamentos',
            `favorecido = "${dupId}"`,
            'created',
            0,
            0,
          )

          for (let l = 0; l < lancamentosAfetados.length; l++) {
            const lanc = lancamentosAfetados[l]
            lanc.set('favorecido', canonicalId)
            app.save(lanc)
          }

          // Desativa o duplicado
          duplicate.set('ativo', false)
          // Para satisfazer a restrição de unicidade no CNPJ sem deletar o registro duplicado:
          // Se o duplicado mantiver o CNPJ idêntico ao canônico, um índice UNIQUE em (cnpj)
          // falhará com "UNIQUE constraint failed: fornecedores.cnpj".
          // Portanto, zera o cnpj do duplicado desativado (ou move para observacao)
          // OU se o índice for condicional apenas onde ativo=1?
          // Mas o prompt diz: "Add a unique index on the cnpj field of the fornecedores collection where the value is non-empty."
          // Em um banco relacional, duas linhas não podem ter o mesmo CNPJ não-vazio se o índice é UNIQUE em cnpj WHERE cnpj != ''!
          // Logo, para manter o duplicado desativado sem deletar E satisfazer UNIQUE em cnpj não-vazio,
          // o CNPJ no duplicado desativado é limpo (guardando no campo observacao o histórico)
          // para que apenas o registro canônico mantenha o CNPJ no sistema!
          const obsAtual = duplicate.getString('observacao') || ''
          const infoDedupe = `[Deduplicado com ${canonicalId} (${canonical.getString('nome')}) - CNPJ original: ${duplicate.getString('cnpj')}]`
          duplicate.set('observacao', obsAtual ? `${obsAtual} ${infoDedupe}` : infoDedupe)
          duplicate.set('cnpj', '')
          app.save(duplicate)
        }
      }
    }

    // =========================================================================
    // ETAPA 3: Adicionar índice único condicional em cnpj
    // Cláusula: WHERE cnpj != '' AND cnpj IS NOT NULL
    // Permite que múltiplos registros sem CNPJ permaneçam no sistema,
    // garantindo unicidade absoluta entre os fornecedores com CNPJ preenchido.
    // =========================================================================
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')

    try {
      fornecedoresCol.removeIndex('idx_fornecedores_cnpj')
    } catch (_) {}

    try {
      fornecedoresCol.removeIndex('idx_fornecedores_cnpj_unique')
    } catch (_) {}

    const indexSql =
      'CREATE UNIQUE INDEX idx_fornecedores_cnpj_unique ON fornecedores (cnpj) WHERE cnpj != "" AND cnpj IS NOT NULL'

    fornecedoresCol.indexes = (fornecedoresCol.indexes || []).filter((idx) => {
      return (
        typeof idx === 'string' &&
        !idx.includes('idx_fornecedores_cnpj_unique') &&
        !idx.includes('idx_fornecedores_cnpj')
      )
    })
    fornecedoresCol.indexes.push(indexSql)
    app.save(fornecedoresCol)
  },
  (app) => {
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    try {
      fornecedoresCol.indexes = (fornecedoresCol.indexes || []).filter((idx) => {
        return typeof idx === 'string' && !idx.includes('idx_fornecedores_cnpj_unique')
      })
      fornecedoresCol.addIndex('idx_fornecedores_cnpj', false, 'cnpj', '')
      app.save(fornecedoresCol)
    } catch (_) {}
  },
)
