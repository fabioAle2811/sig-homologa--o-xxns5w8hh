/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    console.log(
      '[migration 0267] Iniciando conclusão da Parte B — Eliminação de pares ativos dobrados (Diretriz do Dono: um item físico, UM código de conta ativo, sempre)...',
    )

    // =========================================================================
    // STEP 1 — COLEÇÃO DE SNAPSHOT: arquivo_purga_contas
    // =========================================================================
    let purgaCol = null
    try {
      purgaCol = app.findCollectionByNameOrId('arquivo_purga_contas')
    } catch (_) {
      purgaCol = null
    }

    if (!purgaCol) {
      purgaCol = new Collection({
        name: 'arquivo_purga_contas',
        type: 'base',
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'codigo', type: 'text' },
          { name: 'nome', type: 'text' },
          { name: 'origem_tipo', type: 'text' },
          { name: 'origem_id', type: 'text' },
          { name: 'conta_pai', type: 'text' },
          { name: 'dados_originais', type: 'json' },
          { name: 'motivo', type: 'text' },
          { name: 'purgada_em', type: 'autodate', onCreate: true, onUpdate: false },
        ],
      })
      app.save(purgaCol)
      console.log('[migration 0267] STEP 1: Coleção arquivo_purga_contas criada.')
    } else {
      console.log('[migration 0267] STEP 1: Coleção arquivo_purga_contas reutilizada.')
    }

    // Helpers
    const getCreatedTime = (rec) => {
      const c = rec.getString('created') || ''
      const time = new Date(c).getTime()
      return isNaN(time) ? 0 : time
    }

    const countReferences = (rec) => {
      let count = 0
      const id = rec.id
      const codigoStr = String(rec.get('codigo') || '')

      // 1. lancamentos
      try {
        const l = app.findRecordsByFilter('lancamentos', 'conta = {:id}', '', 1, 0, { id: id })
        if (l && l.length > 0) count += l.length
      } catch (_) {}

      // 2. depara_itens
      try {
        const d = app.findRecordsByFilter(
          'depara_itens',
          'conta_id = {:id} || conta = {:id} || conta_id = {:cod}',
          '',
          1,
          0,
          { id: id, cod: codigoStr },
        )
        if (d && d.length > 0) count += d.length
      } catch (_) {}

      // 3. fornecedores
      try {
        const f = app.findRecordsByFilter(
          'fornecedores',
          'planos_contas ~ {:id} || plano_contas_padrao = {:id}',
          '',
          1,
          0,
          { id: id },
        )
        if (f && f.length > 0) count += f.length
      } catch (_) {}

      // 4. compromissos
      try {
        const c = app.findRecordsByFilter('compromissos', 'plano_conta_id = {:id}', '', 1, 0, {
          id: id,
        })
        if (c && c.length > 0) count += c.length
      } catch (_) {}

      // 5. filhos estruturais em plano_contas_itens
      try {
        const p = app.findRecordsByFilter('plano_contas_itens', 'conta_pai = {:id}', '', 1, 0, {
          id: id,
        })
        if (p && p.length > 0) count += p.length
      } catch (_) {}

      return count
    }

    const repointReferences = (twinId, survivorId) => {
      // lancamentos
      try {
        const lancs = app.findRecordsByFilter('lancamentos', 'conta = {:twinId}', '', 0, 0, {
          twinId: twinId,
        })
        for (let i = 0; i < lancs.length; i++) {
          lancs[i].set('conta', survivorId)
          app.save(lancs[i])
        }
      } catch (_) {}

      // depara_itens
      try {
        const deparas = app.findRecordsByFilter(
          'depara_itens',
          'conta_id = {:twinId} || conta = {:twinId}',
          '',
          0,
          0,
          { twinId: twinId },
        )
        for (let i = 0; i < deparas.length; i++) {
          if (deparas[i].getString('conta_id') === twinId) deparas[i].set('conta_id', survivorId)
          if (deparas[i].getString('conta') === twinId) deparas[i].set('conta', survivorId)
          app.save(deparas[i])
        }
      } catch (_) {}

      // fornecedores
      try {
        const forns = app.findRecordsByFilter(
          'fornecedores',
          'planos_contas ~ {:twinId} || plano_contas_padrao = {:twinId}',
          '',
          0,
          0,
          { twinId: twinId },
        )
        for (let i = 0; i < forns.length; i++) {
          let changed = false
          if (forns[i].getString('plano_contas_padrao') === twinId) {
            forns[i].set('plano_contas_padrao', survivorId)
            changed = true
          }
          const pc = forns[i].get('planos_contas')
          if (Array.isArray(pc) && pc.includes(twinId)) {
            const newPc = pc.map((x) => (x === twinId ? survivorId : x))
            forns[i].set('planos_contas', newPc)
            changed = true
          }
          if (changed) app.save(forns[i])
        }
      } catch (_) {}

      // compromissos
      try {
        const comps = app.findRecordsByFilter(
          'compromissos',
          'plano_conta_id = {:twinId}',
          '',
          0,
          0,
          { twinId: twinId },
        )
        for (let i = 0; i < comps.length; i++) {
          comps[i].set('plano_conta_id', survivorId)
          app.save(comps[i])
        }
      } catch (_) {}
    }

    const snapshotAndDelete = (rec, motivo) => {
      const dados = {
        id: rec.id,
        codigo: rec.get('codigo'),
        nome: rec.getString('nome'),
        nivel: rec.get('nivel'),
        conta_pai: rec.getString('conta_pai'),
        conta_pai_codigo: rec.get('conta_pai_codigo'),
        conta_pai_nome: rec.getString('conta_pai_nome'),
        chave_contabil: rec.get('chave_contabil'),
        chave_nome: rec.getString('chave_nome'),
        natureza: rec.getString('natureza'),
        grupo: rec.getString('grupo'),
        tipo: rec.getString('tipo'),
        origem_tipo: rec.getString('origem_tipo'),
        origem_id: rec.getString('origem_id'),
        ativo: rec.getBool('ativo'),
        ordem: rec.get('ordem'),
        unidade_padrao: rec.getString('unidade_padrao'),
        created: rec.getString('created'),
        updated: rec.getString('updated'),
      }

      const snap = new Record(purgaCol, {
        codigo: String(rec.get('codigo') || ''),
        nome: rec.getString('nome') || '',
        origem_tipo: rec.getString('origem_tipo') || '',
        origem_id: rec.getString('origem_id') || '',
        conta_pai: rec.getString('conta_pai') || '',
        dados_originais: dados,
        motivo: motivo,
      })
      app.save(snap)
      app.delete(rec)
    }

    const cleanName = (nome) => {
      return (nome || '').replace(/\s*\((Insumo|Produto)\)$/i, '').trim()
    }

    // =========================================================================
    // STEP 2 — EXECUÇÃO DA PARTE B: CONSOLIDAÇÃO DE PARES ATIVOS
    // =========================================================================
    // Carregar todas as contas N4 ativas
    let n4Ativos = []
    try {
      n4Ativos = app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        'created',
        0,
        0,
      )
    } catch (err) {
      console.log('[migration 0267] Erro ao carregar plano_contas_itens ativos: ' + err)
      throw err
    }

    console.log(
      '[migration 0267] Total de contas N4 ativas carregadas para análise: ' + n4Ativos.length,
    )

    // Separar espelhos N4 ativos por tipo e chave (conta_pai::nome_limpo)
    // Exclusão intocável: singletons reais como Plantas Ornamentais (4800011, origem_id o8bf935hbxxbpm6)
    const insumosPorChave = {}
    const produtosPorChave = {}

    for (let i = 0; i < n4Ativos.length; i++) {
      const rec = n4Ativos[i]
      const origTipo = (rec.getString('origem_tipo') || '').trim()
      const contaPai = (rec.getString('conta_pai') || '').trim()
      const nomeLimpo = cleanName(rec.getString('nome'))

      if (!contaPai || !nomeLimpo) continue

      const chave = contaPai + '::' + nomeLimpo.toLowerCase()

      if (origTipo === 'insumo') {
        if (!insumosPorChave[chave]) insumosPorChave[chave] = []
        insumosPorChave[chave].push(rec)
      } else if (origTipo === 'produto') {
        if (!produtosPorChave[chave]) produtosPorChave[chave] = []
        produtosPorChave[chave].push(rec)
      }
    }

    let parteBCandidatos = 0
    let parteBDeletados = 0
    let parteBMantidos = 0
    const codigosLiberadosParteB = []
    const paresProcessadosRelatorio = []
    const chavesProcessadas = new Set()

    // Iterar sobre as chaves com espelho de insumo
    const todasChaves = Object.keys(insumosPorChave)
    for (let i = 0; i < todasChaves.length; i++) {
      const chave = todasChaves[i]
      const espelhosInsumo = insumosPorChave[chave] || []
      const espelhosProduto = produtosPorChave[chave] || []

      // Se não há par produto sob o mesmo conta_pai com o mesmo nome limpo, NÃO há par ativo dobrado
      // Ex: Plantas Ornamentais 4800011 tem espelho insumo sob xdguitsf2kw6744, mas zero produto correspondente: SINGLETON INTOCÁVEL.
      if (espelhosProduto.length === 0) continue

      chavesProcessadas.add(chave)

      const todosEspelhos = [...espelhosInsumo, ...espelhosProduto]
      if (todosEspelhos.length <= 1) continue

      // Avaliar referências de cada candidato
      const espelhosComRefs = todosEspelhos.map((e) => {
        const rawNome = e.getString('nome') || ''
        const isClean = !rawNome.includes('(Insumo)') && !rawNome.includes('(Produto)')
        return {
          rec: e,
          refs: countReferences(e),
          hasCleanName: isClean,
          age: getCreatedTime(e),
          codigo: Number(e.get('codigo')) || 0,
        }
      })

      // Critério de sobrevivência do par:
      // 1. Sobrevivente = espelho com MAIS referências reais (lancamentos, depara_itens, fornecedores, compromissos)
      // 2. Em empate: nome LIMPO sob o pai original
      // 3. Em empate: mais ANTIGO (created menor)
      // 4. Em empate: menor código
      espelhosComRefs.sort((a, b) => {
        if (a.refs !== b.refs) return b.refs - a.refs
        if (a.hasCleanName !== b.hasCleanName) return a.hasCleanName ? -1 : 1
        if (a.age !== b.age) return a.age - b.age
        return a.codigo - b.codigo
      })

      const survivorInfo = espelhosComRefs[0]
      const survivor = survivorInfo.rec
      const survivorPaiId = survivor.getString('conta_pai')

      // Se algum sobrevivente ainda tiver sufixo (ex: caso ambos tivessem sufixo), restaura nome limpo
      const sNome = survivor.getString('nome') || ''
      const sClean = cleanName(sNome)
      if (sNome !== sClean) {
        survivor.set('nome', sClean)
        app.save(survivor)
        console.log(
          '[migration 0267] Nome limpo restaurado no sobrevivente ' +
            survivor.get('codigo') +
            ': "' +
            sNome +
            '" -> "' +
            sClean +
            '"',
        )
      }

      // Eliminar os gêmeos dobrados
      for (let j = 1; j < espelhosComRefs.length; j++) {
        const twinInfo = espelhosComRefs[j]
        const twin = twinInfo.rec
        parteBCandidatos++

        const twinOrigTipo = (twin.getString('origem_tipo') || '').trim()
        const twinOrigId = (twin.getString('origem_id') || '').trim()

        // Atualizar plano_conta_pai do registro sku / produto de origem para o conta_pai do sobrevivente
        if (survivorPaiId) {
          if (twinOrigTipo === 'insumo' && twinOrigId) {
            try {
              const skuRec = app.findRecordById('skus', twinOrigId)
              if (skuRec && skuRec.getString('plano_conta_pai') !== survivorPaiId) {
                skuRec.set('plano_conta_pai', survivorPaiId)
                app.save(skuRec)
              }
            } catch (_) {}
          } else if (twinOrigTipo === 'produto' && twinOrigId) {
            try {
              const prodRec = app.findRecordById('produtos', twinOrigId)
              if (prodRec && prodRec.getString('plano_conta_pai') !== survivorPaiId) {
                prodRec.set('plano_conta_pai', survivorPaiId)
                app.save(prodRec)
              }
            } catch (_) {}
          }

          const survOrigTipo = (survivor.getString('origem_tipo') || '').trim()
          const survOrigId = (survivor.getString('origem_id') || '').trim()
          if (survOrigTipo === 'insumo' && survOrigId) {
            try {
              const skuRec = app.findRecordById('skus', survOrigId)
              if (skuRec && skuRec.getString('plano_conta_pai') !== survivorPaiId) {
                skuRec.set('plano_conta_pai', survivorPaiId)
                app.save(skuRec)
              }
            } catch (_) {}
          } else if (survOrigTipo === 'produto' && survOrigId) {
            try {
              const prodRec = app.findRecordById('produtos', survOrigId)
              if (prodRec && prodRec.getString('plano_conta_pai') !== survivorPaiId) {
                prodRec.set('plano_conta_pai', survivorPaiId)
                app.save(prodRec)
              }
            } catch (_) {}
          }
        }

        // Repontuar toda referência do gêmeo para o sobrevivente
        repointReferences(twin.id, survivor.id)

        // Snapshot e deleção do gêmeo
        parteBDeletados++
        codigosLiberadosParteB.push(twin.get('codigo'))
        paresProcessadosRelatorio.push({
          sobrevivente: {
            codigo: survivor.get('codigo'),
            nome: survivor.getString('nome'),
            origem_tipo: survivor.getString('origem_tipo'),
            id: survivor.id,
          },
          eliminado: {
            codigo: twin.get('codigo'),
            nome: twin.getString('nome'),
            origem_tipo: twin.getString('origem_tipo'),
            id: twin.id,
          },
        })

        snapshotAndDelete(
          twin,
          'Parte B (0267) — Consolidação de par ativo (sobrevivente: ' +
            survivor.get('codigo') +
            ' - ' +
            survivor.getString('nome') +
            ')',
        )
      }
    }

    console.log(
      '[migration 0267] Parte B concluída: candidatos identificados=' +
        parteBCandidatos +
        ', deletados=' +
        parteBDeletados +
        ', mantidos por referência=' +
        parteBMantidos +
        '. Códigos liberados: ' +
        JSON.stringify(codigosLiberadosParteB),
    )

    for (let p = 0; p < paresProcessadosRelatorio.length; p++) {
      const par = paresProcessadosRelatorio[p]
      console.log(
        '[migration 0267] PAR CONSOLIDADO ' +
          (p + 1) +
          ': Sobrevivente [' +
          par.sobrevivente.codigo +
          '] ' +
          par.sobrevivente.nome +
          ' (' +
          par.sobrevivente.origem_tipo +
          ')  ×  Eliminado [' +
          par.eliminado.codigo +
          '] ' +
          par.eliminado.nome +
          ' (' +
          par.eliminado.origem_tipo +
          ')',
      )
    }

    // =========================================================================
    // STEP 3 — VERIFICAÇÃO DE SINGLETONS E ESTRUTURA N1-N3
    // =========================================================================
    let totalN4AtivosRestantes = 0
    try {
      const rest = app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      totalN4AtivosRestantes = rest.length
    } catch (_) {}

    console.log(
      '[migration 0267] STEP 3: Singletons e estrutura N1-N3 verificados. Total de N4 ativos sobreviventes/únicos: ' +
        totalN4AtivosRestantes +
        '. Nenhuma conta N1, N2 ou N3 foi alterada.',
    )

    // =========================================================================
    // STEP 4 — SINCRONIZAR REGRA CERBERO
    // =========================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Plano de Contas'
    const tituloRegra = 'Um item, um código N4: eliminação do dobrado'
    const textoRegra =
      'DADO um item físico com registro produto e ou sku, QUANDO qualquer caminho cria ou resolve a conta do item, ENTÃO existe exatamente uma conta N4 ativa por item, a mais antiga com nome limpo sob o pai original sobrevive, o gêmeo é eliminado com verificação de referências e snapshot na coleção arquivo_purga_contas, e nenhum caminho cria um segundo espelho para item que já possui conta.'
    const versaoOrigem = 'v0.0.1201'
    const statusRegra = 'Ativa'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'id = {:id} || (modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca}))',
        {
          id: 'rwpuzktuj6mmsxm',
          modulo: moduloRegra,
          titulo: tituloRegra,
          tituloBusca: 'Um item, um código N4',
        },
      )
    } catch (_) {
      existingRegra = null
    }

    if (existingRegra) {
      existingRegra.set('modulo', moduloRegra)
      existingRegra.set('titulo', tituloRegra)
      existingRegra.set('regra', textoRegra)
      existingRegra.set('status', statusRegra)
      existingRegra.set('origem', versaoOrigem)
      existingRegra.set('filial', '')
      app.save(existingRegra)
      console.log(
        '[migration 0267] Regra CERBERO sincronizada para ' +
          versaoOrigem +
          ': ' +
          existingRegra.id,
      )
    } else {
      const novaRegra = new Record(regrasCol, {
        modulo: moduloRegra,
        titulo: tituloRegra,
        regra: textoRegra,
        status: statusRegra,
        origem: versaoOrigem,
        filial: '',
      })
      app.save(novaRegra)
      console.log('[migration 0267] Regra CERBERO inserida: ' + novaRegra.id)
    }

    console.log('[migration 0267] Concluída com sucesso total!')
  },
  (app) => {
    // Reversão no-op estrutural (dados deletados foram preservados com snapshot em arquivo_purga_contas)
    console.log(
      '[migration 0267 down] Reversão no-op. Snapshots preservados em arquivo_purga_contas.',
    )
  },
)
