/// <reference path="../pb_data/types.d.ts" />
// 1733000064_homologacao_filme_estoque_p1.js — SOMENTE HOMOLOGAÇÃO (17/12/2026)
//
// COMPLETA O FILME DE ESTOQUE — parte 1 de 5: 01/05/2026 a 31/10/2026 (6.246 movimentos).
//
// POR QUE PARTES: faltam 38.623 movimentos. Uma migracao unica estouraria o teto de
// operacoes do runtime e o tempo do apply. Cada parte carrega uma janela e, se falhar,
// as anteriores continuam gravadas (INSERT OR IGNORE e idempotente).
//
// POR QUE ISTO DESTRAVA O KARDEX: o hook estoque_espelho_reconcilia_cron deriva
// estoque_atual DO FILME. Com o filme comecando em dezembro, todo SKU com historico
// anterior era zerado (medido: 152 SKUs com saldo em producao x 7 na homologacao).
//
// REGRAS (as mesmas da carga de vendas, que funcionou)
//  1. AUTENTICA na producao: sem token a API responde 200 com zero registros e a carga
//     "passa verde" vazia — ja aconteceu uma vez aqui.
//  2. INSERT OR IGNORE com o MESMO id: idempotente, nao duplica, nao sobrescreve.
//  3. SQL direto (app.db().newQuery): nao dispara hook, nao gera cascata, e cabe no
//     teto de operacoes que o new Record() estouraria.
//  4. Sem o campo observacao (53 KB de 299 KB por pagina): texto descritivo.
//  5. FALHA se a leitura vier vazia ou se nada for inserido.

migrate(
  (app) => {
    // Trava: so roda na homologacao (la o filme nao tem 68 mil movimentos).
    let podeRodar = false
    try {
      podeRodar = app.countRecords('movimentacoes_estoque') < 40000
    } catch (_) {
      podeRodar = false
    }
    if (!podeRodar) {
      console.log('[1733000064] filme ja completo nesta base: nada a fazer.')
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
    const FILTRO = 'data >= "2026-05-01 00:00:00.000Z" && data < "2026-11-01 00:00:00.000Z"'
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
          if (falhas <= 3) console.log('[1733000064] falha em ' + dado.id + ': ' + String(err))
        }
      }
      if (itens.length < 500) break
      pagina++
    }

    if (inseridos === 0) {
      throw new Error('Esperado ' + esperado + ' e nenhum registro inserido.')
    }
    console.log('[1733000064] ' + inseridos + '/' + esperado + (falhas ? ' falhas:' + falhas : ''))
    console.log('[1733000064] total no filme agora: ' + Number(app.countRecords(colecao)))
  },
  (app) => {},
)
