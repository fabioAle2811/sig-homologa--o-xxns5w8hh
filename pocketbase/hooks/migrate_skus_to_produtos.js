// Server-side route: POST /backend/v1/migrate-skus-to-produtos
// Migração one-time idempotente de SKUs para Produtos e alinhamento de Natureza em Insumos.
// Não requer autenticação.

// ============================================================================
// DESATIVADA EM 11/11/2026 — Regra do Tronco (E9, mig 0414).
//
// POR QUE ESTA ROTA MORREU: é one-time e RE-EXECUTÁVEL. Ela cria produto a
// partir do SKU e depois faz `sku.ativo = false` — o caminho inverso de R1.
// É a origem dos PRODUTOS FANTASMA: 156 produtos inativos com a impressão
// digital `preco_venda = 0.01`, valor que SÓ esta rota grava (literal no
// código). Se alguém a chamasse de novo, refazia o estrago.
// Verificado em 11/11: o front NÃO chama esta rota em nenhum ponto.
//
// SUBSTITUTO: nenhum — a função é de migração histórica e já cumpriu o papel.
// O arquivo NÃO é deletado (padrão da casa: desligar com trilha).
// ============================================================================
routerAdd('POST', '/backend/v1/migrate-skus-to-produtos', (e) => {
  return e.json(410, {
    desativada: true,
    message:
      'Rota desativada pela Regra do Tronco: transformar SKU em produto é o caminho inverso. ' +
      'Revenda é PRODUTO (não SKU) e o item nasce no Plano Gerencial de Contas, ' +
      'com o mesmo código da conta. Para reconciliar vínculos use POST /backend/v1/plano/garantir-itens.',
  })

  try {
    // 1. Consultar a coleção "naturezas" pelos registros "Insumo", "Producao" e "Venda"
    let insumoNaturezaId = null
    let producaoNaturezaId = null
    let vendaNaturezaId = null

    try {
      const allNaturezas = $app.findRecordsByFilter('naturezas', '', '', 0, 0)
      for (let i = 0; i < allNaturezas.length; i++) {
        const nat = allNaturezas[i]
        const natNome = (nat.getString('nome') || '').trim().toLowerCase()
        const natNomeNormalized = natNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

        if (natNomeNormalized === 'insumo') {
          insumoNaturezaId = nat.id
        } else if (natNomeNormalized === 'producao') {
          producaoNaturezaId = nat.id
        } else if (natNomeNormalized === 'venda') {
          vendaNaturezaId = nat.id
        }
      }
    } catch (errNaturezas) {
      console.error('[migrate-skus-to-produtos] Erro ao carregar naturezas:', errNaturezas)
    }

    // 2. Consultar a coleção "sub_naturezas" por todos os registros e guardar mapa { id: nome }
    const subNaturezasMap = {}
    try {
      const allSubNaturezas = $app.findRecordsByFilter('sub_naturezas', '', '', 0, 0)
      for (let i = 0; i < allSubNaturezas.length; i++) {
        const sub = allSubNaturezas[i]
        subNaturezasMap[sub.id] = (sub.getString('nome') || '').trim()
      }
    } catch (errSub) {
      console.error('[migrate-skus-to-produtos] Erro ao carregar sub_naturezas:', errSub)
    }

    // Helper inline de normalização de strings (case- e acento-insensitiva)
    const normalizeStr = (str) => {
      if (!str) return ''
      return String(str)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    }

    // 2b. Consultar registros ativos da coleção "unidades_medida" e montar lookup por sigla e nome
    const unidadesLookup = {}
    try {
      const allUnidades = $app.findRecordsByFilter('unidades_medida', 'ativo = true', '', 0, 0)
      for (let i = 0; i < allUnidades.length; i++) {
        const u = allUnidades[i]
        const uId = u.id
        const uSiglaNorm = normalizeStr(u.getString('sigla'))
        const uNomeNorm = normalizeStr(u.getString('nome'))

        if (uSiglaNorm && !unidadesLookup[uSiglaNorm]) {
          unidadesLookup[uSiglaNorm] = uId
        }
        if (uNomeNorm && !unidadesLookup[uNomeNorm]) {
          unidadesLookup[uNomeNorm] = uId
        }
      }
    } catch (errUnidades) {
      console.error(
        '[migrate-skus-to-produtos] Erro ao carregar unidades_medida ativas:',
        errUnidades,
      )
    }

    // 3. Consultar todos os registros de "skus" onde ativo é true
    let activeSkus = []
    try {
      activeSkus = $app.findRecordsByFilter('skus', 'ativo = true', 'codigo', 0, 0)
    } catch (errSkus) {
      console.error('[migrate-skus-to-produtos] Erro ao buscar skus ativos:', errSkus)
      return e.json(500, {
        error: 'Erro interno ao consultar SKUs ativos para migração.',
      })
    }

    const produtosCol = $app.findCollectionByNameOrId('produtos')

    let totalProcessed = 0
    let migratedToProdutos = 0
    let stayedInsumo = 0
    let correctedNatureza = 0
    let alreadyMigrated = 0
    let uncategorized = 0
    const errors = []

    for (let i = 0; i < activeSkus.length; i++) {
      const skuRecord = activeSkus[i]
      totalProcessed++

      const skuId = skuRecord.id
      const skuCodigo = skuRecord.get('codigo')
      const skuSubNaturezaId = skuRecord.getString('sub_natureza')

      try {
        // 4. Determinar o nome da sub_natureza
        const subNaturezaNome = skuSubNaturezaId ? subNaturezasMap[skuSubNaturezaId] : null
        const normalizedSub = normalizeStr(subNaturezaNome)

        // 5. Classificar o SKU com base no nome da sub_natureza
        let classification = 'UNCATEGORIZED'
        if (
          normalizedSub === 'materia-prima' ||
          normalizedSub === 'materiaprima' ||
          normalizedSub === 'consumo interno' ||
          normalizedSub === 'intermediario'
        ) {
          classification = 'INSUMO'
        } else if (normalizedSub === 'produzido' || normalizedSub === 'acabado') {
          classification = 'PRODUCAO'
        } else if (normalizedSub === 'revenda') {
          classification = 'REVENDA'
        }

        // 6. Se classificado como INSUMO:
        if (classification === 'INSUMO') {
          const currentNaturezaId = skuRecord.getString('natureza')

          if (insumoNaturezaId && currentNaturezaId !== insumoNaturezaId) {
            skuRecord.set('natureza', insumoNaturezaId)
            $app.save(skuRecord)
            correctedNatureza++
          }

          stayedInsumo++
          continue
        }

        // 7. Se classificado como PRODUCAO ou REVENDA:
        if (classification === 'PRODUCAO' || classification === 'REVENDA') {
          // a. Consultar produtos por um registro existente com codigo igual ao codigo do SKU
          let existingProduto = null
          try {
            existingProduto = $app.findFirstRecordByData('produtos', 'codigo', skuCodigo)
          } catch (_) {
            existingProduto = null
          }

          if (existingProduto) {
            alreadyMigrated++
            continue
          }

          // b. Criar novo registro em produtos
          const newProduto = new Record(produtosCol)
          newProduto.set('codigo', skuCodigo)
          newProduto.set('nome', skuRecord.getString('item') || '')

          const filialIdVal = skuRecord.getString('filial_id')
          if (filialIdVal && filialIdVal.trim() !== '') {
            newProduto.set('filial_id', filialIdVal.trim())
          }

          const planoContaPaiVal = skuRecord.getString('plano_conta_pai')
          if (planoContaPaiVal && planoContaPaiVal.trim() !== '') {
            newProduto.set('plano_conta_pai', planoContaPaiVal.trim())
          }

          const tipoProduto = classification === 'PRODUCAO' ? 'Producao' : 'Revenda'
          newProduto.set('tipo', tipoProduto)
          newProduto.set('preco_venda', 0.01)

          const grupoVal = skuRecord.getString('grupo')
          newProduto.set('categoria', grupoVal && grupoVal.trim() !== '' ? grupoVal.trim() : null)
          newProduto.set('ativo', true)
          newProduto.set('descricao', null)

          if (classification === 'REVENDA') {
            const fornecedorVal = skuRecord.getString('fornecedor')
            newProduto.set(
              'fornecedor',
              fornecedorVal && fornecedorVal.trim() !== '' ? fornecedorVal.trim() : null,
            )

            const custoVal = skuRecord.get('custo')
            newProduto.set(
              'custo_compra',
              custoVal !== null && custoVal !== undefined ? custoVal : null,
            )

            const rawUnidadeCompra = skuRecord.getString('unidade_compra') || ''
            const normUnidade = normalizeStr(rawUnidadeCompra)
            const resolvedUnidadeCompraId = normUnidade ? unidadesLookup[normUnidade] : null

            if (!resolvedUnidadeCompraId) {
              const motivoRejeicao =
                'Unidade ' + rawUnidadeCompra + ' não encontrada em Cadastros › Unidades'
              console.warn(
                '[migrate-skus-to-produtos] SKU codigo=' +
                  skuCodigo +
                  ' rejeitado: ' +
                  motivoRejeicao,
              )
              errors.push({
                codigo: skuCodigo,
                motivo: motivoRejeicao,
              })
              continue
            }

            newProduto.set('unidade_compra', resolvedUnidadeCompraId)

            newProduto.set('origem', 'Externo')
          } else {
            // PRODUCAO
            newProduto.set('fornecedor', null)
            newProduto.set('custo_compra', null)
            newProduto.set('unidade_compra', null)
            newProduto.set('origem', 'Interno')
          }

          newProduto.set('filial_origem_id', null)

          // c. Salvar o produto (dispara o hook BEFORE-CREATE de produtos)
          $app.save(newProduto)

          // e. Verificar se existem registros em produto_insumos onde sku_id == SKU
          try {
            const filterInsumos = "sku_id = '" + skuId.replace(/'/g, "\\'") + "'"
            const linkedInsumos = $app.findRecordsByFilter(
              'produto_insumos',
              filterInsumos,
              '',
              0,
              0,
            )
            if (linkedInsumos && linkedInsumos.length > 0) {
              console.warn(
                '[migrate-skus-to-produtos] AVISO: SKU codigo=' +
                  skuCodigo +
                  ' possui ' +
                  linkedInsumos.length +
                  ' referencia(s) em produto_insumos.',
              )
            }
          } catch (errInsumos) {
            console.warn(
              '[migrate-skus-to-produtos] Erro ao verificar produto_insumos para SKU codigo=' +
                skuCodigo,
              errInsumos,
            )
          }

          // d. Após criar o produto com sucesso, atualizar o SKU definindo ativo = false
          skuRecord.set('ativo', false)
          $app.save(skuRecord)
          migratedToProdutos++
          continue
        }

        // 8. Se classificado como UNCATEGORIZED
        uncategorized++
        console.warn(
          '[migrate-skus-to-produtos] SKU codigo=' +
            skuCodigo +
            ' nao categorizado. sub_natureza=' +
            (subNaturezaNome || 'null') +
            ' (id=' +
            (skuSubNaturezaId || 'vazio') +
            ')',
        )
      } catch (itemErr) {
        let motivo = 'Erro ao processar SKU.'
        if (itemErr && itemErr.message) {
          motivo = itemErr.message
        } else if (typeof itemErr === 'string') {
          motivo = itemErr
        }
        console.error('[migrate-skus-to-produtos] Falha no SKU codigo=' + skuCodigo + ':', itemErr)
        errors.push({
          codigo: skuCodigo,
          motivo: motivo,
        })
      }
    }

    const summary =
      'Migracao concluida: ' +
      migratedToProdutos +
      ' produtos migrados, ' +
      stayedInsumo +
      ' insumos mantidos, ' +
      correctedNatureza +
      ' naturezas corrigidas, ' +
      errors.length +
      ' erros.'

    return e.json(200, {
      totalProcessed: totalProcessed,
      migratedToProdutos: migratedToProdutos,
      stayedInsumo: stayedInsumo,
      correctedNatureza: correctedNatureza,
      alreadyMigrated: alreadyMigrated,
      uncategorized: uncategorized,
      errors: errors,
      summary: summary,
    })
  } catch (fatalErr) {
    console.error('[migrate-skus-to-produtos fatal error]', fatalErr)
    return e.json(500, {
      error: 'Erro interno ao executar o processo de migração de SKUs para produtos.',
    })
  }
})
