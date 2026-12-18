/// <reference types="pocketbase" />
// 1733000072_homologacao_carga_conciliacao_base.js — SOMENTE HOMOLOGACAO
//
// CARGA DA BASE DA CONCILIACAO: `movimentos_extrato` (7.155) + `recebiveis` (5.415).
//
// POR QUE ESTAS DUAS E NAO settlements/settlement_itens:
//   `settlement_itens.lancamento` e OBRIGATORIO, e 800 dos 856 lancamentos que ela
//   referencia NAO existem na homologacao (a copia de lancamentos foi parcial:
//   2.034 de 12.395). Carregar settlement_itens exigiria carregar ~10 mil lancamentos
//   antes. Estas duas dependem so de `contas_pagamento` e `filiais`, que existem.
//
// INSERT PURO, NAO "OR IGNORE": o OR IGNORE pula a linha que viola constraint SEM
// levantar erro — foi assim que a carga da ficha tecnica "carregou 133" e nao gravou
// nenhuma. Aqui o erro aparece: UNIQUE = id ja existia (idempotencia); qualquer outra
// violacao PARA a migracao.
//
// TAMANHO: 400 por pagina, e uma colecao por vez, para caber no teto de operacoes.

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

    const REC_COLS = [
      'id',
      'parcela_id_f360',
      'registro',
      'tipo',
      'adquirente',
      'bandeira',
      'modalidade',
      'nsu',
      'cod_autorizacao',
      'numero_pedido_pdv',
      'total_parcelas',
      'numero_parcela',
      'data_venda',
      'data_apresentacao',
      'vencimento',
      'liquidacao',
      'valor_bruto',
      'valor_liquido',
      'taxa',
      'pct_taxa_acordo',
      'pct_taxa_realizado',
      'conta_f360',
      'empresa_cnpj',
      'status_f360',
      'conciliada_com_extrato',
      'conciliada_com_pdv',
      'match_venda_id',
      'match_metodo',
      'match_score',
      'lote_id',
      'filial',
    ]

    const MOV_COLS = [
      'id',
      'conta',
      'data',
      'valor',
      'tipo',
      'descricao',
      'num_documento',
      'origem',
      'hash',
      'conciliado_com',
      'import_batch_id',
      'conciliado_via',
      'conciliado_por',
      'f360_status',
      'conciliado_recebivel',
      'settlement_id',
    ]

    function montarInsert(colecao, colunas) {
      const marcas = []
      for (let i = 0; i < colunas.length; i++) marcas.push('{:v' + i + '}')
      return (
        'INSERT INTO ' +
        colecao +
        ' (' +
        colunas.join(', ') +
        ') VALUES (' +
        marcas.join(', ') +
        ')'
      )
    }

    function carregar(colecao, colunas, totalEsperado) {
      const sql = montarInsert(colecao, colunas)
      const antes = Number(app.countRecords(colecao))
      if (antes >= totalEsperado) {
        console.log('[1733000072] ' + colecao + ' ja tem ' + antes + ': nada a fazer.')
        return { antes: antes, depois: antes }
      }

      const urlBase =
        BASE +
        '/api/collections/' +
        colecao +
        '/records?perPage=400&fields=' +
        encodeURIComponent(colunas.join(','))
      let pagina = 1
      let lidos = 0
      let inseridos = 0
      let jaExistia = 0

      for (;;) {
        const res = $http.send({
          url: urlBase + '&page=' + pagina,
          method: 'GET',
          headers: cab,
          timeout: 120,
        })
        if (res.statusCode !== 200 || !res.json) {
          throw new Error(
            colecao + ': producao recusou pagina ' + pagina + ' HTTP ' + res.statusCode,
          )
        }
        const itens = res.json.items || []
        for (let i = 0; i < itens.length; i++) {
          const dado = itens[i]
          const params = {}
          for (let c = 0; c < colunas.length; c++) {
            let valor = dado[colunas[c]]
            if (valor === undefined) valor = null
            if (valor !== null && typeof valor === 'object') valor = JSON.stringify(valor)
            params['v' + c] = valor
          }
          try {
            app.db().newQuery(sql).bind(params).execute()
            inseridos++
          } catch (err) {
            const msg = String(err)
            if (msg.indexOf('UNIQUE constraint failed') !== -1) {
              jaExistia++
            } else {
              throw new Error('[1733000072] ' + colecao + ' falha em ' + dado.id + ': ' + msg)
            }
          }
        }
        lidos += itens.length
        if (itens.length < 400) break
        pagina++
      }

      const depois = Number(app.countRecords(colecao))
      console.log(
        '[1733000072] ' +
          colecao +
          ': lidos ' +
          lidos +
          ' | inseridos ' +
          inseridos +
          ' | ' +
          antes +
          ' -> ' +
          depois +
          (jaExistia ? ' | ja existiam ' + jaExistia : ''),
      )
      if (lidos === 0) {
        throw new Error(colecao + ': leitura veio vazia, abortar em vez de passar verde.')
      }
      return { antes: antes, depois: depois }
    }

    const receb = carregar('recebiveis', REC_COLS, 5000)
    const movs = carregar('movimentos_extrato', MOV_COLS, 7000)

    if (receb.depois <= receb.antes && movs.depois <= movs.antes) {
      throw new Error('Nenhuma das duas colecoes cresceu: nada foi carregado.')
    }
  },
  (app) => {},
)
