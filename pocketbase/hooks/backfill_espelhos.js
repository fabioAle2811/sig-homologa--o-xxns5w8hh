// Server-side route: POST /backend/v1/backfill-espelhos
// Endpoint idempotente para criar espelhos N4 analíticos faltantes em plano_contas_itens
// para todos os registros existentes nas coleções skus (origem_tipo='insumo') e produtos (origem_tipo='produto').
// Requer autenticação ($apis.requireAuth()).
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - try/catch defensivo por item
// - Retorna resumo sem dados sensíveis nem stack traces

// ============================================================================
// DESATIVADA EM 11/11/2026 — Regra do Tronco (E9, mig 0414).
//
// POR QUE ESTA ROTA MORREU: ela INVENTA CÓDIGO DE CONTA
// (`getNextCodigo(n3Parent)` = max(codigo)+1 sob o N3) e cria N4 sem espelho
// legítimo, violando R3 (o código do item é o código da conta) e R4.
// Idempotente por origem_id, mas o código que ela gera nunca é o código do item.
// Verificado em 11/11: o front NÃO chama esta rota em nenhum ponto.
//
// SOBRE o "relatório das contas com ordem != codigo" que o plano pedia antes de
// desligar: MEDIDO — são **179 contas** (não 35), e a distribuição mostra que
// não é espelho quebrado: N1 11 · N2 21 · N3 108 são contas MANUAIS com `ordem`
// de exibição (1, 2, 3...), e 39 são N4. O número do plano estava impreciso;
// o dado está em work/contas_ordem_divergente.json. Nada a corrigir aqui.
//
// SUBSTITUTO: POST /backend/v1/plano/garantir-itens (reconcilia por CÓDIGO).
// O arquivo NÃO é deletado (padrão da casa: desligar com trilha).
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/backfill-espelhos',
  (e) => {
    return e.json(410, {
      success: false,
      desativada: true,
      message:
        'Rota desativada pela Regra do Tronco: conta espelho nasce com o código do item ' +
        '(simetria estrita). Para religar vínculos por código use POST /backend/v1/plano/garantir-itens.',
    })

    /* eslint-disable no-unreachable */
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    try {
      var colPlano = $app.findCollectionByNameOrId('plano_contas_itens')

      // Cache em memória de itens N3 de plano_contas_itens
      // Mapeamento por id -> record, por codigo -> record
      var n3Itens = []
      try {
        n3Itens = $app.findRecordsByFilter('plano_contas_itens', 'nivel = 3', '', 0, 0)
      } catch (errN3) {
        console.error('[backfill-espelhos] Erro ao carregar plano_contas_itens N3:', errN3)
        return e.json(500, { success: false, message: 'Erro ao consultar Plano de Contas.' })
      }

      var n3ById = {}
      var n3ByCodigo = {}
      for (var nIdx = 0; nIdx < n3Itens.length; nIdx++) {
        var n3Rec = n3Itens[nIdx]
        n3ById[n3Rec.id] = n3Rec
        var c = n3Rec.get('codigo')
        if (c !== null && c !== undefined && c !== '') {
          n3ByCodigo[String(c)] = n3Rec
        }
      }

      // Função auxiliar para calcular o próximo código N4 para um N3 pai
      var getNextCodigo = function (n3Parent) {
        var defaultNext = Number(n3Parent.get('codigo')) + 1
        try {
          var children = $app.findRecordsByFilter(
            'plano_contas_itens',
            'conta_pai = {:paiId}',
            '-codigo',
            1,
            0,
            { paiId: n3Parent.id },
          )
          if (children && children.length > 0) {
            var maxChildCod = children[0].get('codigo')
            if (maxChildCod !== null && maxChildCod !== undefined && maxChildCod !== '') {
              return Number(maxChildCod) + 1
            }
          }
        } catch (_) {}
        return defaultNext
      }

      // -------------------------------------------------------------
      // 1. PROCESSAR SKUS (origem_tipo = 'insumo')
      // -------------------------------------------------------------
      var allSkus = []
      try {
        allSkus = $app.findRecordsByFilter('skus', '', 'codigo', 0, 0)
      } catch (errSkus) {
        console.error('[backfill-espelhos] Erro ao carregar skus:', errSkus)
        return e.json(500, { success: false, message: 'Erro ao consultar SKUs.' })
      }

      var skusProcessados = 0
      var skusEspelhosCriados = 0
      var skusPuladosJaExistentes = 0
      var skusPuladosSemPai = 0
      var skusErros = 0

      for (var sIdx = 0; sIdx < allSkus.length; sIdx++) {
        var sku = allSkus[sIdx]
        skusProcessados++

        try {
          // Guard 1: Se já existe espelho ATIVO com mesmo origem_tipo e origem_id em qualquer lugar, não criar
          var existingN4 = []
          try {
            existingN4 = $app.findRecordsByFilter(
              'plano_contas_itens',
              'origem_tipo = "insumo" && origem_id = {:skuId} && ativo = true',
              '',
              1,
              0,
              { skuId: sku.id },
            )
          } catch (_) {
            existingN4 = []
          }

          if (existingN4 && existingN4.length > 0) {
            skusPuladosJaExistentes++
            continue
          }

          // Guard adicional: se o SKU está ligado via produto_insumos a um produto que já possui espelho ATIVO, reutilizar aquela conta
          var existingTwinProdEspelho = []
          try {
            var piLinksSku = $app.findRecordsByFilter(
              'produto_insumos',
              'sku_id = {:sId}',
              '',
              0,
              0,
              { sId: sku.id },
            )
            for (var piIdxS = 0; piIdxS < piLinksSku.length; piIdxS++) {
              var linkedProdId = piLinksSku[piIdxS].getString('produto_id')
              if (linkedProdId) {
                var pEspelho = $app.findRecordsByFilter(
                  'plano_contas_itens',
                  'origem_tipo = "produto" && origem_id = {:pId} && ativo = true',
                  '',
                  1,
                  0,
                  { pId: linkedProdId },
                )
                if (pEspelho && pEspelho.length > 0) {
                  existingTwinProdEspelho = pEspelho
                  break
                }
              }
            }
          } catch (_) {}

          if (existingTwinProdEspelho && existingTwinProdEspelho.length > 0) {
            skusPuladosJaExistentes++
            continue
          }

          // Resolver N3 pai pelo cod_grupo do SKU (ou plano_conta_pai se já configurado)
          var codGrupo = sku.get('cod_grupo')
          var codGrupoStr = codGrupo !== null && codGrupo !== undefined ? String(codGrupo) : ''
          var n3Parent = null

          if (codGrupoStr && n3ByCodigo[codGrupoStr]) {
            n3Parent = n3ByCodigo[codGrupoStr]
          } else {
            var skuPlanoContaPai = sku.getString('plano_conta_pai')
            if (skuPlanoContaPai && n3ById[skuPlanoContaPai]) {
              n3Parent = n3ById[skuPlanoContaPai]
            }
          }

          if (!n3Parent) {
            skusPuladosSemPai++
            continue
          }

          // Replicar a lógica de espelhamento do createSKU (src/services/skus.ts)
          var nextCodigo = getNextCodigo(n3Parent)
          var skuItemNome = sku.getString('item') || ''
          var skuCodigoNum = sku.get('codigo')
          var skuAtivo = sku.getBool('ativo')

          // Unidade padrão herdada do N3 quando disponível
          var n3Unidade = n3Parent.getString('unidade_padrao')

          var recN4 = new Record(colPlano)
          recN4.set('nivel', 4)
          recN4.set('conta_pai', n3Parent.id)
          recN4.set('conta_pai_codigo', n3Parent.get('codigo'))
          recN4.set('conta_pai_nome', n3Parent.getString('nome'))
          recN4.set('nome', skuItemNome)
          recN4.set('codigo', nextCodigo)
          recN4.set('chave_contabil', n3Parent.get('chave_contabil'))
          recN4.set('chave_nome', n3Parent.getString('chave_nome'))
          recN4.set('natureza', n3Parent.getString('natureza'))
          recN4.set('grupo', n3Parent.getString('grupo'))
          recN4.set('tipo', 'Analitica')
          recN4.set('origem_tipo', 'insumo')
          recN4.set('origem_id', sku.id)
          recN4.set('ativo', skuAtivo)
          recN4.set('ordem', skuCodigoNum)
          if (n3Unidade) {
            recN4.set('unidade_padrao', n3Unidade)
          }

          $app.save(recN4)
          skusEspelhosCriados++
        } catch (itemErr) {
          console.error('[backfill-espelhos] Erro ao processar SKU ' + sku.id + ':', itemErr)
          skusErros++
        }
      }

      // -------------------------------------------------------------
      // 2. PROCESSAR PRODUTOS (origem_tipo = 'produto')
      // -------------------------------------------------------------
      var allProdutos = []
      try {
        allProdutos = $app.findRecordsByFilter('produtos', '', 'codigo', 0, 0)
      } catch (errProd) {
        console.error('[backfill-espelhos] Erro ao carregar produtos:', errProd)
        return e.json(500, { success: false, message: 'Erro ao consultar produtos.' })
      }

      var produtosProcessados = 0
      var produtosEspelhosCriados = 0
      var produtosPuladosJaExistentes = 0
      var produtosPuladosSemPai = 0
      var produtosErros = 0

      for (var pIdx = 0; pIdx < allProdutos.length; pIdx++) {
        var prod = allProdutos[pIdx]
        produtosProcessados++

        try {
          // Guard 1: Se já existe espelho ATIVO com mesmo origem_tipo e origem_id em qualquer lugar, não criar
          var existingProdN4 = []
          try {
            existingProdN4 = $app.findRecordsByFilter(
              'plano_contas_itens',
              'origem_tipo = "produto" && origem_id = {:prodId} && ativo = true',
              '',
              1,
              0,
              { prodId: prod.id },
            )
          } catch (_) {
            existingProdN4 = []
          }

          if (existingProdN4 && existingProdN4.length > 0) {
            produtosPuladosJaExistentes++
            continue
          }

          // Guard adicional: se o Produto está ligado via produto_insumos a um SKU que já possui espelho ATIVO, reutilizar aquela conta
          var existingTwinSkuEspelho = []
          try {
            var piLinksProd = $app.findRecordsByFilter(
              'produto_insumos',
              'produto_id = {:pId}',
              '',
              0,
              0,
              { pId: prod.id },
            )
            for (var piIdxP = 0; piIdxP < piLinksProd.length; piIdxP++) {
              var linkedSkuId = piLinksProd[piIdxP].getString('sku_id')
              if (linkedSkuId) {
                var sEspelho = $app.findRecordsByFilter(
                  'plano_contas_itens',
                  'origem_tipo = "insumo" && origem_id = {:sId} && ativo = true',
                  '',
                  1,
                  0,
                  { sId: linkedSkuId },
                )
                if (sEspelho && sEspelho.length > 0) {
                  existingTwinSkuEspelho = sEspelho
                  break
                }
              }
            }
          } catch (_) {}

          if (existingTwinSkuEspelho && existingTwinSkuEspelho.length > 0) {
            produtosPuladosJaExistentes++
            continue
          }

          // Resolver N3 pai pelo plano_conta_pai do Produto
          var prodPaiId = prod.getString('plano_conta_pai')
          var prodN3Parent = null
          if (prodPaiId && n3ById[prodPaiId]) {
            prodN3Parent = n3ById[prodPaiId]
          } else if (prodPaiId) {
            // Tenta buscar no banco caso não estivesse em cache
            try {
              var foundPai = $app.findRecordById('plano_contas_itens', prodPaiId)
              if (foundPai && Number(foundPai.get('nivel')) === 3) {
                prodN3Parent = foundPai
                n3ById[foundPai.id] = foundPai
              }
            } catch (_) {}
          }

          if (!prodN3Parent) {
            produtosPuladosSemPai++
            continue
          }

          // Replicar a lógica de espelhamento do createProduto (src/services/produtos.ts)
          var nextProdCodigo = getNextCodigo(prodN3Parent)
          var prodNome = prod.getString('nome') || ''
          var prodCodigoNum = prod.get('codigo')
          var prodAtivo = prod.getBool('ativo')

          var recProdN4 = new Record(colPlano)
          recProdN4.set('nivel', 4)
          recProdN4.set('conta_pai', prodN3Parent.id)
          recProdN4.set('conta_pai_codigo', prodN3Parent.get('codigo'))
          recProdN4.set('conta_pai_nome', prodN3Parent.getString('nome'))
          recProdN4.set('nome', prodNome)
          recProdN4.set('codigo', nextProdCodigo)
          recProdN4.set('chave_contabil', prodN3Parent.get('chave_contabil'))
          recProdN4.set('chave_nome', prodN3Parent.getString('chave_nome'))
          recProdN4.set('natureza', prodN3Parent.getString('natureza'))
          recProdN4.set('grupo', prodN3Parent.getString('grupo'))
          recProdN4.set('tipo', 'Analitica')
          recProdN4.set('origem_tipo', 'produto')
          recProdN4.set('origem_id', prod.id)
          recProdN4.set('ativo', prodAtivo)
          recProdN4.set('ordem', prodCodigoNum)

          $app.save(recProdN4)
          produtosEspelhosCriados++
        } catch (itemErrProd) {
          console.error(
            '[backfill-espelhos] Erro ao processar Produto ' + prod.id + ':',
            itemErrProd,
          )
          produtosErros++
        }
      }

      return e.json(200, {
        success: true,
        message: 'Backfill de espelhos N4 concluído com sucesso.',
        skus: {
          processados: skusProcessados,
          espelhos_criados: skusEspelhosCriados,
          pulados_ja_existentes: skusPuladosJaExistentes,
          pulados_sem_pai: skusPuladosSemPai,
          erros: skusErros,
        },
        produtos: {
          processados: produtosProcessados,
          espelhos_criados: produtosEspelhosCriados,
          pulados_ja_existentes: produtosPuladosJaExistentes,
          pulados_sem_pai: produtosPuladosSemPai,
          erros: produtosErros,
        },
      })
    } catch (fatalErr) {
      console.error('[backfill-espelhos fatal error]', fatalErr)
      return e.json(500, {
        success: false,
        message: 'Erro interno ao executar o backfill de espelhos N4.',
      })
    }
  },
  $apis.requireAuth(),
)
/* eslint-enable no-unreachable */
