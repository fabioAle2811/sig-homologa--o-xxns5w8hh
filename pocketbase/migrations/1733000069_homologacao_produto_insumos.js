/// <reference types="pocketbase" />
// 1733000069_homologacao_produto_insumos.js — SOMENTE HOMOLOGACAO (17/12/2026)
//
// CARGA DA FICHA TECNICA (produto_insumos). Medido em 17/12 21h:
// producao 456 linhas x homologacao 321 -> faltam 135.
//
// COMO ESTA MIGRACAO DECIDE O QUE CARREGAR (sem lista escrita a mao):
//  1. le os ids que a homologacao JA tem;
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
    const HOMOLOG = 'https://sig-homologacao-9b274.shrd01.internal.goskip.dev'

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

    const jaTem = {}
    const local = lerTudo(
      HOMOLOG + '/api/collections/' + colecao + '/records?perPage=500&fields=id',
      'homologacao',
    )
    for (let i = 0; i < local.length; i++) jaTem[local[i].id] = true
    if (local.length === 0) {
      throw new Error(
        'A homologacao devolveu zero linhas de ficha: abortar, nao ha o que comparar.',
      )
    }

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

    const candidatos = []
    for (let i = 0; i < producao.length; i++) {
      if (!jaTem[producao[i].id]) candidatos.push(producao[i])
    }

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

    const skusOk = existentesAqui('skus', skuIds)
    const prodsOk = existentesAqui('produtos', prodIds)

    const validos = []
    const descartados = []
    for (let i = 0; i < candidatos.length; i++) {
      const c = candidatos[i]
      let motivo = ''
      if (!c.produto_id) motivo = 'sem produto_id'
      else if (!prodsOk[c.produto_id]) motivo = 'produto ' + c.produto_id + ' nao existe aqui'
      else if (c.item_tipo === 'sku') {
        if (!c.sku_id) motivo = 'item_tipo sku sem sku_id'
        else if (!skusOk[c.sku_id]) motivo = 'sku ' + c.sku_id + ' nao existe aqui'
      } else if (c.item_tipo === 'produto') {
        if (!c.produto_componente_id) motivo = 'item_tipo produto sem componente'
        else if (!prodsOk[c.produto_componente_id])
          motivo = 'componente ' + c.produto_componente_id + ' nao existe aqui'
      } else {
        motivo = 'item_tipo desconhecido: ' + String(c.item_tipo)
      }
      if (motivo) descartados.push({ id: c.id, motivo: motivo })
      else validos.push(c)
    }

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
        local.length +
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
