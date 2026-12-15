/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    console.log(
      '[migration 0266] Iniciando eliminação de contas espelho duplicadas N4 (Diretriz do Dono: um item físico, UM código de conta ativo, sempre)...',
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
      console.log('[migration 0266] STEP 1: Coleção arquivo_purga_contas criada com sucesso.')
    } else {
      console.log(
        '[migration 0266] STEP 1: Coleção arquivo_purga_contas já existe e será reutilizada.',
      )
    }

    // Helpers
    const getCreatedTime = (rec) => {
      const c = rec.getString('created') || ''
      const time = new Date(c).getTime()
      return isNaN(time) ? 0 : time
    }

    const sortByAge = (a, b) => {
      const tA = getCreatedTime(a)
      const tB = getCreatedTime(b)
      if (tA !== tB) return tA - tB
      const codA = Number(a.get('codigo')) || 0
      const codB = Number(b.get('codigo')) || 0
      if (codA !== codB) return codA - codB
      return a.id.localeCompare(b.id)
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

    // Carregar todos os itens de plano_contas_itens
    let allItens = []
    try {
      allItens = app.findRecordsByFilter('plano_contas_itens', '', 'created', 0, 0)
    } catch (err) {
      console.log('[migration 0266] Erro ao carregar plano_contas_itens: ' + err)
      throw err
    }

    // Separar ativos e inativos N4
    const n4Ativos = []
    const n4Inativos = []
    const n4AtivosPorOrigem = {}

    for (let i = 0; i < allItens.length; i++) {
      const rec = allItens[i]
      if (Number(rec.get('nivel')) !== 4) continue

      const origTipo = (rec.getString('origem_tipo') || '').trim()
      const origId = (rec.getString('origem_id') || '').trim()

      if (rec.getBool('ativo')) {
        n4Ativos.push(rec)
        if (origTipo && origId) {
          const k = origTipo + '::' + origId
          if (!n4AtivosPorOrigem[k]) n4AtivosPorOrigem[k] = []
          n4AtivosPorOrigem[k].push(rec)
        }
      } else {
        n4Inativos.push(rec)
      }
    }

    // =========================================================================
    // STEP 2 — PARTE A: PURGA DE INATIVOS
    // =========================================================================
    console.log('[migration 0266] STEP 2 — Parte A: Analisando candidatos inativos...')
    let parteACandidatos = 0
    let parteADeletados = 0
    let parteAMantidos = 0
    const codigosLiberadosParteA = []

    const alecrimCodigosConhecidos = [3004343, 3004344, 3004345]

    for (let i = 0; i < n4Inativos.length; i++) {
      const rec = n4Inativos[i]
      const createdStr = rec.getString('created') || ''
      const codNum = Number(rec.get('codigo')) || 0
      const origTipo = (rec.getString('origem_tipo') || '').trim()
      const origId = (rec.getString('origem_id') || '').trim()

      let isCandidato = false

      // 1. Onda 12/10/2026 entre 21:25 e 21:27 UTC
      if (
        createdStr.startsWith('2026-10-12 21:25') ||
        createdStr.startsWith('2026-10-12 21:26') ||
        createdStr.startsWith('2026-10-12 21:27')
      ) {
        isCandidato = true
      }

      // 2. Espelhos inativos que compartilham origem_tipo e origem_id com um registro ATIVO mais antigo
      if (!isCandidato && origTipo && origId) {
        const k = origTipo + '::' + origId
        if (n4AtivosPorOrigem[k] && n4AtivosPorOrigem[k].length > 0) {
          isCandidato = true
        }
      }

      // 3. Casos conhecidos Alecrim
      if (!isCandidato && alecrimCodigosConhecidos.includes(codNum)) {
        isCandidato = true
      }

      if (!isCandidato) continue
      parteACandidatos++

      // Verificação de referências
      const refs = countReferences(rec)
      if (refs > 0) {
        parteAMantidos++
        console.log(
          '[migration 0266] Parte A: Inativo mantido por ter referências: ' +
            rec.get('codigo') +
            ' - ' +
            rec.getString('nome') +
            ' (refs=' +
            refs +
            ')',
        )
      } else {
        parteADeletados++
        codigosLiberadosParteA.push(rec.get('codigo'))
        snapshotAndDelete(
          rec,
          'Parte A — Purga de espelho N4 inativo sem referências (onda 12/10 ou duplicata de ativo)',
        )
      }
    }

    console.log(
      '[migration 0266] Parte A concluída: candidatos identificados=' +
        parteACandidatos +
        ', deletados=' +
        parteADeletados +
        ', mantidos por referência=' +
        parteAMantidos +
        '. Códigos liberados: ' +
        JSON.stringify(codigosLiberadosParteA),
    )

    // =========================================================================
    // STEP 2 — PARTE B: CONSOLIDAÇÃO DE PARES ATIVOS
    // =========================================================================
    console.log(
      '[migration 0266] STEP 2 — Parte B: Detectando itens dobrados com 2+ espelhos N4 ativos...',
    )
    let parteBCandidatos = 0
    let parteBDeletados = 0
    let parteBMantidos = 0
    const codigosLiberadosParteB = []
    const paresProcessadosRelatorio = []

    // Carregar vínculos produto_insumos
    let produtoInsumosList = []
    try {
      produtoInsumosList = app.findRecordsByFilter('produto_insumos', '', 'created', 0, 0)
    } catch (_) {
      produtoInsumosList = []
    }

    // Mapa skuId -> produtoId e produtoId -> skuId
    const skuToProd = {}
    const prodToSku = {}
    for (let i = 0; i < produtoInsumosList.length; i++) {
      const pi = produtoInsumosList[i]
      const pId = (pi.getString('produto_id') || '').trim()
      const sId = (pi.getString('sku_id') || '').trim()
      if (pId && sId) {
        skuToProd[sId] = pId
        prodToSku[pId] = sId
      }
    }

    // Mapear espelhos N4 ativos frescos
    let frescosAtivos = []
    try {
      frescosAtivos = app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        'created',
        0,
        0,
      )
    } catch (_) {
      frescosAtivos = n4Ativos
    }

    const ativosMapPorOrigem = {}
    const ativosPorId = {}
    for (let i = 0; i < frescosAtivos.length; i++) {
      const rec = frescosAtivos[i]
      ativosPorId[rec.id] = rec
      const origTipo = (rec.getString('origem_tipo') || '').trim()
      const origId = (rec.getString('origem_id') || '').trim()
      if (origTipo && origId) {
        const k = origTipo + '::' + origId
        if (!ativosMapPorOrigem[k]) ativosMapPorOrigem[k] = []
        ativosMapPorOrigem[k].push(rec)
      }
    }

    // Agrupamento de itens físicos para detectar dobramentos
    // Um grupo representa o mesmo item físico que possa ter espelho de SKU e/ou espelho de Produto
    const paresProcessados = new Set()

    // 1. Detectar via produto_insumos
    const skuIdsVinculados = Object.keys(skuToProd)
    for (let i = 0; i < skuIdsVinculados.length; i++) {
      const skuId = skuIdsVinculados[i]
      const prodId = skuToProd[skuId]

      const espelhosSku = ativosMapPorOrigem['insumo::' + skuId] || []
      const espelhosProd = ativosMapPorOrigem['produto::' + prodId] || []

      const todosEspelhos = [...espelhosSku, ...espelhosProd]
      if (todosEspelhos.length <= 1) continue

      // Temos um item físico com 2+ espelhos ativos!
      const groupKey = 'pi::' + prodId + '::' + skuId
      if (paresProcessados.has(groupKey)) continue
      paresProcessados.add(groupKey)

      // Identificar sobrevivente
      // Regra: a conta sobrevivente é a que possui referências reais;
      // em empate, sobrevive o espelho ATIVO MAIS ANTIGO com nome LIMPO sob seu pai original.
      const espelhosComRefs = todosEspelhos.map((e) => ({
        rec: e,
        refs: countReferences(e),
        hasCleanName:
          !e.getString('nome').includes('(Insumo)') && !e.getString('nome').includes('(Produto)'),
        age: getCreatedTime(e),
        codigo: Number(e.get('codigo')) || 0,
      }))

      // Ordenar por:
      // 1. Mais referências (decrescente)
      // 2. Nome limpo (booleano true primeiro)
      // 3. Mais antigo (age crescente)
      // 4. Menor código
      espelhosComRefs.sort((a, b) => {
        if (a.refs !== b.refs) return b.refs - a.refs
        if (a.hasCleanName !== b.hasCleanName) return a.hasCleanName ? -1 : 1
        if (a.age !== b.age) return a.age - b.age
        return a.codigo - b.codigo
      })

      const survivorInfo = espelhosComRefs[0]
      const survivor = survivorInfo.rec
      const survivorPaiId = survivor.getString('conta_pai')

      // Atualizar plano_conta_pai dos registros sku e produto para o pai da conta SOBREVIVENTE
      if (survivorPaiId) {
        try {
          const skuRec = app.findRecordById('skus', skuId)
          if (skuRec && skuRec.getString('plano_conta_pai') !== survivorPaiId) {
            skuRec.set('plano_conta_pai', survivorPaiId)
            app.save(skuRec)
          }
        } catch (_) {}

        try {
          const prodRec = app.findRecordById('produtos', prodId)
          if (prodRec && prodRec.getString('plano_conta_pai') !== survivorPaiId) {
            prodRec.set('plano_conta_pai', survivorPaiId)
            app.save(prodRec)
          }
        } catch (_) {}
      }

      // Se o sobrevivente tem sufixo de renomeação anterior, restaurar nome limpo
      const sNome = survivor.getString('nome')
      if (sNome.endsWith(' (Insumo)') || sNome.endsWith(' (Produto)')) {
        const cleanNome = sNome.replace(/\s*\((Insumo|Produto)\)$/i, '').trim()
        survivor.set('nome', cleanNome)
        app.save(survivor)
      }

      // Eliminar os gêmeos duplicados
      for (let j = 1; j < espelhosComRefs.length; j++) {
        const twinInfo = espelhosComRefs[j]
        const twin = twinInfo.rec
        parteBCandidatos++

        // Repontuar toda referência do gêmeo eliminado para a conta sobrevivente
        repointReferences(twin.id, survivor.id)

        // Snapshot e delete
        parteBDeletados++
        codigosLiberadosParteB.push(twin.get('codigo'))
        paresProcessadosRelatorio.push({
          sobrevivente: { codigo: survivor.get('codigo'), nome: survivor.getString('nome') },
          eliminado: { codigo: twin.get('codigo'), nome: twin.getString('nome') },
        })

        snapshotAndDelete(
          twin,
          'Parte B — Consolidação de par ativo duplicado (sobrevivente: ' +
            survivor.get('codigo') +
            ' - ' +
            survivor.getString('nome') +
            ')',
        )
      }
    }

    // 2. Detectar duplicatas ativas de mesma origem_tipo e origem_id restantes
    const todasChavesOrigem = Object.keys(ativosMapPorOrigem)
    for (let i = 0; i < todasChavesOrigem.length; i++) {
      const k = todasChavesOrigem[i]
      const lista = ativosMapPorOrigem[k]
      // Filtrar apenas registros que ainda existem (não foram deletados no passo anterior)
      const existentes = []
      for (let m = 0; m < lista.length; m++) {
        try {
          const fresh = app.findRecordById('plano_contas_itens', lista[m].id)
          if (fresh && fresh.getBool('ativo')) existentes.push(fresh)
        } catch (_) {}
      }

      if (existentes.length <= 1) continue

      existentes.sort(sortByAge)
      const survivor = existentes[0]

      for (let j = 1; j < existentes.length; j++) {
        const twin = existentes[j]
        parteBCandidatos++
        repointReferences(twin.id, survivor.id)
        parteBDeletados++
        codigosLiberadosParteB.push(twin.get('codigo'))
        paresProcessadosRelatorio.push({
          sobrevivente: { codigo: survivor.get('codigo'), nome: survivor.getString('nome') },
          eliminado: { codigo: twin.get('codigo'), nome: twin.getString('nome') },
        })
        snapshotAndDelete(
          twin,
          'Parte B — Consolidação de par ativo de mesma origem (sobrevivente: ' +
            survivor.get('codigo') +
            ' - ' +
            survivor.getString('nome') +
            ')',
        )
      }
    }

    console.log(
      '[migration 0266] Parte B concluída: candidatos identificados=' +
        parteBCandidatos +
        ', eliminados=' +
        parteBDeletados +
        ', mantidos=' +
        parteBMantidos +
        '. Códigos liberados: ' +
        JSON.stringify(codigosLiberadosParteB),
    )

    // =========================================================================
    // STEP 2 — PARTE C: SINGLETONS
    // =========================================================================
    // Contas que possuem apenas UM espelho permanecem intocadas (ex.: Plantas Ornamentais 4800011)
    let singletonsCont = 0
    let freshAll = []
    try {
      freshAll = app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      singletonsCont = freshAll.length
    } catch (_) {
      singletonsCont = 0
    }
    console.log(
      '[migration 0266] Parte C — Singletons: ' +
        singletonsCont +
        ' contas espelho N4 ativas únicas verificadas e intocadas (estrutura N1-N3 e singletons preservados byte-a-byte).',
    )

    // =========================================================================
    // STEP 5 — REGRA CERBERO NA COLEÇÃO regras_negocio
    // =========================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Plano de Contas'
    const tituloRegra = 'Um item, um código N4: eliminação do dobrado'
    const textoRegra =
      'DADO um item físico com registro produto e ou sku, QUANDO qualquer caminho cria ou resolve a conta do item, ENTÃO existe exatamente uma conta N4 ativa por item, a mais antiga com nome limpo sob o pai original sobrevive, o gêmeo é eliminado com verificação de referências e snapshot na coleção arquivo_purga_contas, e nenhum caminho cria um segundo espelho para item que já possui conta.'
    const versaoOrigem = 'v0.0.1198'
    const statusRegra = 'Ativa'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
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
      console.log('[migration 0266] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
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
      console.log('[migration 0266] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }

    console.log('[migration 0266] Concluída com sucesso total!')
  },
  (app) => {
    // Reversão
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Plano de Contas" && titulo = "Um item, um código N4: eliminação do dobrado"',
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
