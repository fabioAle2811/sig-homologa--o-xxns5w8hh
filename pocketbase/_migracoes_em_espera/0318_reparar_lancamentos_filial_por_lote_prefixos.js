migrate(
  (app) => {
    // Lookup de filiais: nome -> id
    // Chave: nome em minúsculas e trim;
    // + rótulos legados diretamente mapeados aos ids:
    //   Santo Disco -> v14tbr3kz57k5xn
    //   Spazio      -> alx0niqww620p6p
    //   BSide       -> w1n3sddb1npjrwi
    const normalizeSlug = (str) => {
      if (!str) return ''
      return String(str)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    }

    const filiaisLookup = {}
    // Mapeamentos legados diretos
    filiaisLookup['santo disco'] = 'v14tbr3kz57k5xn'
    filiaisLookup['santo-disco'] = 'v14tbr3kz57k5xn'
    filiaisLookup['santodisco'] = 'v14tbr3kz57k5xn'
    filiaisLookup['spazio'] = 'alx0niqww620p6p'
    filiaisLookup['bside'] = 'w1n3sddb1npjrwi'
    filiaisLookup['b-side'] = 'w1n3sddb1npjrwi'

    // Ler coleção filiais uma única vez
    let filiaisRecords = []
    try {
      filiaisRecords = app.findRecordsByFilter('filiais', '1=1', 'created', 500, 0)
    } catch (err) {
      throw new Error(
        'Erro ao ler colecao filiais: ' + (err && err.message ? err.message : String(err)),
      )
    }

    for (let i = 0; i < filiaisRecords.length; i++) {
      const rec = filiaisRecords[i]
      const id = rec.id
      const nome = rec.getString('nome')
      if (nome) {
        const lower = nome.toLowerCase().trim()
        filiaisLookup[lower] = id
        const norm = normalizeSlug(nome)
        if (norm) {
          filiaisLookup[norm] = id
        }
      }
    }

    // 2. Ler todos os lancamentos com filial vazio ou null
    // No SQLite/PocketBase: (filial = '' || filial = null)
    let lancamentosVazios = []
    try {
      lancamentosVazios = app.findRecordsByFilter(
        'lancamentos',
        "filial = '' || filial = null",
        'created',
        100000,
        0,
      )
    } catch (err) {
      throw new Error(
        'Erro ao buscar lancamentos com filial vazio: ' +
          (err && err.message ? err.message : String(err)),
      )
    }

    const PREFIXES = ['dre-vendas-', 'vendas-granular-', 'ifood-']

    let totalReparados = 0
    let jaCorretos = 0 // lancamentos com filial ja preenchida (nao retornados pela query de vazios)
    const unmapped = []

    const reparadosPorFamilia = {
      'dre-vendas-': 0,
      'vendas-granular-': 0,
      'ifood-': 0,
    }

    for (let i = 0; i < lancamentosVazios.length; i++) {
      const l = lancamentosVazios[i]
      const loteId = l.getString('lote_id') || ''
      const id = l.id
      const data = l.getString('data') || ''

      // 3. Processe SOMENTE os cujo lote_id começa com um dos três prefixos
      let prefixMatched = null
      for (let p = 0; p < PREFIXES.length; p++) {
        if (loteId.startsWith(PREFIXES[p])) {
          prefixMatched = PREFIXES[p]
          break
        }
      }

      if (!prefixMatched) {
        // Fora do escopo desta rodada, intocado
        continue
      }

      // 4. Remova o prefixo e pegue a substring do início até o próximo hífen — esse é o slug candidato.
      const remainder = loteId.substring(prefixMatched.length)
      const hyphenIdx = remainder.indexOf('-')
      const slugCandidato = hyphenIdx >= 0 ? remainder.substring(0, hyphenIdx) : remainder

      // 5. Resolva o slug contra o lookup comparando case-insensitive com o nome da filial
      // E com a forma normalizada de cada nome, além dos rótulos legados diretos.
      const slugLower = slugCandidato.toLowerCase().trim()
      const slugNorm = normalizeSlug(slugCandidato)

      let resolvedId = filiaisLookup[slugLower] || filiaisLookup[slugNorm] || null

      // Casos compostos com hifen (ex: santo-disco) se o primeiro hyphen pegou só "santo":
      if (!resolvedId && remainder.startsWith('santo-disco')) {
        resolvedId = filiaisLookup['santo-disco']
      } else if (!resolvedId && remainder.startsWith('b-side')) {
        resolvedId = filiaisLookup['b-side']
      }

      // 6. Quando resolver para exatamente um registro de filiais, grave SOMENTE o campo filial via update direto no banco
      if (resolvedId) {
        try {
          app
            .db()
            .newQuery('UPDATE lancamentos SET filial = {:filial} WHERE id = {:id}')
            .bind({
              filial: resolvedId,
              id: id,
            })
            .execute()
        } catch (err) {
          throw new Error(
            'Falha ao atualizar lancamento id=' +
              id +
              ': ' +
              (err && err.message ? err.message : String(err)),
          )
        }

        totalReparados++
        reparadosPorFamilia[prefixMatched] = (reparadosPorFamilia[prefixMatched] || 0) + 1
      } else {
        // 7. Quando não resolver, adicione o registro a um array unmapped
        unmapped.push({
          id: id,
          lote_id: loteId,
          data: data,
        })
      }
    }

    // Log/visibilidade
    console.log(
      'MIGRATION 0318 RESULTADO: reparados=' +
        totalReparados +
        ', ja_corretos=' +
        jaCorretos +
        ', unmapped=' +
        unmapped.length,
    )
    console.log(
      'MIGRATION 0318 FAMILIAS: dre-vendas-=' +
        reparadosPorFamilia['dre-vendas-'] +
        ', vendas-granular-=' +
        reparadosPorFamilia['vendas-granular-'] +
        ', ifood-=' +
        reparadosPorFamilia['ifood-'],
    )

    if (unmapped.length > 0) {
      console.log('MIGRATION 0318 REGISTROS UNMAPPED (' + unmapped.length + '):')
      for (let u = 0; u < unmapped.length; u++) {
        console.log(
          'UNMAPPED: id=' +
            unmapped[u].id +
            ' | lote_id=' +
            unmapped[u].lote_id +
            ' | data=' +
            unmapped[u].data,
        )
      }
    }
  },
  (app) => {
    // Revert opcional - nenhum rollback estrutural necessário para backfill de dados
  },
)
