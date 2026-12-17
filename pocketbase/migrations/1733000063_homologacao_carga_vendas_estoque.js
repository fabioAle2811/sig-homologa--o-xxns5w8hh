/// <reference path="../pb_data/types.d.ts" />
// 1733000063_homologacao_carga_vendas_estoque.js — SOMENTE HOMOLOGAÇÃO (17/12/2026)
//
// CORRIGE E EXECUTA a carga que a 1733000061 tentou. Aquela versao rodou VERDE e nao
// inseriu nada: ela lia a API de producao SEM AUTENTICACAO, e o PocketBase responde
// HTTP 200 com totalItems: 0 e items: [] quando o listRule barra o acesso anonimo —
// o mesmo padrao do "token expirado = 200 com 0 registros". Zero pagina, zero item, e
// o artefato parecia perfeito. Provado medindo: sem auth 0, com auth 2.229.
//
// O que esta versao faz diferente:
//  1. AUTENTICA na producao antes de ler e leva o token no header.
//  2. Se uma pagina vier VAZIA onde deveria haver registro, FALHA — nunca "passa" vazio.
//  3. Confere a contagem esperada no inicio e compara com o que inseriu no fim.
//
// Traz: vendas, vendas_itens e movimentacoes_estoque, recorte data >= 01/12/2026.
//
// REGRAS
//  1. INSERT OR IGNORE com o MESMO id: rodar 2x nao duplica e nao sobrescreve nada.
//  2. Nada de hooks: e SQL puro — nao gera movimento de estoque, recorrencia nem CMV.
//  3. movimentacoes_estoque vem sem o campo observacao (53 KB de 299 KB por pagina).
//  4. Em producao esta migracao nao faz nada (so roda se a base for a da homologacao).

migrate(
  (app) => {
    // Trava de seguranca: esta carga e da homologacao.
    let podeRodar = false
    try {
      podeRodar = app.countRecords('vendas') === 0
    } catch (_) {
      podeRodar = false
    }
    if (!podeRodar) {
      console.log('[1733000063] ja ha vendas nesta base: nada a fazer.')
      return
    }

    const BASE = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'
    const email = String($secrets.get('PRODUCAO_CARGA_EMAIL') || '')
    const senha = String($secrets.get('PRODUCAO_CARGA_SENHA') || '')
    if (!email || !senha) {
      throw new Error('Sem credencial de leitura da producao: nada foi alterado.')
    }

    // ---- 1. AUTENTICA (sem isso a API responde 200 com zero registros) ----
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
    console.log('[1733000063] autenticado na producao.')

    const FILTRO = 'data >= "2026-12-01 00:00:00.000Z"'
    const CAMPOS_MOV =
      'id,item_tipo,item_sku,item_produto,tipo,quantidade,saldo_resultante,unidade,filial,data,origem,custo_unitario,valor_total,custo_origem'
    const CAMPOS_VENDAS =
      'id,ativo,bandeira,caixa,canal,canal_detalhe,cliente,data,desconto,desconto_ifood,desconto_loja,desconto_origem,desconto_split_fonte,display_id_ifood,filial,funcionario,hora,id_ifood,id_ped,lote_id,modalidade,motivo_exclusao,numero_pedido,observacao,origem_pedido,tipo_operacao,turno,validado,valor'
    const CAMPOS_ITENS =
      'id,cliente,cliente_norm,cmv_cobertura,cmv_detalhe,cmv_status,data,duracao_min,entregador,filial,grupo,hora_entrega,id_ped,lote_id,numero_pedido,observacao,origem,produto,produto_id,quantidade,sabores,valor'

    // temData: a colecao TEM as colunas created/updated? vendas_itens NAO tem
    // (conferido na definicao da colecao) — incluir essas colunas no INSERT daria
    // 'no such column' e, por ser migracao transacional, reverteria a carga inteira.
    const PLANO = [
      { colecao: 'vendas', campos: CAMPOS_VENDAS, temData: true },
      { colecao: 'vendas_itens', campos: CAMPOS_ITENS, temData: false },
      { colecao: 'movimentacoes_estoque', campos: CAMPOS_MOV, temData: true },
    ]

    const agora = new Date().toISOString().replace('T', ' ').replace('Z', 'Z')
    const resumo = []

    for (let p = 0; p < PLANO.length; p++) {
      const colecao = PLANO[p].colecao
      const listaCampos = PLANO[p].campos.split(',')
      const colunas = []
      for (let i = 0; i < listaCampos.length; i++) colunas.push(listaCampos[i])
      const temData = PLANO[p].temData === true
      if (temData) {
        colunas.push('created')
        colunas.push('updated')
      }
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

      // contagem esperada, ja autenticado — se vier 0, e falha, nao "verde"
      const cab = { Authorization: token }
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
        throw new Error(
          'Leitura de ' + colecao + ' voltou vazia (esperado > 0): abortar em vez de passar verde.',
        )
      }

      let pagina = 1
      let inseridos = 0
      let falhas = 0
      const urlBase =
        BASE +
        '/api/collections/' +
        colecao +
        '/records?perPage=500&sort=id&fields=' +
        encodeURIComponent(PLANO[p].campos) +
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
          throw new Error(
            'Producao recusou ' + colecao + ' pagina ' + pagina + ': HTTP ' + res.statusCode,
          )
        }
        const itens = res.json.items || []
        if (itens.length === 0 && pagina === 1) {
          throw new Error('Pagina 1 de ' + colecao + ' veio vazia com esperado=' + esperado)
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
          if (temData) {
            params['v' + listaCampos.length] = agora
            params['v' + (listaCampos.length + 1)] = agora
          }
          try {
            app.db().newQuery(sql).bind(params).execute()
            inseridos++
          } catch (err) {
            falhas++
            if (falhas <= 3) {
              console.log('[1733000063] falha em ' + colecao + '/' + dado.id + ': ' + String(err))
            }
          }
        }

        if (itens.length < 500) break
        pagina++
      }

      if (inseridos === 0) {
        throw new Error(colecao + ': esperado ' + esperado + ' registros e nenhum foi inserido.')
      }
      resumo.push(
        colecao + '=' + inseridos + '/' + esperado + (falhas ? ' [falhas:' + falhas + ']' : ''),
      )
    }

    console.log('[1733000063] ' + resumo.join(' '))

    const prova = []
    const conta = ['vendas', 'vendas_itens', 'movimentacoes_estoque']
    for (let i = 0; i < conta.length; i++) {
      try {
        prova.push(conta[i] + '=' + Number(app.countRecords(conta[i])))
      } catch (_) {
        prova.push(conta[i] + '=?')
      }
    }
    console.log('[1733000063] CONTAGEM FINAL -> ' + prova.join(' '))
  },
  (app) => {},
)
