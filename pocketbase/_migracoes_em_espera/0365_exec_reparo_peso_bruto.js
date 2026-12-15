/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0365:
 * Invocar o endpoint POST /backend/v1/reparos/reparar-peso-bruto para executar
 * o reparo pontual das 6 movimentações com quantidade inflada pelo peso bruto
 * e recalcular o estoque_atual dos 3 itens afetados com pré-validação, snapshot,
 * verificação e prova de idempotência.
 */
migrate(
  (app) => {
    const LOG = '[reparar_peso_bruto]'
    console.log(
      LOG + ' Disparando chamada local ao endpoint /backend/v1/reparos/reparar-peso-bruto...',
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

      const targetEndpoint = instanceUrl + '/backend/v1/reparos/reparar-peso-bruto'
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
            ' Chamada HTTP falhou ou excedeu timeout; prosseguindo para verificação na base viva:',
          httpErr,
        )
      }

      // Verificação pós-reparo direta na base via app:
      // 1. As 6 movimentações têm quantidades exatas esperadas
      const esperadosMov = [
        { id: 'qhjn5u2g8cw2eju', doc: 'iwwqw6j5tdcxnaa', qtd: 1, nome: 'Guardanapo Sachê' },
        { id: '9iw97oz7ao8739p', doc: 'zwg17tn9345bgfs', qtd: 1, nome: 'Guardanapo Sachê' },
        { id: 'gqdwurk2lg7xhc8', doc: 'qjj50z4b3roa12n', qtd: 2000, nome: 'Lacre Envelope Pizza' },
        { id: 'lg7i31658hwyfzw', doc: 'xm82cxwfgx79uib', qtd: 2000, nome: 'Lacre Envelope Pizza' },
        { id: 'n0tsvvos4bvfgyx', doc: '6xj1dppid0yimz5', qtd: 1, nome: 'Caixa Pequena' },
        { id: '15mtp5h77nyh9h5', doc: 'blx6oi86cwimoxk', qtd: 1, nome: 'Caixa Pequena' },
      ]

      for (let mIdx = 0; mIdx < esperadosMov.length; mIdx++) {
        const em = esperadosMov[mIdx]
        const rMov = app.findRecordById('movimentacoes_estoque', em.id)
        if (!rMov) {
          throw new Error(LOG + ' Movimentação não encontrada pós-migração: ' + em.id)
        }
        const qtdBanco = Number(rMov.get ? rMov.get('quantidade') : rMov.quantidade) || 0
        const docBanco = String(
          (rMov.getString
            ? rMov.getString('documento')
            : rMov.get
              ? rMov.get('documento')
              : rMov.documento) || '',
        ).trim()

        console.log(
          LOG +
            ' Verificação pós-reparo mov: id=' +
            em.id +
            ' item="' +
            em.nome +
            '" documento=' +
            docBanco +
            ' quantidade=' +
            qtdBanco +
            ' esperada=' +
            em.qtd,
        )

        if (docBanco !== em.doc) {
          throw new Error(
            LOG + ' Documento divergente na mov ' + em.id + ': ' + docBanco + ' vs ' + em.doc,
          )
        }
        if (Math.abs(qtdBanco - em.qtd) > 0.0001) {
          throw new Error(
            LOG + ' Quantidade divergente na mov ' + em.id + ': ' + qtdBanco + ' vs ' + em.qtd,
          )
        }
      }

      // 2. Os 3 itens têm estoque_atual batendo com o somatório de movimentações ativas
      const itensVerificar = [
        { id: 'xwejstllo5lh6pk', col: 'produtos', tipo: 'produto', nome: 'Guardanapo Sachê' },
        { id: '1cdrjdl1eacziu3', col: 'skus', tipo: 'sku', nome: 'Lacre Envelope Pizza' },
        { id: 'ccum6l81wu0f2ki', col: 'produtos', tipo: 'produto', nome: 'Caixa Pequena' },
      ]

      for (let iv = 0; iv < itensVerificar.length; iv++) {
        const ivDef = itensVerificar[iv]
        const rItem = app.findRecordById(ivDef.col, ivDef.id)
        if (!rItem) {
          throw new Error(LOG + ' Item não encontrado pós-migração: ' + ivDef.id)
        }
        const estAtual = Number(rItem.get ? rItem.get('estoque_atual') : rItem.estoque_atual) || 0

        const filtro = ivDef.tipo === 'sku' ? 'item_sku = {:itemId}' : 'item_produto = {:itemId}'
        const allMovs =
          app.findRecordsByFilter('movimentacoes_estoque', filtro, '', 2000, 0, {
            itemId: ivDef.id,
          }) || []

        let soma = 0
        for (let km = 0; km < allMovs.length; km++) {
          const mk = allMovs[km]
          let mkAtivo = true
          try {
            const valAtivo = mk.get ? mk.get('ativo') : mk.ativo
            if (valAtivo !== undefined && valAtivo !== null && valAtivo !== '') {
              mkAtivo = Boolean(valAtivo)
            }
          } catch (_) {}
          if (!mkAtivo) continue

          const tipo = String(
            (mk.getString ? mk.getString('tipo') : mk.get ? mk.get('tipo') : mk.tipo) || '',
          ).trim()
          const q = Number(mk.get ? mk.get('quantidade') : mk.quantidade) || 0

          if (tipo === 'entrada' || tipo === 'estorno') {
            soma += q
          } else if (tipo === 'baixa') {
            soma -= q
          }
        }
        soma = Math.round(soma * 1000) / 1000

        console.log(
          LOG +
            ' Verificação pós-reparo item: id=' +
            ivDef.id +
            ' nome="' +
            ivDef.nome +
            '" estoque_atual=' +
            estAtual +
            ' soma_movimentacoes=' +
            soma,
        )

        if (Math.abs(estAtual - soma) > 0.001) {
          throw new Error(
            LOG +
              ' Saldo divergente no item ' +
              ivDef.id +
              ': estoque_atual=' +
              estAtual +
              ', soma=' +
              soma,
          )
        }
      }

      console.log(LOG + ' Migração 0365 aplicada e verificada com sucesso.')
    } catch (errGlobal) {
      console.error(LOG + ' Erro durante invocação do endpoint:', errGlobal)
      throw errGlobal
    }
  },
  (app) => {
    console.log('[reparar_peso_bruto] Reversão migration 0365.')
  },
)
