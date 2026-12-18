// pocketbase/hooks/ficha_individuais_endpoint.js
//
// POST /backend/v1/ficha/individuais — FICHA TÉCNICA DAS PIZZAS INDIVIDUAIS (17/12/2026).
//
// Decisão do dono (17/12/2026): a ficha da Individual é a da Grande do mesmo sabor,
//   - o "Kit Pizza Grande" sai e entra o "Kit Pizza Individual" (mesma quantidade);
//   - todos os demais itens entram a 70% da quantidade da Grande (exato, sem
//     arredondar unidade: 1 UNID vira 0,7 UNID);
//   - só preenche Individual com ficha VAZIA. Individual que já tem linha fica de fora
//     e aparece em "pulados" (nada é apagado nem sobrescrito).
//
// Pareamento: produtos ativos da categoria "PIZZAS" (Grande) x "PIZZAS INDIVIDUAIS".
// O nome da Individual sem a palavra "Individual" tem de ser IGUAL ao da Grande
// (sem diferenciar maiúsculas). Sem par, par duplicado ou Grande sem ficha: pula.
//
// Query:
//   exec=1   grava. Sem a flag = SIMULAÇÃO: devolve o que seria gravado e não grava.
// Auth: superusuário, usuário admin ou o segredo FT_INDIVIDUAIS_TOKEN no formato
//   "<token>|<expira_em_epoch_ms>" (token de serviço de vida curta, aberto pelo agente
//   só para esta carga e encerrado depois), enviado em X-Token.
//
// Idempotente: rodar de novo depois de gravar não cria nada (as Individuais já têm
// ficha). A gravação é numa transação só; ao fim, relê e confere linha por linha.
// As linhas são gravadas com $app.save (sem passar pelos hooks de *Request*), por isso
// as validações de produto_insumos.js são refeitas aqui: tipo do pai, quantidade > 0,
// componente repetido, componente igual ao pai.
// JSVM: tudo dentro do callback.

routerAdd('POST', '/backend/v1/ficha/individuais', (e) => {
  const LOG = '[ficha_individuais]'
  const FATOR = 0.7
  const CAT_GRANDE = 'PIZZAS'
  const CAT_INDIVIDUAL = 'PIZZAS INDIVIDUAIS'
  const NOME_KIT_GRANDE = 'Kit Pizza Grande'
  const NOME_KIT_INDIVIDUAL = 'Kit Pizza Individual'
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}
    const headers = info.headers || {}

    const primeiro = function (v) {
      if (v === undefined || v === null) return ''
      if (Array.isArray(v)) return v.length ? String(v[0]) : ''
      return String(v)
    }
    const lerMapa = function (map, chave) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === chave) return primeiro(map[k]).trim()
      }
      return ''
    }

    // ---------- 1) autorização ----------
    const auth = info.auth || null
    let autorizado = false
    try {
      if (
        auth &&
        (auth.collectionName === '_superusers' ||
          (typeof auth.isSuperuser === 'function' && auth.isSuperuser()))
      ) {
        autorizado = true
      }
    } catch (_) {}
    try {
      if (!autorizado && auth && String(auth.getString('role') || '').toLowerCase() === 'admin') {
        autorizado = true
      }
    } catch (_) {}
    if (!autorizado) {
      // requestInfo().headers vem com "-" trocado por "_" (x_token); o cabeçalho cru é a fonte
      let tok = ''
      try {
        tok = String(e.request.header.get('X-Token') || '').trim()
      } catch (_) {}
      if (!tok) tok = lerMapa(headers, 'x_token') || lerMapa(headers, 'x-token')
      let bruto = ''
      try {
        bruto = String($secrets.get('FT_INDIVIDUAIS_TOKEN') || '').trim()
      } catch (_) {}
      const partes = bruto.split('|')
      const chave = partes[0] || ''
      const expira = Number(partes[1] || 0)
      if (tok && chave.length >= 32 && tok === chave && expira && Date.now() < expira) {
        autorizado = true
      }
    }
    if (!autorizado) {
      return e.json(403, { sucesso: false, mensagem: 'Acesso restrito a administrador.' })
    }

    const s = primeiro(query.exec).trim().toLowerCase()
    const exec = s === '1' || s === 'true' || s === 'sim'

    // ---------- 2) cadastro ----------
    const kitPorNome = function (nome) {
      const r = $app.findRecordsByFilter('produtos', 'nome = {:n} && ativo = true', '', 0, 0, {
        n: nome,
      })
      return r || []
    }
    const kitsG = kitPorNome(NOME_KIT_GRANDE)
    const kitsI = kitPorNome(NOME_KIT_INDIVIDUAL)
    if (kitsG.length !== 1 || kitsI.length !== 1) {
      return e.json(200, {
        sucesso: false,
        mensagem:
          'Kits não encontrados de forma única: "' +
          NOME_KIT_GRANDE +
          '"=' +
          kitsG.length +
          ', "' +
          NOME_KIT_INDIVIDUAL +
          '"=' +
          kitsI.length +
          '. Nada foi gravado.',
      })
    }
    const kitG = kitsG[0].id
    const kitI = kitsI[0].id

    // Categoria: o texto `produtos.categoria` deixou de ser gravado pela tela em 08/12
    // (produto novo nasce vazio); a categoria real é a conta N3 (`plano_conta_pai`).
    // Junta os dois: produtos com o texto da categoria + todos os produtos ativos das
    // mesmas contas N3 que esses produtos usam.
    const porCategoria = function (cat) {
      const porTexto =
        $app.findRecordsByFilter('produtos', 'categoria = {:c} && ativo = true', 'codigo', 0, 0, {
          c: cat,
        }) || []
      const vistos = {}
      const contas = {}
      const out = []
      for (let i = 0; i < porTexto.length; i++) {
        vistos[porTexto[i].id] = true
        out.push(porTexto[i])
        const pc = porTexto[i].getString('plano_conta_pai')
        if (pc) contas[pc] = true
      }
      for (const pc in contas) {
        const daConta =
          $app.findRecordsByFilter(
            'produtos',
            'plano_conta_pai = {:pc} && ativo = true',
            'codigo',
            0,
            0,
            { pc: pc },
          ) || []
        for (let i = 0; i < daConta.length; i++) {
          if (vistos[daConta[i].id]) continue
          vistos[daConta[i].id] = true
          out.push(daConta[i])
        }
      }
      return out
    }
    const grandes = porCategoria(CAT_GRANDE)
    const individuais = porCategoria(CAT_INDIVIDUAL)

    const chaveNome = function (nome) {
      return String(nome || '')
        .replace(/\bindividual\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    }
    const grandesPorNome = {}
    for (let i = 0; i < grandes.length; i++) {
      const k = chaveNome(grandes[i].getString('nome'))
      if (!grandesPorNome[k]) grandesPorNome[k] = []
      grandesPorNome[k].push(grandes[i])
    }

    const linhasDe = function (produtoId) {
      return (
        $app.findRecordsByFilter('produto_insumos', 'produto_id = {:p}', 'ordem', 0, 0, {
          p: produtoId,
        }) || []
      )
    }
    const nomeCache = {}
    const nomeComponente = function (tipo, id) {
      const k = tipo + ':' + id
      if (nomeCache[k] !== undefined) return nomeCache[k]
      let n = ''
      try {
        const r = $app.findRecordById(tipo === 'sku' ? 'skus' : 'produtos', id)
        n = tipo === 'sku' ? r.getString('item') : r.getString('nome')
      } catch (_) {
        n = '(não encontrado ' + id + ')'
      }
      nomeCache[k] = n
      return n
    }
    const arred = function (v) {
      return Math.round(v * 1000000) / 1000000
    }

    // ---------- 3) plano ----------
    const plano = []
    const pulados = []
    for (let i = 0; i < individuais.length; i++) {
      const ind = individuais[i]
      const nomeInd = ind.getString('nome')
      const tipoInd = ind.getString('tipo')
      const pula = function (motivo) {
        pulados.push({ codigo: ind.getInt('codigo'), individual: nomeInd, motivo: motivo })
      }
      if (tipoInd === 'Revenda' || tipoInd === 'Composto') {
        pula('Individual do tipo ' + tipoInd + ' não recebe insumo/produto preparado.')
        continue
      }
      const atuais = linhasDe(ind.id)
      if (atuais.length > 0) {
        pula('Já tem ficha (' + atuais.length + ' linhas): não mexi.')
        continue
      }
      const pares = grandesPorNome[chaveNome(nomeInd)] || []
      if (pares.length !== 1) {
        pula(
          pares.length === 0
            ? 'Sem Grande do mesmo sabor.'
            : 'Mais de uma Grande com o mesmo nome.',
        )
        continue
      }
      const gr = pares[0]
      const base = linhasDe(gr.id)
      if (base.length === 0) {
        pula('A Grande "' + gr.getString('nome') + '" está sem ficha.')
        continue
      }
      let nKit = 0
      const vistos = {}
      const novas = []
      let erro = ''
      for (let j = 0; j < base.length; j++) {
        const l = base[j]
        const tipo = l.getString('item_tipo')
        let comp = tipo === 'sku' ? l.getString('sku_id') : l.getString('produto_componente_id')
        const qG = Number(l.get('quantidade')) || 0
        let qI = 0
        if (tipo === 'produto' && comp === kitG) {
          nKit++
          comp = kitI
          qI = qG
        } else {
          qI = arred(qG * FATOR)
        }
        if (!(qI > 0)) {
          erro = 'Quantidade zero ou inválida em "' + nomeComponente(tipo, comp) + '".'
          break
        }
        if (tipo === 'produto' && comp === ind.id) {
          erro = 'Componente igual ao próprio produto.'
          break
        }
        if (vistos[tipo + ':' + comp]) {
          erro = 'Componente repetido na Grande: "' + nomeComponente(tipo, comp) + '".'
          break
        }
        vistos[tipo + ':' + comp] = true
        novas.push({
          item_tipo: tipo,
          componente: comp,
          componente_nome: nomeComponente(tipo, comp),
          qtd_grande: qG,
          quantidade: qI,
          unidade: l.getString('unidade'),
          ordem: l.get('ordem'),
          observacao: l.getString('observacao'),
        })
      }
      if (!erro && nKit !== 1)
        erro = 'A Grande tem ' + nKit + ' linhas de "' + NOME_KIT_GRANDE + '".'
      if (erro) {
        pula(erro)
        continue
      }
      plano.push({
        produto_id: ind.id,
        codigo: ind.getInt('codigo'),
        individual: nomeInd,
        grande: gr.getString('nome'),
        grande_codigo: gr.getInt('codigo'),
        linhas: novas,
      })
    }

    let totalLinhas = 0
    for (let i = 0; i < plano.length; i++) totalLinhas += plano[i].linhas.length

    const resumo = {
      modo: exec ? 'gravacao' : 'simulacao',
      fator: FATOR,
      grandes: grandes.length,
      individuais: individuais.length,
      a_preencher: plano.length,
      linhas: totalLinhas,
      pulados: pulados.length,
    }

    if (!exec) {
      return e.json(200, { sucesso: true, resumo: resumo, plano: plano, pulados: pulados })
    }

    // ---------- 4) gravação ----------
    const col = $app.findCollectionByNameOrId('produto_insumos')
    $app.runInTransaction((tx) => {
      for (let i = 0; i < plano.length; i++) {
        const p = plano[i]
        const existentes = tx.findRecordsByFilter(
          'produto_insumos',
          'produto_id = {:p}',
          '',
          1,
          0,
          { p: p.produto_id },
        )
        if (existentes && existentes.length > 0) {
          throw new Error('A Individual "' + p.individual + '" ganhou ficha durante a carga.')
        }
        for (let j = 0; j < p.linhas.length; j++) {
          const l = p.linhas[j]
          const r = new Record(col)
          r.set('produto_id', p.produto_id)
          r.set('item_tipo', l.item_tipo)
          if (l.item_tipo === 'sku') r.set('sku_id', l.componente)
          else r.set('produto_componente_id', l.componente)
          r.set('quantidade', l.quantidade)
          r.set('unidade', l.unidade)
          r.set('ordem', l.ordem)
          r.set('observacao', l.observacao)
          tx.save(r)
        }
      }
    })

    // ---------- 5) conferência ----------
    const divergencias = []
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const gravadas = linhasDe(p.produto_id)
      if (gravadas.length !== p.linhas.length) {
        divergencias.push(
          p.individual + ': esperado ' + p.linhas.length + ', gravado ' + gravadas.length,
        )
        continue
      }
      const mapa = {}
      for (let j = 0; j < gravadas.length; j++) {
        const g = gravadas[j]
        const t = g.getString('item_tipo')
        const c = t === 'sku' ? g.getString('sku_id') : g.getString('produto_componente_id')
        mapa[t + ':' + c] = Number(g.get('quantidade'))
      }
      for (let j = 0; j < p.linhas.length; j++) {
        const l = p.linhas[j]
        const q = mapa[l.item_tipo + ':' + l.componente]
        if (q === undefined || Math.abs(q - l.quantidade) > 1e-9) {
          divergencias.push(
            p.individual +
              ': ' +
              l.componente_nome +
              ' esperado ' +
              l.quantidade +
              ', gravado ' +
              q,
          )
        }
      }
    }
    console.log(
      LOG +
        ' gravacao: individuais=' +
        plano.length +
        ' linhas=' +
        totalLinhas +
        ' pulados=' +
        pulados.length +
        ' divergencias=' +
        divergencias.length,
    )
    return e.json(200, {
      sucesso: divergencias.length === 0,
      resumo: resumo,
      divergencias: divergencias,
      pulados: pulados,
      plano: plano,
    })
  } catch (err) {
    console.error(LOG + ' erro: ' + String(err))
    return e.json(500, { sucesso: false, mensagem: 'Erro na carga: ' + String(err) })
  }
})
