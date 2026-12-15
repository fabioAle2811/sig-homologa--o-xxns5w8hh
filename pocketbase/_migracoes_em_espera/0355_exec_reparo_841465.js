/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0355:
 * Invocar o endpoint POST /backend/v1/reparos/religar-frexco-841465 para executar
 * o reparo de religação da NF-e 841465 com todas as 8 etapas e verificações obrigatórias.
 */
migrate(
  (app) => {
    const LOG = '[religar_841465]'
    console.log(
      LOG + ' Disparando chamada local ao endpoint /backend/v1/reparos/religar-frexco-841465...',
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

      const targetEndpoint = instanceUrl + '/backend/v1/reparos/religar-frexco-841465'
      console.log(LOG + ' Endpoint alvo: ' + targetEndpoint)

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
        timeout: 60,
      })

      console.log(LOG + ' Resposta HTTP do endpoint: status=' + response.statusCode)
      console.log(LOG + ' Resposta body: ' + response.raw)

      if (response.statusCode >= 400) {
        throw new Error('Endpoint retornou HTTP ' + response.statusCode + ': ' + response.raw)
      }

      // Verificação do estado da base viva:
      // - 14 linhas elegíveis com sku preenchido
      // - 1 linha da Hortelã (zrvy7docl3y0fuv) sem sku
      // - Exatamente 2 movimentos de estoque (origem='nfe', documento para ug8xk2l3emw82pw e k527zcy6u6cac2y)
      const lancamentosNfe = app.findRecordsByFilter(
        'lancamentos',
        'documento = "841465"',
        'id',
        20,
        0,
      )

      console.log(LOG + ' Verificando lancamentos da NF 841465: total=' + lancamentosNfe.length)

      let comSku = 0
      let semSku = 0
      let hortelaSemSku = false

      for (let i = 0; i < lancamentosNfe.length; i++) {
        const l = lancamentosNfe[i]
        const skuVal = String(l.getString ? l.getString('sku') : l.sku || '').trim()
        if (skuVal !== '') {
          comSku++
        } else {
          semSku++
          if (l.id === 'zrvy7docl3y0fuv') {
            hortelaSemSku = true
          }
        }
      }

      const movsNfe = app.findRecordsByFilter(
        'movimentacoes_estoque',
        'origem = "nfe" && (documento = "ug8xk2l3emw82pw" || documento = "k527zcy6u6cac2y")',
        '',
        10,
        0,
      )

      console.log(
        LOG +
          ' Verificação final: linhas_com_sku=' +
          comSku +
          ' linhas_sem_sku=' +
          semSku +
          ' hortela_sem_sku=' +
          hortelaSemSku +
          ' movimentos_estoque=' +
          movsNfe.length,
      )

      if (comSku !== 14 || semSku !== 1 || !hortelaSemSku || movsNfe.length !== 2) {
        throw new Error(
          LOG +
            ' Estado divergente na verificação final: comSku=' +
            comSku +
            ' semSku=' +
            semSku +
            ' hortelaSemSku=' +
            hortelaSemSku +
            ' movs=' +
            movsNfe.length,
        )
      }

      console.log(LOG + ' Migração 0355 aplicada e verificada com sucesso.')
    } catch (errGlobal) {
      console.error(LOG + ' Erro durante invocação do endpoint:', errGlobal)
      throw errGlobal
    }
  },
  (app) => {
    console.log('[religar_841465] Reversão migration 0355.')
  },
)
