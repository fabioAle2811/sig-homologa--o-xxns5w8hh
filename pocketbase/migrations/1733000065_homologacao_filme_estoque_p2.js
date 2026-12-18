/// <reference path="../pb_data/types.d.ts" />
// 1733000065_homologacao_filme_estoque_p2.js — SOMENTE HOMOLOGAÇÃO (17/12/2026)
//
// COMPLETA O FILME DE ESTOQUE — parte 2 de 5: 01/11 a 07/11/2026 (2.358 movimentos).
//
// Mesmo desenho da parte 1 (que gravou 6.246/6.246 exato). Ver o cabeçalho da 1733000064
// para o racional completo: autenticar, INSERT OR IGNORE por id, SQL direto sem hooks,
// sem o campo observacao, e FALHAR se a leitura vier vazia.

migrate(
  (app) => {
    let podeRodar = false
    try {
      podeRodar = app.countRecords('movimentacoes_estoque') < 70000
    } catch (_) {
      podeRodar = false
    }
    if (!podeRodar) {
      console.log('[1733000065] filme ja completo nesta base: nada a fazer.')
      return
    }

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

    const colecao = 'movimentacoes_estoque'
    const FILTRO = 'data >= "2026-11-01 00:00:00.000Z" && data < "2026-11-08 00:00:00.000Z"'
    const CAMPOS =
      'id,item_tipo,item_sku,item_produto,tipo,quantidade,saldo_resultante,unidade,filial,data,origem,custo_unitario,valor_total,custo_origem'
    const listaCampos = CAMPOS.split(',')
    const colunas = []
    for (let i = 0; i < listaCampos.length; i++) colunas.push(listaCampos[i])
    colunas.push('created')
    colunas.push('updated')
    const marcas = []
    for (let i = 0; i < colunas.length; i++) marcas.push('{:v' + i + '}')
    const sql =
      'INSERT OR IGNORE INTO ' +
      colecao +
      ' (' +
      colunas.join(', ') +
      ') VALUES (' +
      marcas.join(', ') +
      ')'

    const cab = { Authorization: token }
    const agora = new Date().toISOString().replace('T', ' ').replace('Z', 'Z')

    let esperado = -1
    try {
      const chk = $http.send({
        url:
          BASE +
          '/api/collections/' +
          colecao +
          '/records?perPage=1&filter=' +
          encodeURIComponent(FILTRO),
        method: 'GET',
        headers: cab,
        timeout: 60,
      })
      if (chk.statusCode === 200 && chk.json) esperado = Number(chk.json.totalItems || 0)
    } catch (_) {}
    if (esperado <= 0) {
      throw new Error('Leitura voltou vazia (esperado > 0): abortar em vez de passar verde.')
    }

    let pagina = 1
    let inseridos = 0
    let falhas = 0
    const urlBase =
      BASE +
      '/api/collections/' +
      colecao +
      '/records?perPage=500&sort=id&fields=' +
      encodeURIComponent(CAMPOS) +
      '&filter=' +
      encodeURIComponent(FILTRO)

    for (;;) {
      const res = $http.send({
        url: urlBase + '&page=' + pagina,
        method: 'GET',
        headers: cab,
        timeout: 90,
      })
      if (res.statusCode !== 200 || !res.json) {
        throw new Error('Producao recusou pagina ' + pagina + ': HTTP ' + res.statusCode)
      }
      const itens = res.json.items || []
      if (itens.length === 0 && pagina === 1) {
        throw new Error('Pagina 1 veio vazia com esperado=' + esperado)
      }
      for (let i = 0; i < itens.length; i++) {
        const dado = itens[i]
        const params = {}
        for (let c = 0; c < listaCampos.length; c++) {
          let valor = dado[listaCampos[c]]
          if (valor === undefined) valor = null
          if (valor !== null && typeof valor === 'object') valor = JSON.stringify(valor)
          params['v' + c] = valor
        }
        params['v' + listaCampos.length] = agora
        params['v' + (listaCampos.length + 1)] = agora
        try {
          app.db().newQuery(sql).bind(params).execute()
          inseridos++
        } catch (err) {
          falhas++
          if (falhas <= 3) console.log('[1733000065] falha em ' + dado.id + ': ' + String(err))
        }
      }
      if (itens.length < 500) break
      pagina++
    }

    if (inseridos === 0) {
      throw new Error('Esperado ' + esperado + ' e nenhum registro inserido.')
    }
    console.log('[1733000065] ' + inseridos + '/' + esperado + (falhas ? ' falhas:' + falhas : ''))
    console.log('[1733000065] total no filme agora: ' + Number(app.countRecords(colecao)))
  },
  (app) => {},
)
