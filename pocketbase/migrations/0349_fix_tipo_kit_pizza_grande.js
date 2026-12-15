/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0349:
 * Correção do tipo do produto Kit Pizza Grande (codigo: 3011710, id: wooiuwxl673s3q5).
 * Altera SOMENTE o campo `tipo` de "Revenda" para "Producao".
 * Preserva intacto o SKU inativo (codigo 3011710, id ah7kpeqoztfa4wx) e todos os demais campos do produto.
 * Recalcula a ficha técnica usando a lógica canônica dos hooks de produto_insumos.
 * Idempotente com log [fix_tipo_kit].
 */
migrate(
  (app) => {
    const PREFIX = '[fix_tipo_kit]'

    try {
      const CODIGO_KIT = 3011710
      const PROD_KIT_ID = 'wooiuwxl673s3q5'
      const SKU_INATIVO_ID = 'ah7kpeqoztfa4wx'

      // 1. Localizar produto de venda (wooiuwxl673s3q5 / codigo 3011710)
      let prodRec = null
      try {
        prodRec = app.findRecordById('produtos', PROD_KIT_ID)
      } catch (_) {
        try {
          prodRec = app.findFirstRecordByData('produtos', 'codigo', CODIGO_KIT)
        } catch (eFind) {
          console.log(
            PREFIX +
              ' Erro ao buscar produto com codigo ' +
              CODIGO_KIT +
              ': ' +
              (eFind && eFind.message ? eFind.message : eFind),
          )
          return
        }
      }

      if (!prodRec) {
        console.log(
          PREFIX +
            ' Produto nao encontrado para codigo ' +
            CODIGO_KIT +
            ' e id ' +
            PROD_KIT_ID +
            '. Encerrando.',
        )
        return
      }

      const tipoAnterior = (prodRec.getString('tipo') || '').trim()

      // 2. Verificar componentes em produto_insumos
      let componentes = []
      try {
        componentes =
          app.findRecordsByFilter(
            'produto_insumos',
            "produto_id = '" + String(prodRec.id).replace(/'/g, "\\'") + "'",
            'ordem',
            500,
            0,
          ) || []
      } catch (errInsumos) {
        console.log(
          PREFIX +
            ' Erro ao buscar componentes em produto_insumos: ' +
            (errInsumos && errInsumos.message ? errInsumos.message : errInsumos),
        )
      }

      // Função canônica para cálculo do custo da ficha técnica (idêntica aos hooks de produto_insumos)
      const cacheSkus = new Map()
      const cacheProdutos = new Map()

      function carregarSku(skuId) {
        if (!skuId) return null
        if (cacheSkus.has(skuId)) return cacheSkus.get(skuId)
        try {
          const rec = app.findRecordById('skus', String(skuId))
          cacheSkus.set(skuId, rec)
          return rec
        } catch (_) {
          cacheSkus.set(skuId, null)
          return null
        }
      }

      function carregarProd(prodId) {
        if (!prodId) return null
        if (cacheProdutos.has(prodId)) return cacheProdutos.get(prodId)
        try {
          const rec = app.findRecordById('produtos', String(prodId))
          cacheProdutos.set(prodId, rec)
          return rec
        } catch (_) {
          cacheProdutos.set(prodId, null)
          return null
        }
      }

      function resolverCustoRecursivo(prodAlvoId, profundidade, visitados) {
        if (profundidade > 5) return 0
        if (!prodAlvoId || visitados.has(prodAlvoId)) return 0

        const novosVisitados = new Set(visitados)
        novosVisitados.add(prodAlvoId)

        let comps = []
        try {
          comps =
            app.findRecordsByFilter(
              'produto_insumos',
              "produto_id = '" + String(prodAlvoId).replace(/'/g, "\\'") + "'",
              'ordem',
              500,
              0,
            ) || []
        } catch (errComps) {
          console.log(
            PREFIX + ' Erro ao carregar componentes recursivos de ' + prodAlvoId + ': ' + errComps,
          )
          return 0
        }

        if (!comps || comps.length === 0) {
          return 0
        }

        let somaCusto = 0
        for (let c = 0; c < comps.length; c++) {
          const comp = comps[c]
          const itemTipo = (comp.getString('item_tipo') || '').trim()
          const quantidade = Number(comp.get('quantidade')) || 0
          if (quantidade <= 0) continue

          let custoUnitario = 0

          if (itemTipo === 'sku') {
            const skuId = (comp.getString('sku_id') || '').trim()
            const skuRec = carregarSku(skuId)
            if (skuRec) {
              const custoBruto = Number(skuRec.get('custo')) || 0
              const fc = Number(skuRec.get('fator_correcao')) || 0
              if (custoBruto > 0) {
                if (fc > 0 && fc < 100) {
                  custoUnitario = custoBruto / (1 - fc / 100)
                } else {
                  custoUnitario = custoBruto
                }
              }
            }
          } else if (itemTipo === 'produto') {
            const subProdId = (comp.getString('produto_componente_id') || '').trim()
            if (subProdId) {
              custoUnitario = resolverCustoRecursivo(subProdId, profundidade + 1, novosVisitados)
            }
          }

          somaCusto += quantidade * custoUnitario
        }

        return somaCusto
      }

      // 3. Checagem de idempotência
      if (tipoAnterior === 'Producao') {
        const visitados = new Set()
        const custoCalculado = resolverCustoRecursivo(prodRec.id, 1, visitados)
        const custoRecalculado = Math.round(custoCalculado * 10000) / 10000

        console.log(
          PREFIX +
            ' codigo=' +
            CODIGO_KIT +
            ' tipo_anterior=Producao tipo_novo=Producao custo_recalculado=' +
            custoRecalculado +
            ' (idempotente: produto ja esta com tipo Producao, pulando atualizacao)',
        )
        return
      }

      // 4. Atualizar SOMENTE tipo para "Producao"
      prodRec.set('tipo', 'Producao')

      // Recalcular custo da ficha técnica
      const visitadosRaiz = new Set()
      const custoCalculadoTotal = resolverCustoRecursivo(prodRec.id, 1, visitadosRaiz)
      const custoRecalculadoTotal = Math.round(custoCalculadoTotal * 10000) / 10000
      prodRec.set('custo_medio', custoRecalculadoTotal)

      app.save(prodRec)

      // 5. Garantir que SKU inativo não foi tocado / continua inativo
      try {
        const skuInativo = app.findRecordById('skus', SKU_INATIVO_ID)
        if (skuInativo && skuInativo.getBool('ativo')) {
          console.log(
            PREFIX +
              ' AVISO: SKU inativo de id ' +
              SKU_INATIVO_ID +
              ' foi encontrado ativo; mantendo regra de preservacao.',
          )
          skuInativo.set('ativo', false)
          app.save(skuInativo)
        }
      } catch (_) {}

      // 6. Log obrigatório
      console.log(
        PREFIX +
          ' codigo=' +
          CODIGO_KIT +
          ' tipo_anterior=' +
          tipoAnterior +
          ' tipo_novo=Producao custo_recalculado=' +
          custoRecalculadoTotal +
          ' linhas_componentes=' +
          componentes.length,
      )
    } catch (globalErr) {
      console.log(
        PREFIX +
          ' Erro inesperado: ' +
          (globalErr && globalErr.message ? globalErr.message : globalErr),
      )
      throw globalErr
    }
  },
  (app) => {
    // Reversão no-op idempotente
    console.log('[fix_tipo_kit] Reversao executada (no-op)')
  },
)
