/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // =========================================================================
    // PASSO 1 — DADOS EM plano_contas_itens (GRUPOS 1, 2 e 3)
    // =========================================================================

    // Carregar todos os registros de plano_contas_itens
    let allItens = []
    try {
      allItens = app.findRecordsByFilter('plano_contas_itens', '', 'created', 0, 0)
    } catch (err) {
      console.log('[migration 0265] Erro ao carregar plano_contas_itens: ' + err)
      throw err
    }

    // Helper para extrair data segura de ordenação (created ou id)
    const getCreatedTime = (rec) => {
      const c = rec.getString('created') || ''
      const time = new Date(c).getTime()
      return isNaN(time) ? 0 : time
    }

    // Helper de comparação estável: mais antigo primeiro
    const sortByAge = (a, b) => {
      const tA = getCreatedTime(a)
      const tB = getCreatedTime(b)
      if (tA !== tB) return tA - tB
      const codA = Number(a.get('codigo')) || 0
      const codB = Number(b.get('codigo')) || 0
      if (codA !== codB) return codA - codB
      return a.id.localeCompare(b.id)
    }

    // -------------------------------------------------------------------------
    // GRUPO 1 — mesmo origem duplicado:
    // Para cada par origem_tipo + origem_id com MAIS DE UM registro ativo,
    // manter o registro ativo mais antigo e setar ativo=false nos outros ativos.
    // Registros já inativos ficam intocados.
    // -------------------------------------------------------------------------
    let grupo1Desativados = 0
    const grupo1Map = {}

    for (let i = 0; i < allItens.length; i++) {
      const rec = allItens[i]
      if (!rec.getBool('ativo')) continue

      const origemTipo = (rec.getString('origem_tipo') || '').trim()
      const origemId = (rec.getString('origem_id') || '').trim()

      if (!origemTipo || !origemId) continue

      const key = origemTipo + '::' + origemId
      if (!grupo1Map[key]) {
        grupo1Map[key] = []
      }
      grupo1Map[key].push(rec)
    }

    const grupo1Keys = Object.keys(grupo1Map)
    for (let i = 0; i < grupo1Keys.length; i++) {
      const list = grupo1Map[grupo1Keys[i]]
      if (list.length > 1) {
        list.sort(sortByAge)
        // O primeiro (index 0) é o mais antigo: mantém ativo
        for (let j = 1; j < list.length; j++) {
          const recToDeactivate = list[j]
          recToDeactivate.set('ativo', false)
          app.save(recToDeactivate)
          grupo1Desativados++
        }
      }
    }

    console.log(
      '[migration 0265] Grupo 1: ' +
        grupo1Desativados +
        ' registros duplicados de mesma origem desativados.',
    )

    // -------------------------------------------------------------------------
    // GRUPO 2 — mesmo tipo, mesmo nome, mesmo pai, mais de um ativo:
    // Manter o ativo mais antigo e setar ativo=false nos outros ativos.
    // -------------------------------------------------------------------------
    let grupo2Desativados = 0
    const grupo2Map = {}

    for (let i = 0; i < allItens.length; i++) {
      const rec = allItens[i]
      // Respeitar estado atualizado no Grupo 1
      if (!rec.getBool('ativo')) continue

      const origemTipo = (rec.getString('origem_tipo') || '').trim()
      const contaPai = (rec.getString('conta_pai') || '').trim()
      const nome = (rec.getString('nome') || '').trim()

      if (!origemTipo || !contaPai || !nome) continue

      const key = origemTipo + '::' + contaPai + '::' + nome
      if (!grupo2Map[key]) {
        grupo2Map[key] = []
      }
      grupo2Map[key].push(rec)
    }

    const grupo2Keys = Object.keys(grupo2Map)
    for (let i = 0; i < grupo2Keys.length; i++) {
      const list = grupo2Map[grupo2Keys[i]]
      if (list.length > 1) {
        list.sort(sortByAge)
        // O primeiro (index 0) é o mais antigo: mantém ativo
        for (let j = 1; j < list.length; j++) {
          const recToDeactivate = list[j]
          recToDeactivate.set('ativo', false)
          app.save(recToDeactivate)
          grupo2Desativados++
        }
      }
    }

    console.log(
      '[migration 0265] Grupo 2: ' +
        grupo2Desativados +
        ' registros de mesmo tipo, nome e pai desativados.',
    )

    // -------------------------------------------------------------------------
    // GRUPO 3 — homônimos ativos ambíguos:
    // Para cada conjunto de espelhos ATIVOS com o MESMO nome sob o MESMO pai
    // abrangendo os dois tipos de espelho, o registro mais antigo mantém o nome
    // e cada outro registro ativo do conjunto é renomeado anexando sufixo ao nome:
    // espaço + "Insumo" entre parênteses quando o registro é o espelho insumo,
    // ou espaço + "Produto" entre parênteses quando é o espelho produto.
    // NÃO alterar codigo, conta_pai, ativo, origem_tipo ou origem_id.
    // Se o nome já termina com o sufixo, não fazer nada (idempotente).
    // -------------------------------------------------------------------------
    let grupo3Renomeados = 0
    const grupo3Map = {}

    for (let i = 0; i < allItens.length; i++) {
      const rec = allItens[i]
      if (!rec.getBool('ativo')) continue

      const origemTipo = (rec.getString('origem_tipo') || '').trim()
      const contaPai = (rec.getString('conta_pai') || '').trim()
      const nome = (rec.getString('nome') || '').trim()

      // Apenas espelhos ('insumo' ou 'produto')
      if (origemTipo !== 'insumo' && origemTipo !== 'produto') continue
      if (!contaPai || !nome) continue

      const key = contaPai + '::' + nome
      if (!grupo3Map[key]) {
        grupo3Map[key] = []
      }
      grupo3Map[key].push(rec)
    }

    const grupo3Keys = Object.keys(grupo3Map)
    for (let i = 0; i < grupo3Keys.length; i++) {
      const list = grupo3Map[grupo3Keys[i]]
      if (list.length <= 1) continue

      // Verificar se o conjunto abrange os dois tipos de espelho
      let hasInsumo = false
      let hasProduto = false
      for (let k = 0; k < list.length; k++) {
        const t = (list[k].getString('origem_tipo') || '').trim()
        if (t === 'insumo') hasInsumo = true
        if (t === 'produto') hasProduto = true
      }

      if (!hasInsumo || !hasProduto) {
        // Não abrange os dois tipos
        continue
      }

      list.sort(sortByAge)
      // O registro mais antigo (index 0) mantém o nome
      // Cada outro registro ativo do conjunto é renomeado com sufixo
      for (let j = 1; j < list.length; j++) {
        const rec = list[j]
        const tipo = (rec.getString('origem_tipo') || '').trim()
        const sufixo = tipo === 'insumo' ? ' (Insumo)' : ' (Produto)'
        const currentNome = rec.getString('nome') || ''

        if (currentNome.endsWith(sufixo)) {
          // Já termina com o sufixo, não alterar
          continue
        }

        rec.set('nome', currentNome + sufixo)
        app.save(rec)
        grupo3Renomeados++
      }
    }

    console.log(
      '[migration 0265] Grupo 3: ' +
        grupo3Renomeados +
        ' registros homônimos ambíguos renomeados com sufixo.',
    )

    // =========================================================================
    // PASSO 3 — REGRA CERBERO NA COLEÇÃO regras_negocio
    // =========================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Plano de Contas'
    const tituloRegra = 'Espelhos do Plano de Contas: um espelho por origem e nomes únicos por pai'
    const textoRegra =
      'DADO a criação de um espelho de conta N4 por qualquer caminho, QUANDO já existe espelho ativo do mesmo origem_tipo e origem_id, ENTÃO nada é criado e a conta existente é reutilizada, e QUANDO existe espelho ativo homônimo sob o mesmo pai de outra origem, ENTÃO o novo espelho nasce com sufixo do tipo entre parênteses, nunca havendo dois espelhos ativos do mesmo origem nem dois registros ativos de mesmo tipo, nome e pai.'
    const versaoOrigem = 'v0.0.1196'
    const statusRegra = 'Ativa'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: moduloRegra,
          titulo: tituloRegra,
          tituloBusca: 'Espelhos do Plano de Contas: um espelho por origem',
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
      console.log('[migration 0265] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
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
      console.log('[migration 0265] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão da regra CERBERO
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Plano de Contas',
          titulo: 'Espelhos do Plano de Contas: um espelho por origem e nomes únicos por pai',
        },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
