/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0340:
 * Religar componentes da ficha técnica da Alcachofra (f6lrn6y4ct31ihe):
 * - Ordem 1: SKU Base Pizza (b6ayfi3tmw5b1ht) -> Produto Base Pizza (prajap1dps0ki0e)
 * - Ordem 7: SKU Kit Pizza Grande (ah7kpeqoztfa4wx) -> Produto Kit Pizza Grande (wooiuwxl673s3q5)
 *
 * Desativar os dois SKUs (ativo=false) sem alterar estoque, movimentações ou vínculos.
 * Disparar recálculo canônico de custo_medio para os produtos afetados.
 * Idempotente com prefixo de log [fix_vinculo_base_kit].
 */
migrate(
  (app) => {
    const LOG = '[fix_vinculo_base_kit]'

    try {
      console.log(LOG + ' Iniciando verificação dos vínculos da ficha da Alcachofra...')

      const PROD_ALCACHOFRA_ID = 'f6lrn6y4ct31ihe'
      const PROD_BASE_ID = 'prajap1dps0ki0e'
      const SKU_BASE_ID = 'b6ayfi3tmw5b1ht'
      const PROD_KIT_ID = 'wooiuwxl673s3q5'
      const SKU_KIT_ID = 'ah7kpeqoztfa4wx'

      // STEP 1: Ordem 1 (Base Pizza)
      let alterouOrdem1 = false
      let recOrdem1Id = ''
      const insumosOrdem1 =
        app.findRecordsByFilter(
          'produto_insumos',
          "produto_id = '" + PROD_ALCACHOFRA_ID + "' && ordem = 1",
          '',
          1,
          0,
        ) || []

      if (!insumosOrdem1 || insumosOrdem1.length === 0) {
        console.log(
          LOG +
            ' Registro em produto_insumos com produto_id=' +
            PROD_ALCACHOFRA_ID +
            ' e ordem=1 não encontrado.',
        )
      } else {
        const rec1 = insumosOrdem1[0]
        recOrdem1Id = rec1.id
        const itemTipo1 = (rec1.getString('item_tipo') || '').trim()
        const prodComp1 = (rec1.getString('produto_componente_id') || '').trim()
        const skuId1 = (rec1.getString('sku_id') || '').trim()

        if (itemTipo1 === 'produto' && prodComp1 === PROD_BASE_ID && (!skuId1 || skuId1 === '')) {
          console.log(
            LOG +
              ' SKIP: registro ordem 1 (id=' +
              recOrdem1Id +
              ') já aponta para o produto ' +
              PROD_BASE_ID +
              ' com sku_id vazio.',
          )
        } else {
          rec1.set('item_tipo', 'produto')
          rec1.set('produto_componente_id', PROD_BASE_ID)
          rec1.set('sku_id', '')
          app.save(rec1)
          alterouOrdem1 = true
          console.log(
            LOG +
              ' Registro ordem 1 (id=' +
              recOrdem1Id +
              ') atualizado: item_tipo="produto", produto_componente_id="' +
              PROD_BASE_ID +
              '", sku_id="" (antigo sku_id="' +
              skuId1 +
              '").',
          )
        }
      }

      // STEP 2: Ordem 7 (Kit Pizza Grande)
      let alterouOrdem7 = false
      let recOrdem7Id = ''
      const insumosOrdem7 =
        app.findRecordsByFilter(
          'produto_insumos',
          "produto_id = '" + PROD_ALCACHOFRA_ID + "' && ordem = 7",
          '',
          1,
          0,
        ) || []

      if (!insumosOrdem7 || insumosOrdem7.length === 0) {
        console.log(
          LOG +
            ' Registro em produto_insumos com produto_id=' +
            PROD_ALCACHOFRA_ID +
            ' e ordem=7 não encontrado.',
        )
      } else {
        const rec7 = insumosOrdem7[0]
        recOrdem7Id = rec7.id
        const itemTipo7 = (rec7.getString('item_tipo') || '').trim()
        const prodComp7 = (rec7.getString('produto_componente_id') || '').trim()
        const skuId7 = (rec7.getString('sku_id') || '').trim()

        if (itemTipo7 === 'produto' && prodComp7 === PROD_KIT_ID && (!skuId7 || skuId7 === '')) {
          console.log(
            LOG +
              ' SKIP: registro ordem 7 (id=' +
              recOrdem7Id +
              ') já aponta para o produto ' +
              PROD_KIT_ID +
              ' com sku_id vazio.',
          )
        } else {
          rec7.set('item_tipo', 'produto')
          rec7.set('produto_componente_id', PROD_KIT_ID)
          rec7.set('sku_id', '')
          app.save(rec7)
          alterouOrdem7 = true
          console.log(
            LOG +
              ' Registro ordem 7 (id=' +
              recOrdem7Id +
              ') atualizado: item_tipo="produto", produto_componente_id="' +
              PROD_KIT_ID +
              '", sku_id="" (antigo sku_id="' +
              skuId7 +
              '").',
          )
        }
      }

      // STEP 3: Desativar SKUs (ativo=false)
      function desativarSku(skuId) {
        try {
          const rec = app.findRecordById('skus', skuId)
          if (rec) {
            if (rec.getBool('ativo')) {
              rec.set('ativo', false)
              app.save(rec)
              console.log(
                LOG +
                  ' SKU id=' +
                  skuId +
                  ' desativado com sucesso (ativo=false). Estoque e movimentações preservados.',
              )
              return true
            } else {
              console.log(LOG + ' SKIP: SKU id=' + skuId + ' já se encontra inativo (ativo=false).')
              return false
            }
          } else {
            console.log(LOG + ' SKU id=' + skuId + ' não encontrado.')
            return false
          }
        } catch (errSku) {
          console.log(LOG + ' Erro ao buscar/atualizar SKU id=' + skuId + ': ' + errSku)
          return false
        }
      }

      const desativouSkuBase = desativarSku(SKU_BASE_ID)
      const desativouSkuKit = desativarSku(SKU_KIT_ID)

      // STEP 4: Recálculo de custo_medio (canônico do projeto)
      const cacheSkus = new Map()
      const cacheProdutos = new Map()

      function getSku(sId) {
        if (!sId) return null
        if (cacheSkus.has(sId)) return cacheSkus.get(sId)
        try {
          const rec = app.findRecordById('skus', sId)
          cacheSkus.set(sId, rec)
          return rec
        } catch (_) {
          cacheSkus.set(sId, null)
          return null
        }
      }

      function getProd(pId) {
        if (!pId) return null
        if (cacheProdutos.has(pId)) return cacheProdutos.get(pId)
        try {
          const rec = app.findRecordById('produtos', pId)
          cacheProdutos.set(pId, rec)
          return rec
        } catch (_) {
          cacheProdutos.set(pId, null)
          return null
        }
      }

      function resolverCustoRecursivo(prodAlvoId, profundidade, visitados) {
        if (profundidade > 5) return 0
        if (!prodAlvoId || visitados.has(prodAlvoId)) return 0

        const novosVisitados = new Set(visitados)
        novosVisitados.add(prodAlvoId)

        let componentes = []
        try {
          componentes =
            app.findRecordsByFilter(
              'produto_insumos',
              "produto_id = '" + String(prodAlvoId).replace(/'/g, "\\'") + "'",
              'ordem',
              500,
              0,
            ) || []
        } catch (errInsumos) {
          console.log(
            LOG + ' Erro ao carregar componentes do produto ' + prodAlvoId + ': ' + errInsumos,
          )
          return 0
        }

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
            const skuId = (comp.getString('sku_id') || '').trim()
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
            const subProdId = (comp.getString('produto_componente_id') || '').trim()
            if (subProdId) {
              custoUnitario = resolverCustoRecursivo(subProdId, profundidade + 1, novosVisitados)
            }
          }

          somaCusto += quantidade * custoUnitario
        }

        return somaCusto
      }

      function recalcularProduto(prodId) {
        const prodRec = getProd(prodId)
        if (!prodRec) return 0
        const tipoProd = (prodRec.getString('tipo') || '').trim()
        if (tipoProd === 'Producao' || tipoProd === 'Composto') {
          const visitados = new Set()
          const custoTotal = resolverCustoRecursivo(prodId, 1, visitados)
          const custoArredondado = Math.round(custoTotal * 10000) / 10000
          prodRec.set('custo_medio', custoArredondado)
          app.save(prodRec)
          cacheProdutos.set(prodId, prodRec)
          return custoArredondado
        }
        return Number(prodRec.get('custo_medio')) || 0
      }

      // Recalcular produtos base e kit primeiro, e depois a Alcachofra
      const custoBase = recalcularProduto(PROD_BASE_ID)
      const custoKit = recalcularProduto(PROD_KIT_ID)
      const custoAlcachofra = recalcularProduto(PROD_ALCACHOFRA_ID)

      // STEP 5: Log com prefixo [fix_vinculo_base_kit] contendo:
      // os ids dos dois registros atualizados, os ids dos SKUs antigos, os ids dos novos produtos e o custo_medio recalculado da ficha f6lrn6y4ct31ihe.
      console.log(
        LOG +
          ' Concluído com sucesso: registros_atualizados=[' +
          recOrdem1Id +
          ', ' +
          recOrdem7Id +
          '], skus_antigos=[' +
          SKU_BASE_ID +
          ', ' +
          SKU_KIT_ID +
          '], novos_produtos=[' +
          PROD_BASE_ID +
          ', ' +
          PROD_KIT_ID +
          '], custo_medio_alcachofra=' +
          custoAlcachofra +
          ', custo_medio_base=' +
          custoBase +
          ', custo_medio_kit=' +
          custoKit +
          ', alterou_ordem1=' +
          alterouOrdem1 +
          ', alterou_ordem7=' +
          alterouOrdem7 +
          ', desativou_sku_base=' +
          desativouSkuBase +
          ', desativou_sku_kit=' +
          desativouSkuKit,
      )
    } catch (errGlobal) {
      console.log(LOG + ' Erro durante a execução da migration: ' + errGlobal)
      throw errGlobal
    }
  },
  (app) => {
    const LOG = '[fix_vinculo_base_kit]'
    console.log(
      LOG + ' Reversão: Para desfazer, religar os registros aos skus originais e reativar os skus.',
    )
  },
)
