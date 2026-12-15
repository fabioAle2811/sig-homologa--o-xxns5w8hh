migrate(
  (app) => {
    const normalizeSlug = (str) => {
      if (!str) return ''
      return String(str)
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    }

    // Lookup (a): nome/rótulo -> id de filiais
    const nomeLookup = {}
    // Rótulos legados como rede de segurança
    nomeLookup['santo disco'] = 'v14tbr3kz57k5xn'
    nomeLookup['santo-disco'] = 'v14tbr3kz57k5xn'
    nomeLookup['spazio'] = 'alx0niqww620p6p'
    nomeLookup['bside'] = 'w1n3sddb1npjrwi'
    nomeLookup['b-side'] = 'w1n3sddb1npjrwi'

    // Lookup (b): conta_padrao -> id de filiais
    const contaLookup = {}

    let filiaisRecords = []
    try {
      filiaisRecords = app.findRecordsByFilter('filiais', '1=1', 'created', 500, 0)
    } catch (err) {
      throw new Error(
        'Erro ao ler colecao filiais: ' + (err && err.message ? err.message : String(err)),
      )
    }
    for (let i = 0; i < filiaisRecords.length; i++) {
      const f = filiaisRecords[i]
      const nome = f.getString('nome')
      if (nome) {
        nomeLookup[nome.toLowerCase().trim()] = f.id
        const norm = normalizeSlug(nome)
        if (norm) nomeLookup[norm] = f.id
      }
      const contaPadrao = f.getString('conta_padrao')
      if (contaPadrao) contaLookup[contaPadrao] = f.id
    }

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
    const totalVaziosAntes = lancamentosVazios.length

    const PREFIXES = ['banco-vendas-', 'assinada-vendas-']
    const LABELS = ['Santo Disco', 'Spazio', 'BSide']

    let totalReparados = 0
    const unmapped = []
    const reparadosPorFamilia = {
      'banco-vendas-': 0,
      'assinada-vendas-': 0,
      'sem-lote-id-via-conta': 0,
      'sem-lote-id-via-descricao': 0,
    }

    const gravarFilial = (id, resolvedId) => {
      try {
        app
          .db()
          .newQuery('UPDATE lancamentos SET filial = {:filial} WHERE id = {:id}')
          .bind({ filial: resolvedId, id: id })
          .execute()
      } catch (err) {
        throw new Error(
          'Falha ao atualizar lancamento id=' +
            id +
            ': ' +
            (err && err.message ? err.message : String(err)),
        )
      }
    }

    for (let i = 0; i < lancamentosVazios.length; i++) {
      const l = lancamentosVazios[i]
      const id = l.id
      const loteId = l.getString('lote_id') || ''
      const descricao = l.getString('descricao') || ''
      const data = l.getString('data') || ''
      const contaPag = l.getString('conta_pagamento') || ''
      const ativo = l.getBool('ativo')

      // ---- Família A: prefixo com slug embutido ----
      let prefixMatched = null
      for (let p = 0; p < PREFIXES.length; p++) {
        if (loteId.startsWith(PREFIXES[p])) {
          prefixMatched = PREFIXES[p]
          break
        }
      }

      if (prefixMatched) {
        const remainder = loteId.substring(prefixMatched.length)
        const hyphenIdx = remainder.indexOf('-')
        const slugCandidato = hyphenIdx >= 0 ? remainder.substring(0, hyphenIdx) : remainder
        let resolvedId =
          nomeLookup[slugCandidato.toLowerCase().trim()] ||
          nomeLookup[normalizeSlug(slugCandidato)] ||
          null
        // Slugs compostos: o primeiro hífen quebraria "santo-disco"
        if (!resolvedId && remainder.startsWith('santo-disco'))
          resolvedId = nomeLookup['santo-disco']
        else if (!resolvedId && remainder.startsWith('b-side')) resolvedId = nomeLookup['b-side']
        if (resolvedId) {
          gravarFilial(id, resolvedId)
          totalReparados++
          reparadosPorFamilia[prefixMatched]++
        } else {
          unmapped.push({
            id: id,
            lote_id: loteId,
            conta_pagamento: contaPag,
            descricao: descricao,
            data: data,
            ativo: ativo,
            motivo: 'slug nao resolvido',
          })
        }
        continue
      }

      // ---- Família B: lote_id vazio ----
      if (!loteId) {
        let resolvedId = null
        let via = null
        const contaLiq = l.getString('conta_liquidacao') || ''
        if (contaPag && contaLookup[contaPag]) {
          resolvedId = contaLookup[contaPag]
          via = 'conta'
        } else if (contaLiq && contaLookup[contaLiq]) {
          resolvedId = contaLookup[contaLiq]
          via = 'conta'
        }
        if (!resolvedId) {
          // Fallback: descricao — aceitar somente quando EXATAMENTE uma filial aparece
          const encontradas = []
          for (let b = 0; b < LABELS.length; b++) {
            if (descricao.toLowerCase().indexOf(LABELS[b].toLowerCase()) !== -1)
              encontradas.push(LABELS[b])
          }
          if (encontradas.length === 1) {
            resolvedId = nomeLookup[encontradas[0].toLowerCase()]
            via = 'descricao'
          }
        }
        if (resolvedId) {
          gravarFilial(id, resolvedId)
          totalReparados++
          reparadosPorFamilia['sem-lote-id-via-' + via]++
        } else {
          unmapped.push({
            id: id,
            lote_id: loteId,
            conta_pagamento: contaPag,
            descricao: descricao,
            data: data,
            ativo: ativo,
            motivo: 'sem resolucao unica',
          })
        }
        continue
      }

      // lote_id presente mas sem prefixo conhecido: fora do escopo, sem chute
      unmapped.push({
        id: id,
        lote_id: loteId,
        conta_pagamento: contaPag,
        descricao: descricao,
        data: data,
        ativo: ativo,
        motivo: 'lote_id sem prefixo conhecido',
      })
    }

    console.log(
      'MIGRATION 0319 RESULTADO: total_vazios_antes=' +
        totalVaziosAntes +
        ', reparados=' +
        totalReparados +
        ', unmapped=' +
        unmapped.length,
    )
    console.log(
      'MIGRATION 0319 FAMILIAS: banco-vendas-=' +
        reparadosPorFamilia['banco-vendas-'] +
        ', assinada-vendas-=' +
        reparadosPorFamilia['assinada-vendas-'] +
        ', sem-lote-id-via-conta=' +
        reparadosPorFamilia['sem-lote-id-via-conta'] +
        ', sem-lote-id-via-descricao=' +
        reparadosPorFamilia['sem-lote-id-via-descricao'],
    )
    if (unmapped.length > 0) {
      console.log('MIGRATION 0319 REGISTROS UNMAPPED (' + unmapped.length + '):')
      for (let u = 0; u < unmapped.length; u++) {
        console.log(
          'UNMAPPED: id=' +
            unmapped[u].id +
            ' | lote_id=' +
            unmapped[u].lote_id +
            ' | conta_pagamento=' +
            unmapped[u].conta_pagamento +
            ' | descricao=' +
            unmapped[u].descricao +
            ' | data=' +
            unmapped[u].data +
            ' | ativo=' +
            unmapped[u].ativo +
            ' | motivo=' +
            unmapped[u].motivo,
        )
      }
    }

    // Verificacao final: quantos ainda ficaram vazios (apenas relatorio, sem reparar de novo)
    let aindaVazios = -1
    try {
      aindaVazios = app.findRecordsByFilter(
        'lancamentos',
        "filial = '' || filial = null",
        'created',
        100000,
        0,
      ).length
    } catch (err) {
      throw new Error(
        'Erro na verificacao final: ' + (err && err.message ? err.message : String(err)),
      )
    }
    console.log('MIGRATION 0319 AINDA VAZIOS: ' + aindaVazios)
  },
  (app) => {
    // Revert opcional - nenhum rollback estrutural necessário para backfill de dados
  },
)
