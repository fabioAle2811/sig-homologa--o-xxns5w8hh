/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0338:
 * Religar o componente da ficha técnica da Alcachofra (f6lrn6y4ct31ihe) ao produto preparado (0y41x3mvbx8wrgz)
 * em vez do SKU vazio (jyqzbviaanowlv1).
 *
 * Passos:
 * 1) REPOINT: no registro de produto_insumos com produto_id='f6lrn6y4ct31ihe' e ordem=2:
 *    alterar SOMENTE:
 *    - item_tipo -> 'produto'
 *    - produto_componente_id -> '0y41x3mvbx8wrgz'
 *    - sku_id -> '' (null/vazio)
 *    Preservar: quantidade, unidade, ordem, produto_id e observacao.
 * 2) GUARD: desativar o SKU jyqzbviaanowlv1 (ativo=false) para não aparecer como componente selecionável em fichas.
 *    NÃO apagar, NÃO alterar estoque_atual, NÃO alterar movimentações nem vínculos de contagem/template.
 * 3) RECALCULO: invocar o recálculo recursivo de custo_medio conforme padrão canônico do sistema para os produtos:
 *    - '0y41x3mvbx8wrgz' (Molho para Pizza)
 *    - 'f6lrn6y4ct31ihe' (Alcachofra)
 * 4) IDEMPOTÊNCIA E LOG: seguro de rodar N vezes. Se já estiver religado e sku inativo, pular com log de skip.
 *    Prefixo obrigatório em cada linha: [fix_vinculo_molho].
 */
migrate(
  (app) => {
    const LOG = '[fix_vinculo_molho]'

    try {
      console.log(LOG + ' Iniciando verificação do vínculo da ficha da Alcachofra...')

      const PROD_ALCACHOFRA_ID = 'f6lrn6y4ct31ihe'
      const PROD_MOLHO_ID = '0y41x3mvbx8wrgz'
      const SKU_MOLHO_VAZIO_ID = 'jyqzbviaanowlv1'
      const ORDEM_LINHA = 2

      // Localizar o registro alvo em produto_insumos
      // Pode buscar por produto_id='f6lrn6y4ct31ihe' && ordem=2
      const insumosAlcachofra =
        app.findRecordsByFilter(
          'produto_insumos',
          "produto_id = '" + PROD_ALCACHOFRA_ID + "' && ordem = " + ORDEM_LINHA,
          '',
          1,
          0,
        ) || []

      if (!insumosAlcachofra || insumosAlcachofra.length === 0) {
        console.log(
          LOG +
            ' Registro em produto_insumos com produto_id=' +
            PROD_ALCACHOFRA_ID +
            ' e ordem=' +
            ORDEM_LINHA +
            ' não encontrado. Operação ignorada.',
        )
        return
      }

      const recInsumo = insumosAlcachofra[0]
      const recInsumoId = recInsumo.id
      const itemTipoAtual = (recInsumo.getString('item_tipo') || '').trim()
      const skuIdAtual = (recInsumo.getString('sku_id') || '').trim()
      const prodCompAtual = (recInsumo.getString('produto_componente_id') || '').trim()

      let alterouInsumo = false

      // 1) REPOINT ou SKIP se já correto
      if (
        itemTipoAtual === 'produto' &&
        prodCompAtual === PROD_MOLHO_ID &&
        (!skuIdAtual || skuIdAtual === '')
      ) {
        console.log(
          LOG +
            ' SKIP: registro de insumo id=' +
            recInsumoId +
            ' já aponta para o produto componente ' +
            PROD_MOLHO_ID +
            ' com sku_id vazio. Nenhuma alteração necessária na ficha.',
        )
      } else {
        // Alterar SOMENTE item_tipo, produto_componente_id e sku_id
        recInsumo.set('item_tipo', 'produto')
        recInsumo.set('produto_componente_id', PROD_MOLHO_ID)
        recInsumo.set('sku_id', '')

        app.save(recInsumo)
        alterouInsumo = true
        console.log(
          LOG +
            ' Registro produto_insumos id=' +
            recInsumoId +
            ' atualizado: item_tipo="produto", produto_componente_id="' +
            PROD_MOLHO_ID +
            '", sku_id="" (antigo sku_id="' +
            skuIdAtual +
            '").',
        )
      }

      // 2) GUARD: desativar o SKU vazio
      let alterouSku = false
      try {
        const skuRec = app.findRecordById('skus', SKU_MOLHO_VAZIO_ID)
        if (skuRec) {
          const ativoAtual = skuRec.getBool('ativo')
          if (ativoAtual) {
            skuRec.set('ativo', false)
            app.save(skuRec)
            alterouSku = true
            console.log(
              LOG +
                ' SKU id=' +
                SKU_MOLHO_VAZIO_ID +
                ' desativado com sucesso (ativo=false). Estoque e movimentações preservados.',
            )
          } else {
            console.log(
              LOG +
                ' SKIP: SKU id=' +
                SKU_MOLHO_VAZIO_ID +
                ' já se encontra inativo (ativo=false).',
            )
          }
        } else {
          console.log(LOG + ' SKU id=' + SKU_MOLHO_VAZIO_ID + ' não encontrado.')
        }
      } catch (errSku) {
        console.log(LOG + ' Erro ao buscar/atualizar SKU id=' + SKU_MOLHO_VAZIO_ID + ': ' + errSku)
      }

      // 3) RECALCULO DE CUSTO MÉDIO
      // Função padrão canônica do projeto para recálculo recursivo de custo_medio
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
          // Atualiza cache
          cacheProdutos.set(prodId, prodRec)
          return custoArredondado
        }
        return Number(prodRec.get('custo_medio')) || 0
      }

      // Recalcular produto Molho para Pizza primeiro (para garantir que seu custo_medio está atualizado)
      const custoMolho = recalcularProduto(PROD_MOLHO_ID)

      // Recalcular produto Alcachofra (que agora consome o Molho para Pizza)
      const custoAlcachofra = recalcularProduto(PROD_ALCACHOFRA_ID)

      // 4) LOG ÚNICO FORMATADO EXIGIDO PELO BRIEFING
      // "Logar uma linha única com o prefixo [fix_vinculo_molho] contendo o id do registro alterado, o id do sku antigo, o id do novo produto e os valores de custo recalculados das duas fichas afetadas."
      console.log(
        LOG +
          ' Concluído com sucesso: registro_insumo_id=' +
          recInsumoId +
          ', sku_antigo=' +
          SKU_MOLHO_VAZIO_ID +
          ', novo_produto=' +
          PROD_MOLHO_ID +
          ', custo_medio_molho=' +
          custoMolho +
          ', custo_medio_alcachofra=' +
          custoAlcachofra +
          ', alterou_insumo=' +
          alterouInsumo +
          ', alterou_sku=' +
          alterouSku,
      )
    } catch (errGlobal) {
      console.log(LOG + ' Erro durante a execução da migration: ' + errGlobal)
      throw errGlobal
    }
  },
  (app) => {
    const LOG = '[fix_vinculo_molho]'
    console.log(
      LOG + ' Reversão: Para desfazer, religar a linha para o sku_id original e reativar o SKU.',
    )
  },
)
