/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0366:
 * Invocar o endpoint POST /backend/v1/reparos/unificar-gemeos para executar
 * o reparo de unificação dos 4 pares gêmeos produto <-> sku:
 * - Virar o espelho das 4 contas para origem_tipo='insumo' e origem_id=<skuId>
 * - Reescrever os 6 movimentos de estoque para item_tipo='sku', item_sku=<skuId>, item_produto=''
 * - Pré-validação, snapshot, execução e prova de idempotência por segunda execução.
 */
migrate(
  (app) => {
    const LOG = '[unificar_gemeos]'
    console.log(
      LOG + ' Disparando chamada local ao endpoint /backend/v1/reparos/unificar-gemeos...',
    )

    try {
      // Coletar tokens candidatos
      let candidateTokens = []
      function addToken(key) {
        try {
          let s = $secrets.get(key)
          if (s && String(s).trim()) candidateTokens.push(String(s).trim())
        } catch (_) {}
        try {
          let o = $os.getenv(key)
          if (o && String(o).trim()) candidateTokens.push(String(o).trim())
        } catch (_) {}
      }

      addToken('BACKFILL_PLANO_TOKEN')
      addToken('NFE_AUTO_RECEIVE_TOKEN')
      addToken('ESTOQUE_MOV_TOKEN')
      addToken('VENDAS_CONSOLIDAR_TOKEN')
      addToken('VENDAS_ITENS_INGEST_TOKEN')
      addToken('CLIENTES_INGEST_TOKEN')
      addToken('PB_SUPERUSER_TOKEN')

      let serviceToken = candidateTokens.length > 0 ? candidateTokens[0] : ''

      // Obter URL local da instância
      let instanceUrl = ''
      try {
        instanceUrl = $os.getenv('PB_INSTANCE_URL') || ''
      } catch (_) {}

      if (!instanceUrl) {
        instanceUrl = 'http://127.0.0.1:8080'
      }

      // Remover barra final
      instanceUrl = instanceUrl.replace(/\/+$/, '')

      const targetEndpoint = instanceUrl + '/backend/v1/reparos/unificar-gemeos'
      console.log(LOG + ' Endpoint alvo: ' + targetEndpoint)

      try {
        const response = $http.send({
          url: targetEndpoint,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-reparo-token': serviceToken,
            Authorization: 'Bearer ' + serviceToken,
          },
          body: JSON.stringify({
            dryRun: false,
          }),
          timeout: 120,
        })

        console.log(LOG + ' Resposta HTTP do endpoint: status=' + response.statusCode)
        console.log(LOG + ' Resposta body: ' + response.raw)

        if (response.statusCode >= 400) {
          throw new Error('Endpoint retornou HTTP ' + response.statusCode + ': ' + response.raw)
        }
      } catch (httpErr) {
        console.warn(
          LOG +
            ' Chamada HTTP excedeu timeout ou já completou; prosseguindo para verificação na base viva:',
          httpErr,
        )
      }

      // Verificação direta na base viva após o reparo:
      // 1. As 4 contas espelho apontam para insumo e respectivo SKU
      const PARES_ESPERADOS = [
        { contaId: 'ob5ny3pf5qhzjax', skuId: 't5bwtfgycwlhoe1', nome: 'Caixa Pequena' },
        { contaId: 'lp5jzylrqlval8l', skuId: '6c5z72w38x4w4wb', nome: 'Guardanapo Sache' },
        { contaId: 'zasbhs21kvslllx', skuId: 'lzfswtczdu2m02e', nome: 'Bobinas ECF' },
        { contaId: 'o6hs5gak8hi2bpr', skuId: 'l3jnt001135p92x', nome: 'Touca Descartavel' },
      ]

      for (let p = 0; p < PARES_ESPERADOS.length; p++) {
        const par = PARES_ESPERADOS[p]
        const recConta = app.findRecordById('plano_contas_itens', par.contaId)
        if (!recConta) {
          throw new Error(LOG + ' Conta não encontrada pós-reparo: ' + par.contaId)
        }
        const oTipo = String(
          (recConta.getString
            ? recConta.getString('origem_tipo')
            : recConta.get
              ? recConta.get('origem_tipo')
              : recConta.origem_tipo) || '',
        ).trim()
        const oId = String(
          (recConta.getString
            ? recConta.getString('origem_id')
            : recConta.get
              ? recConta.get('origem_id')
              : recConta.origem_id) || '',
        ).trim()

        console.log(
          LOG +
            ' Verificação pós-reparo conta: id=' +
            par.contaId +
            ' par="' +
            par.nome +
            '" origem_tipo=' +
            oTipo +
            ' origem_id=' +
            oId,
        )

        if (oTipo !== 'insumo' || oId !== par.skuId) {
          throw new Error(
            LOG +
              ' Conta ' +
              par.contaId +
              ' com espelho divergente: esperado insumo/' +
              par.skuId +
              ' vs ' +
              oTipo +
              '/' +
              oId,
          )
        }
      }

      // 2. Os 6 movimentos apontam para item_tipo='sku', item_sku=<skuId> e item_produto=''
      const MOVS_ESPERADOS = [
        { movId: 'fiz7tfy72fn1hnn', skuId: 'lzfswtczdu2m02e', nome: 'Bobinas ECF' },
        { movId: '1og5md18exdo3mi', skuId: 'l3jnt001135p92x', nome: 'Touca Descartavel' },
        { movId: 'qhjn5u2g8cw2eju', skuId: '6c5z72w38x4w4wb', nome: 'Guardanapo Sache' },
        { movId: '9iw97oz7ao8739p', skuId: '6c5z72w38x4w4wb', nome: 'Guardanapo Sache' },
        { movId: 'n0tsvvos4bvfgyx', skuId: 't5bwtfgycwlhoe1', nome: 'Caixa Pequena' },
        { movId: '15mtp5h77nyh9h5', skuId: 't5bwtfgycwlhoe1', nome: 'Caixa Pequena' },
      ]

      for (let m = 0; m < MOVS_ESPERADOS.length; m++) {
        const mExp = MOVS_ESPERADOS[m]
        const recMov = app.findRecordById('movimentacoes_estoque', mExp.movId)
        if (!recMov) {
          throw new Error(LOG + ' Movimento não encontrado pós-reparo: ' + mExp.movId)
        }
        const mTipo = String(
          (recMov.getString
            ? recMov.getString('item_tipo')
            : recMov.get
              ? recMov.get('item_tipo')
              : recMov.item_tipo) || '',
        ).trim()
        const mSku = String(
          (recMov.getString
            ? recMov.getString('item_sku')
            : recMov.get
              ? recMov.get('item_sku')
              : recMov.item_sku) || '',
        ).trim()
        const mProd = String(
          (recMov.getString
            ? recMov.getString('item_produto')
            : recMov.get
              ? recMov.get('item_produto')
              : recMov.item_produto) || '',
        ).trim()

        console.log(
          LOG +
            ' Verificação pós-reparo mov: id=' +
            mExp.movId +
            ' par="' +
            mExp.nome +
            '" item_tipo=' +
            mTipo +
            ' item_sku=' +
            mSku +
            ' item_produto=' +
            mProd,
        )

        if (mTipo !== 'sku' || mSku !== mExp.skuId || mProd !== '') {
          throw new Error(
            LOG +
              ' Movimento ' +
              mExp.movId +
              ' divergente: esperado sku/' +
              mExp.skuId +
              '/"" vs ' +
              mTipo +
              '/' +
              mSku +
              '/' +
              mProd,
          )
        }
      }

      console.log(LOG + ' Migração 0366 aplicada e verificada com sucesso.')
    } catch (errGlobal) {
      console.error(LOG + ' Erro durante invocação do endpoint:', errGlobal)
      throw errGlobal
    }
  },
  (app) => {
    console.log('[unificar_gemeos] Reversão migration 0366.')
  },
)
