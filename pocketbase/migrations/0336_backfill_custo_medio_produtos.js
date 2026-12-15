/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0336:
 * STEP 1: Adiciona o campo custo_medio (NumberField, opcional, default 0) na coleção produtos.
 * STEP 3: Backfill idempotente recursivo do custo_medio de produtos com tipo Producao ou Composto
 *         que possuem pelo menos um componente em produto_insumos.
 */
migrate(
  (app) => {
    const MIG = '[0336_backfill_custo_medio_produtos]'

    try {
      // -----------------------------------------------------------------------
      // 1. SCHEMA: Adicionar campo custo_medio na coleção produtos
      // -----------------------------------------------------------------------
      const produtosCol = app.findCollectionByNameOrId('produtos')
      const existingField = produtosCol.fields.getByName('custo_medio')

      if (!existingField) {
        produtosCol.fields.add(
          new NumberField({
            name: 'custo_medio',
            required: false,
          }),
        )
        app.save(produtosCol)
        console.log(MIG + ' Campo custo_medio adicionado com sucesso na coleção produtos.')
      } else {
        console.log(MIG + ' Campo custo_medio já existia na coleção produtos.')
      }

      // -----------------------------------------------------------------------
      // 2. BACKFILL: Cálculo recursivo de custo_medio
      // -----------------------------------------------------------------------
      const produtos =
        app.findRecordsByFilter('produtos', "tipo = 'Producao' || tipo = 'Composto'", '', 0, 0) ||
        []

      let atualizados = 0
      let semFicha = 0
      let comErro = 0

      // Cache para skus e produtos consultados recursivamente
      const cacheSkus = new Map()
      const cacheProdutos = new Map()

      function getSku(skuId) {
        if (!skuId) return null
        if (cacheSkus.has(skuId)) return cacheSkus.get(skuId)
        try {
          const rec = app.findRecordById('skus', skuId)
          cacheSkus.set(skuId, rec)
          return rec
        } catch (_) {
          cacheSkus.set(skuId, null)
          return null
        }
      }

      function getProduto(prodId) {
        if (!prodId) return null
        if (cacheProdutos.has(prodId)) return cacheProdutos.get(prodId)
        try {
          const rec = app.findRecordById('produtos', prodId)
          cacheProdutos.set(prodId, rec)
          return rec
        } catch (_) {
          cacheProdutos.set(prodId, null)
          return null
        }
      }

      // Função recursiva para calcular custo de um produto (profundidade máxima 5)
      function calcularCustoProdutoRecursivo(prodId, profundidade, visitados) {
        if (profundidade > 5) return 0
        if (!prodId || visitados.has(prodId)) return 0

        const novosVisitados = new Set(visitados)
        novosVisitados.add(prodId)

        let componentes = []
        try {
          componentes =
            app.findRecordsByFilter(
              'produto_insumos',
              "produto_id = '" + String(prodId).replace(/'/g, "\\'") + "'",
              'ordem',
              500,
              0,
            ) || []
        } catch (errInsumos) {
          console.log(MIG + ' Erro ao buscar componentes do produto ' + prodId + ': ' + errInsumos)
          return 0
        }

        // Se o produto não possui receita (ficha técnica), seu custo é 0
        if (!componentes || componentes.length === 0) {
          return 0
        }

        let somaCusto = 0

        for (let c = 0; c < componentes.length; c++) {
          const comp = componentes[c]
          const itemTipo = (comp.getString('item_tipo') || '').trim()
          const quantidade = Number(comp.get('quantidade')) || 0
          if (quantidade <= 0) continue

          let custoUnitario = 0

          if (itemTipo === 'sku') {
            const skuId = comp.getString('sku_id')
            const skuRec = getSku(skuId)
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
            const subProdId = comp.getString('produto_componente_id')
            if (subProdId) {
              custoUnitario = calcularCustoProdutoRecursivo(
                subProdId,
                profundidade + 1,
                novosVisitados,
              )
            }
          }

          somaCusto += quantidade * custoUnitario
        }

        return somaCusto
      }

      for (let i = 0; i < produtos.length; i++) {
        const prod = produtos[i]
        const prodId = prod.id

        try {
          // Verificar se possui componentes
          const componentes =
            app.findRecordsByFilter(
              'produto_insumos',
              "produto_id = '" + String(prodId).replace(/'/g, "\\'") + "'",
              '',
              1,
              0,
            ) || []

          if (!componentes || componentes.length === 0) {
            semFicha++
            continue
          }

          const visitados = new Set()
          const custoCalculado = calcularCustoProdutoRecursivo(prodId, 1, visitados)
          const custoArredondado = Math.round(custoCalculado * 10000) / 10000

          prod.set('custo_medio', custoArredondado)
          app.save(prod)
          atualizados++
        } catch (errProd) {
          comErro++
          console.log(
            MIG +
              ' Erro ao processar produto ' +
              prodId +
              ' (' +
              prod.getString('nome') +
              '): ' +
              errProd,
          )
        }
      }

      console.log(
        MIG +
          ' Concluído: atualizados=' +
          atualizados +
          ', semFicha=' +
          semFicha +
          ', comErro=' +
          comErro,
      )
    } catch (errGlobal) {
      console.log(MIG + ' Erro global na migration: ' + errGlobal)
    }
  },
  (app) => {
    const MIG = '[0336_backfill_custo_medio_produtos]'
    try {
      const produtosCol = app.findCollectionByNameOrId('produtos')
      produtosCol.fields.removeByName('custo_medio')
      app.save(produtosCol)
      console.log(MIG + ' Reversão executada com sucesso: campo custo_medio removido.')
    } catch (e) {
      console.log(MIG + ' Erro na reversão: ' + e)
    }
  },
)
