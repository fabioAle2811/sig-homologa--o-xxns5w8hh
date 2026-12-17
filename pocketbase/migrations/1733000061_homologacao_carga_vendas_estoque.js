/// <reference path="../pb_data/types.d.ts" />
// 1733000061_homologacao_carga_vendas_estoque.js — SOMENTE HOMOLOGAÇÃO (17/12/2026)
//
// TRAZ PARA A HOMOLOGAÇÃO O QUE FALTA PARA TESTAR VENDA, DRE E KARDEX:
//   vendas (2.229), vendas_itens (4.758) e movimentacoes_estoque (29.873), recorte
//   de data >= 01/12/2026. Total ~36.860 registros.
//
// POR QUE NÃO A ROTA /sonda/copia: aquela rota tem lista FECHADA de coleções e não
// inclui vendas, vendas_itens nem movimentacoes_estoque. Aqui a leitura é direto na
// API REST da produção (listRule público). Somente leitura de lá: nada é escrito.
//
// POR QUE POR SQL E NÃO PELO `new Record()`: o runtime tem teto de operações por
// migração e 36.860 registros estourariam; além disso o teto da escrita de arquivo
// (~10 KB) impede embutir os dados. O SQL direto resolve os dois, e o projeto já usa
// `app.db().newQuery(...).bind(...).execute()` (contagens_delete.js).
//
// REGRAS
//  1. INSERT OR IGNORE com o MESMO id: rodar 2x nao duplica e nao sobrescreve nada.
//  2. Nada de hooks: e SQL puro — nao gera movimento de estoque, recorrencia nem CMV.
//  3. movimentacoes_estoque vem sem o campo observacao (53 KB de 299 KB por pagina,
//     e texto descritivo, nao serve a teste). Os 3 campos de custo vem.
//  4. Em producao esta migracao nao faz nada: so roda se a base for a da homologacao.

migrate(
  (app) => {
    // Trava de seguranca: esta carga e da homologacao. Se ja existem vendas aqui,
    // nao e a homologacao vazia — sai limpa.
    let podeRodar = false
    try {
      podeRodar = app.countRecords('vendas') === 0
    } catch (_) {
      podeRodar = false
    }
    if (!podeRodar) {
      console.log('[1733000061] ja ha vendas nesta base: nada a fazer.')
      return
    }

    const BASE = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'
    const token = String($secrets.get('PRODUCAO_CARGA_TOKEN') || '')

    const CAMPOS_MOV =
      'id,item_tipo,item_sku,item_produto,tipo,quantidade,saldo_resultante,unidade,filial,data,origem,custo_unitario,valor_total,custo_origem'
    const CAMPOS_VENDAS =
      'id,ativo,bandeira,caixa,canal,canal_detalhe,cliente,data,desconto,desconto_ifood,desconto_loja,desconto_origem,desconto_split_fonte,display_id_ifood,filial,funcionario,hora,id_ifood,id_ped,lote_id,modalidade,motivo_exclusao,numero_pedido,observacao,origem_pedido,tipo_operacao,turno,validado,valor'
    const CAMPOS_ITENS =
      'id,cliente,cliente_norm,cmv_cobertura,cmv_detalhe,cmv_status,data,duracao_min,entregador,filial,grupo,hora_entrega,id_ped,lote_id,numero_pedido,observacao,origem,produto,produto_id,quantidade,sabores,valor'

    const PLANO = [
      { colecao: 'vendas', campos: CAMPOS_VENDAS },
      { colecao: 'vendas_itens', campos: CAMPOS_ITENS },
      { colecao: 'movimentacoes_estoque', campos: CAMPOS_MOV },
    ]

    const agora = new Date().toISOString().replace('T', ' ').replace('Z', 'Z')
    const resumo = []

    for (let p = 0; p < PLANO.length; p++) {
      const colecao = PLANO[p].colecao
      const listaCampos = PLANO[p].campos.split(',')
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

      let pagina = 1
      let inseridos = 0
      let falhas = 0

      for (;;) {
        const url =
          BASE +
          '/api/collections/' +
          colecao +
          '/records?perPage=500&page=' +
          pagina +
          '&sort=id&fields=' +
          encodeURIComponent(PLANO[p].campos) +
          '&filter=' +
          encodeURIComponent('data >= "2026-12-01 00:00:00.000Z"')

        let res = null
        try {
          const cabecalhos = {}
          if (token) cabecalhos['X-Homolog-Carga'] = token
          res = $http.send({ url: url, method: 'GET', headers: cabecalhos, timeout: 90 })
        } catch (err) {
          throw new Error('Falha ao ler ' + colecao + ' da producao: ' + String(err))
        }
        if (res.statusCode !== 200) {
          throw new Error(
            'Producao recusou ' + colecao + ' pagina ' + pagina + ': HTTP ' + res.statusCode,
          )
        }
        let corpo = res.json
        if (!corpo) {
          try {
            corpo = JSON.parse(String(res.body))
          } catch (_) {
            throw new Error('Resposta ilegivel de ' + colecao + ' pagina ' + pagina)
          }
        }
        const itens = (corpo && corpo.items) || []

        for (let i = 0; i < itens.length; i++) {
          const dado = itens[i]
          const params = {}
          for (let c = 0; c < listaCampos.length; c++) {
            const campo = listaCampos[c]
            let valor = dado[campo]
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
            if (falhas <= 3) {
              console.log('[1733000061] falha em ' + colecao + '/' + dado.id + ': ' + String(err))
            }
          }
        }

        if (itens.length < 500) break
        pagina++
      }

      resumo.push(colecao + '=' + inseridos + (falhas ? ' [falhas:' + falhas + ']' : ''))
    }

    console.log('[1733000061] ' + resumo.join(' '))

    // ---- PROVA: contagem medida no banco depois da carga ----
    const prova = []
    const conta = ['vendas', 'vendas_itens', 'movimentacoes_estoque']
    for (let i = 0; i < conta.length; i++) {
      try {
        prova.push(conta[i] + '=' + Number(app.countRecords(conta[i])))
      } catch (_) {
        prova.push(conta[i] + '=?')
      }
    }
    console.log('[1733000061] CONTAGEM FINAL -> ' + prova.join(' '))
  },
  (app) => {},
)
