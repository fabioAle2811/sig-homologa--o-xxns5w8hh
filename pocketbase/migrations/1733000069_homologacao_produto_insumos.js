/// <reference types="pocketbase" />
// 1733000069_homologacao_produto_insumos.js — SOMENTE HOMOLOGACAO (17/12/2026)
//
// CARGA DA FICHA TECNICA (produto_insumos). Medido em 17/12 21h:
// producao 456 linhas x homologacao 321 -> faltam 135.
//
// DESENHO (sem lista de ids escrita a mao — escrever 133 ids a mao ja me fez
// inventar dois deles, e aquele arquivo foi descartado):
//  1. ids que ja existem AQUI: app.findRecordsByFilter (a migracao roda na
//     homologacao, entao `app` JA e o local; nada de HTTP para o proprio banco).
//  2. a producao inteira, paginada, por $http.
//  3. candidatos = o que a producao tem e aqui nao tem.
//  4. integridade: produto_id, item_tipo e (sku_id ou produto_componente_id)
//     precisam existir AQUI. Ficha orfa vira linha fantasma na tela.
//  5. o que ficou de fora e impresso no log, com o motivo.
//
// PRESERVA created/updated originais. As cargas anteriores (vendas, estoque)
// carimbaram tudo com a hora da carga; aqui nao se repete o erro.
//
// HISTORICO DAS TENTATIVAS (todas abortadas pela trava, nada gravado):
//   1a: lia a homologacao pela API usando o token da producao -> zero linhas.
//   2a: SELECT cru com .all() -> "Invalid variable type: must be a pointer".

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

    const colecao = 'produto_insumos'
    const CAMPOS =
      'id,produto_id,item_tipo,sku_id,produto_componente_id,quantidade,unidade,ordem,observacao,created,updated'
    const listaCampos = CAMPOS.split(',')
    const cab = { Authorization: token }

    // ---- 1. o que ja existe aqui -------------------------------------------
    function mapaLocal(colecaoAlvo) {
      const mapa = {}
      let offset = 0
      for (;;) {
        const lote = app.findRecordsByFilter(colecaoAlvo, '', '', 500, offset)
        for (let i = 0; i < lote.length; i++) mapa[lote[i].id] = true
        if (lote.length < 500) break
        offset += 500
      }
      return mapa
    }

    const jaTem = mapaLocal(colecao)
    const temLocal = Object.keys(jaTem).length
    if (temLocal === 0) {
      throw new Error('A ficha local veio vazia: abortar, nao ha o que comparar.')
    }

    // ---- 2. a producao inteira ---------------------------------------------
    function lerProducao(url, rotulo) {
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

    const producao = lerProducao(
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

    // ---- 3. candidatos ------------------------------------------------------
    const candidatos = []
    for (let i = 0; i < producao.length; i++) {
      if (!jaTem[producao[i].id]) candidatos.push(producao[i])
    }

    // ---- 4. integridade -----------------------------------------------------
    const locaisProdutos = mapaLocal('produtos')
    const locaisSkus = mapaLocal('skus')
    if (Object.keys(locaisProdutos).length === 0 || Object.keys(locaisSkus).length === 0) {
      throw new Error('Produtos ou skus locais vieram vazios: abortar.')
    }

    const validos = []
    const descartados = []
    for (let i = 0; i < candidatos.length; i++) {
      const c = candidatos[i]
      let motivo = ''
      if (!c.produto_id) {
        motivo = 'sem produto_id'
      } else if (!locaisProdutos[c.produto_id]) {
        motivo = 'produto ' + c.produto_id + ' nao existe aqui'
      } else if (c.item_tipo === 'sku') {
        if (!c.sku_id) motivo = 'item_tipo sku sem sku_id'
        else if (!locaisSkus[c.sku_id]) motivo = 'sku ' + c.sku_id + ' nao existe aqui'
      } else if (c.item_tipo === 'produto') {
        if (!c.produto_componente_id) motivo = 'item_tipo produto sem componente'
        else if (!locaisProdutos[c.produto_componente_id]) {
          motivo = 'componente ' + c.produto_componente_id + ' nao existe aqui'
        }
      } else {
        motivo = 'item_tipo desconhecido: ' + String(c.item_tipo)
      }
      if (motivo) descartados.push({ id: c.id, motivo: motivo })
      else validos.push(c)
    }

    // ---- 5. grava -----------------------------------------------------------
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
        if (valor === undefined || valor === '') valor = null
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
        ' | local antes ' +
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
