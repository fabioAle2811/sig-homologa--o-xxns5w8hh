/// <reference types="pocketbase" />
// 1733000070_homologacao_produto_insumos.js — SOMENTE HOMOLOGACAO (17/12/2026)
//
// CARGA DA FICHA TECNICA — 2a execucao. A 1733000069 marcou aplicado e NAO gravou
// nada: usei "INSERT OR IGNORE" e ele pulou todas as linhas que violavam constraint
// sem levantar erro; o contador dizia 133 inseridos e a ficha ficou em 321.
// Migracao aplicada e imutavel, entao a correcao vem em versao nova.
//
// Mudancas em relacao a 1733000069:
//   * "INSERT INTO" puro — o erro aparece em vez de ser engolido;
//   * o catch LEVANTA, nao conta falha e segue;
//   * no fim, confere a contagem: se nao subiu, falha.
//     Contar insercao sem conferir a contagem nao prova nada.
//
// Medido em 17/12 21h: producao 456 linhas x homologacao 321 -> faltam 135.
// Decide sozinha o que carregar (diff das duas bases + integridade das referencias),
// sem lista de ids escrita a mao. Preserva created/updated originais.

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

    const producao = []
    let pagina = 1
    for (;;) {
      const res = $http.send({
        url:
          BASE +
          '/api/collections/' +
          colecao +
          '/records?perPage=500&fields=' +
          encodeURIComponent(CAMPOS) +
          '&page=' +
          pagina,
        method: 'GET',
        headers: cab,
        timeout: 90,
      })
      if (res.statusCode !== 200 || !res.json) {
        throw new Error('Producao recusou a pagina ' + pagina + ': HTTP ' + res.statusCode)
      }
      const itens = res.json.items || []
      for (let i = 0; i < itens.length; i++) producao.push(itens[i])
      if (itens.length < 500) break
      pagina++
    }
    if (producao.length === 0) {
      throw new Error('A producao devolveu zero linhas: abortar.')
    }

    const candidatos = []
    for (let i = 0; i < producao.length; i++) {
      if (!jaTem[producao[i].id]) candidatos.push(producao[i])
    }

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

    const marcas = []
    for (let i = 0; i < listaCampos.length; i++) marcas.push('{:v' + i + '}')
    const sql =
      'INSERT INTO ' +
      colecao +
      ' (' +
      listaCampos.join(', ') +
      ') VALUES (' +
      marcas.join(', ') +
      ')'

    let inseridos = 0
    for (let i = 0; i < validos.length; i++) {
      const dado = validos[i]
      const params = {}
      for (let c = 0; c < listaCampos.length; c++) {
        let valor = dado[listaCampos[c]]
        if (valor === undefined) valor = null
        if (valor === '') valor = null
        if (valor !== null && typeof valor === 'object') valor = JSON.stringify(valor)
        params['v' + c] = valor
      }
      try {
        app.db().newQuery(sql).bind(params).execute()
        inseridos++
      } catch (err) {
        throw new Error(
          'Falha ao gravar ' +
            dado.id +
            ' (item_tipo=' +
            String(dado.item_tipo) +
            ', produto_id=' +
            String(dado.produto_id) +
            ', sku_id=' +
            String(dado.sku_id) +
            ', componente=' +
            String(dado.produto_componente_id) +
            '): ' +
            String(err),
        )
      }
    }

    const depois = Number(app.countRecords(colecao))
    console.log(
      '[1733000070] producao ' +
        producao.length +
        ' | local antes ' +
        temLocal +
        ' | candidatos ' +
        candidatos.length +
        ' | validos ' +
        validos.length +
        ' | inseridos ' +
        inseridos +
        ' | local depois ' +
        depois,
    )
    for (let i = 0; i < descartados.length; i++) {
      console.log('[1733000070] FORA ' + descartados[i].id + ': ' + descartados[i].motivo)
    }

    if (inseridos > 0 && depois <= temLocal) {
      throw new Error(
        'Contei ' +
          inseridos +
          ' inseridos mas a ficha continua em ' +
          depois +
          ' (era ' +
          temLocal +
          '): nada entrou de verdade.',
      )
    }
    if (candidatos.length > 0 && validos.length === 0) {
      throw new Error(
        'Havia ' + candidatos.length + ' candidatos e nenhum passou na integridade: abortar.',
      )
    }
  },
  (app) => {},
)
