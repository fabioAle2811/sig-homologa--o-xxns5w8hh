/// <reference types="pocketbase" />
// 1733000069_homologacao_produto_insumos.js — SOMENTE HOMOLOGACAO (17/12/2026)
//
// CARGA DA FICHA TECNICA (produto_insumos). Medido em 17/12 21h:
// producao 456 linhas x homologacao 321 -> faltam 135.
//
// COMO ESTA MIGRACAO DECIDE O QUE CARREGAR (sem lista escrita a mao):
//  1. le os ids que ja existem AQUI, do proprio banco (app), sem HTTP;
//  2. le a producao inteira;
//  3. o que sobra e o candidato;
//  4. ANTES de inserir, confere que TODA referencia existe aqui:
//     produto_id, item_tipo e (sku_id ou produto_componente_id).
//     Ficha cuja referencia nao existe vira linha fantasma na tela — nao entra.
//  5. o que ficou de fora e IMPRESSO no log, com o motivo. Nada some em silencio.
//
// O ultimo passo importa: a homologacao foi copiada em 16/12 e a producao seguiu
// andando, entao ha linhas legitimas cujo SKU nasceu DEPOIS da copia. Elas devem
// ficar de fora ate o cadastro ser atualizado — e isso precisa estar visivel.
//
// PRESERVA created/updated originais. As cargas anteriores (vendas, estoque)
// carimbaram tudo com a hora da carga e por isso la nao se distingue "copiado"
// de "nascido aqui" pelo created. Aqui nao se repete o erro.
//
// HISTORICO: a 1a versao lia os ids locais pela API usando o token da producao e
// recebia zero linhas no outro host. A trava abortou antes de gravar qualquer
// coisa (era o proposito dela). Agora o local sai direto do banco.

migrate(
  (app) => {
    const BASE = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'
    const email = String($secrets.get('PRODUCAO_CARGA_EMAIL') || '')
    const senha = String($secrets.get('PRODUCAO_CARGA_SENHA') || '')
    if (!email || !senha) {
      throw new Error('Sem credencial de leitura da producao: nada foi alterado.')
    }

    let token = ''
    try {
      const authRes = $http.send({
        url: BASE + '/api/collections/users/auth-with-password',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity: email, password: senha }),
        timeout: 60,
      })
      if (authRes.statusCode !== 200 || !authRes.json || !authRes.json.token) {
        throw new Error('HTTP ' + authRes.statusCode)
      }
      token = String(authRes.json.token)
    } catch (err) {
      throw new Error('Falha ao autenticar na producao: ' + String(err))
    }

    const cab = { Authorization: token }
    const colecao = 'produto_insumos'
    const CAMPOS =
      'id,produto_id,item_tipo,sku_id,produto_componente_id,quantidade,unidade,ordem,observacao,created,updated'
    const listaCampos = CAMPOS.split(',')

    function lerTudo(url, rotulo) {
      const saida = []
      let pagina = 1
      for (;;) {
        const res = $http.send({
          url: url + '&page=' + pagina,
          method: 'GET',
          headers: cab,
          timeout: 90,
        })
        if (res.statusCode !== 200 || !res.json) {
          throw new Error(rotulo + ' recusou a pagina ' + pagina + ': HTTP ' + res.statusCode)
        }
        const itens = res.json.items || []
        for (let i = 0; i < itens.length; i++) saida.push(itens[i])
        if (itens.length < 500) break
        pagina++
      }
      return saida
    }

    // 1. o que ja existe AQUI, direto do banco da migracao (sem HTTP).
    const jaTem = {}
    let temLocal = 0
    try {
      const linhas = app
        .db()
        .newQuery('SELECT id FROM ' + colecao)
        .all()
      for (let i = 0; i < linhas.length; i++) {
        const row = linhas[i]
        const id = typeof row.get === 'function' ? row.get('id') : row.id
        jaTem[String(id)] = true
        temLocal++
      }
    } catch (err) {
      throw new Error('Nao consegui ler a ficha local: ' + String(err))
    }
    if (temLocal === 0) {
      throw new Error('A ficha local veio vazia: abortar, nao ha o que comparar.')
    }

    // 2. a producao inteira
    const producao = lerTudo(
      BASE +
        '/api/collections/' +
        colecao +
        '/records?perPage=500&fields=' +
        encodeURIComponent(CAMPOS),
      'producao',
    )
    if (producao.length === 0) {
      throw new Error('A producao devolveu zero linhas: abortar.')
    }

    // 3. candidatos
    const candidatos = []
    for (let i = 0; i < producao.length; i++) {
      if (!jaTem[producao[i].id]) candidatos.push(producao[i])
    }

    // 4. integridade: toda referencia tem de existir aqui
    const skuIds = []
    const prodIds = []
    const vistosSku = {}
    const vistosProd = {}
    for (let i = 0; i < candidatos.length; i++) {
      const c = candidatos[i]
      if (c.produto_id && !vistosProd[c.produto_id]) {
        vistosProd[c.produto_id] = true
        prodIds.push(c.produto_id)
      }
      if (c.produto_componente_id && !vistosProd[c.produto_componente_id]) {
        vistosProd[c.produto_componente_id] = true
        prodIds.push(c.produto_componente_id)
      }
      if (c.sku_id && !vistosSku[c.sku_id]) {
        vistosSku[c.sku_id] = true
        skuIds.push(c.sku_id)
      }
    }

    function existentesAqui(colecaoAlvo, ids) {
      const achou = {}
      if (ids.length === 0) return achou
      for (let i = 0; i < ids.length; i += 25) {
        const lote = ids.slice(i, i + 25)
        const partes = []
        for (let j = 0; j < lote.length; j++) partes.push('id="' + lote[j] + '"')
        const res = $http.send({
          url:
            BASE +
            '/api/collections/' +
            colecaoAlvo +
            '/records?perPage=500&fields=id&filter=' +
            encodeURIComponent(partes.join(' || ')),
          method: 'GET',
          headers: cab,
          timeout: 60,
        })
        if (res.statusCode !== 200 || !res.json) {
          throw new Error('Falha ao conferir ' + colecaoAlvo + ': HTTP ' + res.statusCode)
        }
        const itens = res.json.items || []
        for (let k = 0; k < itens.length; k++) achou[itens[k].id] = true
      }
      return achou
    }

    // skus/produtos sao LIDOS DA PRODUCAO (fonte da verdade) e conferidos contra
    // o que existe aqui, lendo o banco local.
    const prodsProd = existentesAqui('produtos', prodIds)
    const skusProd = existentesAqui('skus', skuIds)
    if (prodIds.length > 0 && Object.keys(prodsProd).length === 0) {
      throw new Error('Nenhum produto da referencia existe na producao: abortar.')
    }
    if (skuIds.length > 0 && Object.keys(skusProd).length === 0) {
      throw new Error('Nenhum sku da referencia existe na producao: abortar.')
    }

    function tenhoAqui(colecaoAlvo, id) {
      try {
        const linhas = app
          .db()
          .newQuery('SELECT id FROM ' + colecaoAlvo + ' WHERE id = {:id}')
          .bind({ id: id })
          .all()
        return linhas.length > 0
      } catch (err) {
        return false
      }
    }

    const validos = []
    const descartados = []
    for (let i = 0; i < candidatos.length; i++) {
      const c = candidatos[i]
      let motivo = ''
      if (!c.produto_id) motivo = 'sem produto_id'
      else if (!prodsProd[c.produto_id])
        motivo = 'produto ' + c.produto_id + ' nao existe na producao'
      else if (!tenhoAqui('produtos', c.produto_id))
        motivo = 'produto ' + c.produto_id + ' nao existe aqui'
      else if (c.item_tipo === 'sku') {
        if (!c.sku_id) motivo = 'item_tipo sku sem sku_id'
        else if (!skusProd[c.sku_id]) motivo = 'sku ' + c.sku_id + ' nao existe na producao'
        else if (!tenhoAqui('skus', c.sku_id)) motivo = 'sku ' + c.sku_id + ' nao existe aqui'
      } else if (c.item_tipo === 'produto') {
        if (!c.produto_componente_id) motivo = 'item_tipo produto sem componente'
        else if (!prodsProd[c.produto_componente_id])
          motivo = 'componente ' + c.produto_componente_id + ' nao existe na producao'
        else if (!tenhoAqui('produtos', c.produto_componente_id))
          motivo = 'componente ' + c.produto_componente_id + ' nao existe aqui'
      } else {
        motivo = 'item_tipo desconhecido: ' + String(c.item_tipo)
      }
      if (motivo) descartados.push({ id: c.id, motivo: motivo })
      else validos.push(c)
    }

    // 5. grava o que passou, preservando created/updated
    const marcas = []
    for (let i = 0; i < listaCampos.length; i++) marcas.push('{:v' + i + '}')
    const sql =
      'INSERT OR IGNORE INTO ' +
      colecao +
      ' (' +
      listaCampos.join(', ') +
      ') VALUES (' +
      marcas.join(', ') +
      ')'

    let inseridos = 0
    let falhas = 0
    for (let i = 0; i < validos.length; i++) {
      const dado = validos[i]
      const params = {}
      for (let c = 0; c < listaCampos.length; c++) {
        let valor = dado[listaCampos[c]]
        if (valor === undefined) valor = null
        if (valor !== null && typeof valor === 'object') valor = JSON.stringify(valor)
        params['v' + c] = valor
      }
      try {
        app.db().newQuery(sql).bind(params).execute()
        inseridos++
      } catch (err) {
        falhas++
        if (falhas <= 5) console.log('[1733000069] falha em ' + dado.id + ': ' + String(err))
      }
    }

    console.log(
      '[1733000069] producao ' +
        producao.length +
        ' | homolog antes ' +
        temLocal +
        ' | candidatos ' +
        candidatos.length +
        ' | validos ' +
        validos.length +
        ' | inseridos ' +
        inseridos +
        (falhas ? ' | falhas ' + falhas : ''),
    )
    for (let i = 0; i < descartados.length; i++) {
      console.log('[1733000069] FORA ' + descartados[i].id + ': ' + descartados[i].motivo)
    }
    console.log('[1733000069] total na ficha agora: ' + Number(app.countRecords(colecao)))

    if (candidatos.length > 0 && validos.length === 0) {
      throw new Error(
        'Havia ' + candidatos.length + ' candidatos e nenhum passou na integridade: abortar.',
      )
    }
  },
  (app) => {},
)
