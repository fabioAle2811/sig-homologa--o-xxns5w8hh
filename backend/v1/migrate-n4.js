// Server-side route: GET /backend/v1/migrate-n4
// Migração retroativa one-time dos registros existentes de "produtos" e "skus"
// para registros espelho N4 na coleção "plano_contas_itens".
// Idempotente: acionado manualmente via HTTP GET.

routerAdd('GET', '/backend/v1/migrate-n4', (e) => {
  try {
    const planoCol = $app.findCollectionByNameOrId('plano_contas_itens')

    let totalProdutosProcessed = 0
    let totalProdutosMigrated = 0
    let totalProdutosSkipped = 0
    let totalProdutosFailed = 0

    let totalSkusProcessed = 0
    let totalSkusMigrated = 0
    let totalSkusSkipped = 0
    let totalSkusFailed = 0

    // STEP 1 — MIGRAR PRODUTOS:
    // Buscar todos os registros ativos de "produtos" (filter: ativo = true),
    // paginando: page 1, perPage 500, repetir até retornar menos que 500.
    let pageProdutos = 1
    const perPageProdutos = 500

    while (true) {
      let produtosBatch = []
      try {
        produtosBatch = $app.findRecordsByFilter(
          'produtos',
          'ativo = true',
          'codigo',
          perPageProdutos,
          (pageProdutos - 1) * perPageProdutos,
        )
      } catch (errBatchProd) {
        console.error(
          '[migrate-n4] Erro ao buscar lote de produtos ativos (pagina ' + pageProdutos + '):',
          errBatchProd,
        )
        break
      }

      if (!produtosBatch || produtosBatch.length === 0) {
        break
      }

      for (let i = 0; i < produtosBatch.length; i++) {
        const prod = produtosBatch[i]
        totalProdutosProcessed++

        const prodId = prod.id
        const prodNome = prod.getString('nome') || ''
        const prodCodigo = prod.get('codigo')

        try {
          // a) Ler plano_conta_pai do produto — é o ID do registro N3 pai.
          const planoContaPaiId = (prod.getString('plano_conta_pai') || '').trim()

          // b) Pular se plano_conta_pai vazio ou null.
          if (!planoContaPaiId) {
            totalProdutosSkipped++
            continue
          }

          // c) Guard 1: Checar se já existe espelho N4 ATIVO com mesmo origem_tipo e origem_id em qualquer lugar:
          // Se achou registro, pular (já existe espelho ativo).
          let existingN4 = null
          try {
            const filterCheck =
              "origem_tipo = 'produto' && origem_id = '" +
              prodId.replace(/'/g, "\\'") +
              "' && ativo = true"
            const existingList = $app.findRecordsByFilter(
              'plano_contas_itens',
              filterCheck,
              '',
              1,
              0,
            )
            if (existingList && existingList.length > 0) {
              existingN4 = existingList[0]
            }
          } catch (_) {
            existingN4 = null
          }

          if (existingN4) {
            totalProdutosSkipped++
            continue
          }

          // Guard adicional: se o Produto está ligado via produto_insumos a um SKU que já possui espelho ATIVO, reutilizar aquela conta
          let existingTwinSku = null
          try {
            const piList = $app.findRecordsByFilter(
              'produto_insumos',
              "produto_id = '" + prodId.replace(/'/g, "\\'") + "'",
              '',
              0,
              0,
            )
            for (let k = 0; k < piList.length; k++) {
              const sId = piList[k].getString('sku_id')
              if (sId) {
                const sEspelho = $app.findRecordsByFilter(
                  'plano_contas_itens',
                  "origem_tipo = 'insumo' && origem_id = '" +
                    sId.replace(/'/g, "\\'") +
                    "' && ativo = true",
                  '',
                  1,
                  0,
                )
                if (sEspelho && sEspelho.length > 0) {
                  existingTwinSku = sEspelho[0]
                  break
                }
              }
            }
          } catch (_) {}

          if (existingTwinSku) {
            totalProdutosSkipped++
            continue
          }

          // d) Buscar o registro N3 pai em plano_contas_itens pelo ID plano_conta_pai.
          // Ler id, chave_contabil, chave_nome, natureza, grupo, codigo, nome.
          let n3Parent = null
          try {
            n3Parent = $app.findRecordById('plano_contas_itens', planoContaPaiId)
          } catch (errFindParent) {
            console.error(
              '[migrate-n4] Conta pai N3 id=' +
                planoContaPaiId +
                ' nao encontrada para produto id=' +
                prodId +
                ':',
              errFindParent,
            )
            n3Parent = null
          }

          if (!n3Parent) {
            totalProdutosSkipped++
            continue
          }

          const n3Codigo = Number(n3Parent.get('codigo'))
          const n3Nome = n3Parent.getString('nome') || ''
          const n3ChaveContabil = n3Parent.get('chave_contabil')
          const n3ChaveNome = n3Parent.getString('chave_nome') || ''
          const n3Natureza = n3Parent.getString('natureza') || ''
          const n3Grupo = n3Parent.getString('grupo') || ''

          let finalProdNome = prodNome

          // e) Calcular o código N4:
          // consultar plano_contas_itens onde conta_pai = ID do N3 pai, ordenar por codigo decrescente,
          // pegar o primeiro, somar 1 ao codigo dele. Se não existir nenhum registro sob esse pai, usar codigo do N3 pai + 1.
          let nextCodigo = n3Codigo + 1
          try {
            const filterChildren = "conta_pai = '" + planoContaPaiId.replace(/'/g, "\\'") + "'"
            const existingChildren = $app.findRecordsByFilter(
              'plano_contas_itens',
              filterChildren,
              '-codigo',
              1,
              0,
            )
            if (existingChildren && existingChildren.length > 0) {
              const maxChildCodigo = Number(existingChildren[0].get('codigo'))
              if (!isNaN(maxChildCodigo) && maxChildCodigo > 0) {
                nextCodigo = maxChildCodigo + 1
              }
            }
          } catch (errCalcCode) {
            console.warn(
              '[migrate-n4] Erro ao calcular codigo N4 para produto id=' + prodId + ':',
              errCalcCode,
            )
          }

          // f) Criar o registro N4 em plano_contas_itens com:
          // nivel = 4, conta_pai = ID do N3 pai, conta_pai_codigo = codigo do N3, conta_pai_nome = nome do N3,
          // nome = nome do produto, codigo = código calculado, chave_contabil = do N3, chave_nome = do N3,
          // natureza = do N3, grupo = do N3, tipo = "Analitica", origem_tipo = "produto", origem_id = ID do produto,
          // ativo = true, ordem = codigo do produto.
          const newN4 = new Record(planoCol)
          newN4.set('nivel', 4)
          newN4.set('conta_pai', planoContaPaiId)
          newN4.set('conta_pai_codigo', n3Codigo)
          newN4.set('conta_pai_nome', n3Nome)
          newN4.set('nome', finalProdNome)
          newN4.set('codigo', nextCodigo)
          newN4.set('chave_contabil', n3ChaveContabil)
          newN4.set('chave_nome', n3ChaveNome)
          newN4.set('natureza', n3Natureza)
          newN4.set('grupo', n3Grupo)
          newN4.set('tipo', 'Analitica')
          newN4.set('origem_tipo', 'produto')
          newN4.set('origem_id', prodId)
          newN4.set('ativo', true)
          newN4.set('ordem', prodCodigo)

          $app.save(newN4)
          totalProdutosMigrated++
        } catch (prodErr) {
          totalProdutosFailed++
          console.error(
            '[migrate-n4] Falha ao criar espelho N4 para produto id=' + prodId + ':',
            prodErr,
          )
        }
      }

      if (produtosBatch.length < perPageProdutos) {
        break
      }
      pageProdutos++
    }

    // STEP 2 — MIGRAR SKUS:
    // Buscar todos os registros ativos de "skus" (filter: ativo = true),
    // mesma paginação (perPage 500 até retornar menos que 500).
    let pageSkus = 1
    const perPageSkus = 500

    while (true) {
      let skusBatch = []
      try {
        skusBatch = $app.findRecordsByFilter(
          'skus',
          'ativo = true',
          'codigo',
          perPageSkus,
          (pageSkus - 1) * perPageSkus,
        )
      } catch (errBatchSku) {
        console.error(
          '[migrate-n4] Erro ao buscar lote de SKUs ativos (pagina ' + pageSkus + '):',
          errBatchSku,
        )
        break
      }

      if (!skusBatch || skusBatch.length === 0) {
        break
      }

      for (let j = 0; j < skusBatch.length; j++) {
        const sku = skusBatch[j]
        totalSkusProcessed++

        const skuId = sku.id
        const skuItem = sku.getString('item') || ''
        const skuCodigo = sku.get('codigo')

        try {
          // a) Ler plano_conta_pai do SKU — se preenchido, usar diretamente como ID do N3 pai.
          // Se vazio/null, resolver a N3 consultando plano_contas_itens onde codigo = cod_grupo do SKU
          // (ligação por valor; cod_grupo guarda o código da conta N3).
          let n3ParentId = (sku.getString('plano_conta_pai') || '').trim()
          let n3Parent = null

          if (n3ParentId) {
            try {
              n3Parent = $app.findRecordById('plano_contas_itens', n3ParentId)
            } catch (_) {
              n3Parent = null
            }
          }

          if (!n3Parent) {
            const codGrupoNum = Number(sku.get('cod_grupo'))
            if (!isNaN(codGrupoNum) && codGrupoNum > 0) {
              try {
                n3Parent = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codGrupoNum)
                if (n3Parent) {
                  n3ParentId = n3Parent.id
                }
              } catch (_) {
                n3Parent = null
              }
            }
          }

          // b) Pular se nem plano_conta_pai nem cod_grupo estiverem disponíveis (ou se N3 não for encontrada).
          if (!n3ParentId || !n3Parent) {
            totalSkusSkipped++
            continue
          }

          // c) Guard 1: Checar se já existe espelho N4 ATIVO com mesmo origem_tipo e origem_id em qualquer lugar:
          // Se achou, pular (já existe espelho ativo).
          let existingN4 = null
          try {
            const filterCheck =
              "origem_tipo = 'insumo' && origem_id = '" +
              skuId.replace(/'/g, "\\'") +
              "' && ativo = true"
            const existingList = $app.findRecordsByFilter(
              'plano_contas_itens',
              filterCheck,
              '',
              1,
              0,
            )
            if (existingList && existingList.length > 0) {
              existingN4 = existingList[0]
            }
          } catch (_) {
            existingN4 = null
          }

          if (existingN4) {
            totalSkusSkipped++
            continue
          }

          // Guard adicional: se o SKU está ligado via produto_insumos a um Produto que já possui espelho ATIVO, reutilizar aquela conta
          let existingTwinProd = null
          try {
            const piList = $app.findRecordsByFilter(
              'produto_insumos',
              "sku_id = '" + skuId.replace(/'/g, "\\'") + "'",
              '',
              0,
              0,
            )
            for (let k = 0; k < piList.length; k++) {
              const pId = piList[k].getString('produto_id')
              if (pId) {
                const pEspelho = $app.findRecordsByFilter(
                  'plano_contas_itens',
                  "origem_tipo = 'produto' && origem_id = '" +
                    pId.replace(/'/g, "\\'") +
                    "' && ativo = true",
                  '',
                  1,
                  0,
                )
                if (pEspelho && pEspelho.length > 0) {
                  existingTwinProd = pEspelho[0]
                  break
                }
              }
            }
          } catch (_) {}

          if (existingTwinProd) {
            totalSkusSkipped++
            continue
          }

          // d) Buscar o registro N3 pai pelo ID resolvido;
          // ler id, chave_contabil, chave_nome, natureza, grupo, codigo, nome.
          const n3Codigo = Number(n3Parent.get('codigo'))
          const n3Nome = n3Parent.getString('nome') || ''
          const n3ChaveContabil = n3Parent.get('chave_contabil')
          const n3ChaveNome = n3Parent.getString('chave_nome') || ''
          const n3Natureza = n3Parent.getString('natureza') || ''
          const n3Grupo = n3Parent.getString('grupo') || ''

          let finalSkuNome = skuItem

          // e) Calcular o código N4 com a MESMA lógica do Step 1e.
          let nextCodigo = n3Codigo + 1
          try {
            const filterChildren = "conta_pai = '" + n3ParentId.replace(/'/g, "\\'") + "'"
            const existingChildren = $app.findRecordsByFilter(
              'plano_contas_itens',
              filterChildren,
              '-codigo',
              1,
              0,
            )
            if (existingChildren && existingChildren.length > 0) {
              const maxChildCodigo = Number(existingChildren[0].get('codigo'))
              if (!isNaN(maxChildCodigo) && maxChildCodigo > 0) {
                nextCodigo = maxChildCodigo + 1
              }
            }
          } catch (errCalcCode) {
            console.warn(
              '[migrate-n4] Erro ao calcular codigo N4 para SKU id=' + skuId + ':',
              errCalcCode,
            )
          }

          // f) Criar o N4 em plano_contas_itens com os mesmos campos do Step 1f, mudando:
          // nome = item do SKU, origem_tipo = "insumo", origem_id = ID do SKU, ordem = codigo do SKU.
          const newN4 = new Record(planoCol)
          newN4.set('nivel', 4)
          newN4.set('conta_pai', n3ParentId)
          newN4.set('conta_pai_codigo', n3Codigo)
          newN4.set('conta_pai_nome', n3Nome)
          newN4.set('nome', finalSkuNome)
          newN4.set('codigo', nextCodigo)
          newN4.set('chave_contabil', n3ChaveContabil)
          newN4.set('chave_nome', n3ChaveNome)
          newN4.set('natureza', n3Natureza)
          newN4.set('grupo', n3Grupo)
          newN4.set('tipo', 'Analitica')
          newN4.set('origem_tipo', 'insumo')
          newN4.set('origem_id', skuId)
          newN4.set('ativo', true)
          newN4.set('ordem', skuCodigo)

          $app.save(newN4)
          totalSkusMigrated++
        } catch (skuErr) {
          totalSkusFailed++
          console.error('[migrate-n4] Falha ao criar espelho N4 para SKU id=' + skuId + ':', skuErr)
        }
      }

      if (skusBatch.length < perPageSkus) {
        break
      }
      pageSkus++
    }

    // STEP 3 — RESPOSTA:
    // Ao final dos dois lotes, responder JSON (HTTP 200) com exatamente estes contadores:
    // totalProdutosProcessed, totalProdutosMigrated, totalProdutosSkipped, totalProdutosFailed,
    // totalSkusProcessed, totalSkusMigrated, totalSkusSkipped, totalSkusFailed.
    return e.json(200, {
      totalProdutosProcessed: totalProdutosProcessed,
      totalProdutosMigrated: totalProdutosMigrated,
      totalProdutosSkipped: totalProdutosSkipped,
      totalProdutosFailed: totalProdutosFailed,
      totalSkusProcessed: totalSkusProcessed,
      totalSkusMigrated: totalSkusMigrated,
      totalSkusSkipped: totalSkusSkipped,
      totalSkusFailed: totalSkusFailed,
    })
  } catch (fatalErr) {
    console.error('[migrate-n4 fatal error]', fatalErr)
    return e.json(500, {
      error: 'Erro interno inesperado ao executar a migração retroativa de N4.',
    })
  }
})
