// Server-side route: POST /backend/v1/depara/resolve
// Resolve sugestoes de mapeamento de-para para itens de NF-e com logica inline (sem require externo)
// Todo o escopo e funcoes auxiliares vivem DENTRO do callback do routerAdd para compatibilidade com o pool JSVM do PocketBase.

routerAdd(
  'POST',
  '/backend/v1/depara/resolve',
  (e) => {
    try {
      const info = e.requestInfo()
      const body = info ? info.body || {} : {}

      const fornecedorId = String(body.fornecedorId || '').trim()
      const itens = Array.isArray(body.itens) ? body.itens : []

      if (!fornecedorId) {
        return e.json(400, { message: 'fornecedorId é obrigatório' })
      }

      function resolveDeparaForItens(fornId, itensList) {
        var cleanFornecedorId = String(fornId || '').trim()
        var itemsArray = Array.isArray(itensList) ? itensList : []

        if (!cleanFornecedorId) {
          return []
        }

        // 1. Carrega todos os registros de depara_itens ativos para este fornecedor
        var deparaRecords = []
        try {
          var filterDepara = 'fornecedor = {:fornecedorId} && ativo = true'
          deparaRecords = $app.findRecordsByFilter('depara_itens', filterDepara, '-created', 0, 0, {
            fornecedorId: cleanFornecedorId,
          })
        } catch (errDepara) {
          console.error('[depara_resolve] Falha ao consultar depara_itens:', errDepara)
          deparaRecords = []
        }

        // 2. Carrega todos os SKUs associados a este fornecedor (fornecedor é multi-relation)
        var skuRecords = []
        try {
          var filterSkus = 'fornecedor ~ {:fornecedorId}'
          skuRecords = $app.findRecordsByFilter('skus', filterSkus, 'item', 0, 0, {
            fornecedorId: cleanFornecedorId,
          })
        } catch (errSkus) {
          console.error('[depara_resolve] Falha ao consultar skus do fornecedor:', errSkus)
          skuRecords = []
        }

        // Cache de labels de SKUs para deparaRecords se precisarem de lookup
        var skuLabelCache = {}
        for (var s = 0; s < skuRecords.length; s++) {
          skuLabelCache[skuRecords[s].id] = skuRecords[s].getString('item') || ''
        }

        function getSkuLabel(skuId) {
          if (!skuId) return null
          if (skuLabelCache[skuId] !== undefined) {
            return skuLabelCache[skuId]
          }
          try {
            var skuRec = $app.findRecordById('skus', skuId)
            var label = skuRec ? skuRec.getString('item') || '' : null
            skuLabelCache[skuId] = label
            return label
          } catch (_) {
            skuLabelCache[skuId] = null
            return null
          }
        }

        // 3. Carrega produtos ativos
        var produtoRecords = []
        try {
          produtoRecords = $app.findRecordsByFilter('produtos', 'ativo = true', 'nome', 0, 0)
        } catch (errProd) {
          console.error('[depara_resolve] Falha ao consultar produtos:', errProd)
          produtoRecords = []
        }

        var produtoLabelCache = {}
        for (var pIdx = 0; pIdx < produtoRecords.length; pIdx++) {
          produtoLabelCache[produtoRecords[pIdx].id] = produtoRecords[pIdx].getString('nome') || ''
        }

        function getProdutoLabel(produtoId) {
          if (!produtoId) return null
          if (produtoLabelCache[produtoId] !== undefined) {
            return produtoLabelCache[produtoId]
          }
          try {
            var prodRec = $app.findRecordById('produtos', produtoId)
            var pLabel = prodRec ? prodRec.getString('nome') || '' : null
            produtoLabelCache[produtoId] = pLabel
            return pLabel
          } catch (_) {
            produtoLabelCache[produtoId] = null
            return null
          }
        }

        // Cache de validação de plano_contas_itens
        var planoContaCache = {}
        function getValidPlanoConta(contaId) {
          if (!contaId) return null
          if (planoContaCache[contaId] !== undefined) {
            return planoContaCache[contaId]
          }
          try {
            var rec = $app.findRecordById('plano_contas_itens', contaId)
            if (rec) {
              var ativoVal = rec.get('ativo')
              var isAtivo = ativoVal === null || ativoVal === undefined || Boolean(ativoVal)
              if (!isAtivo) {
                planoContaCache[contaId] = null
                return null
              }

              var tipoConta = String(rec.getString('tipo') || '')
                .trim()
                .toLowerCase()
              if (tipoConta === 'sintetica') {
                planoContaCache[contaId] = null
                return null
              }

              var subcontasAtivas = 0
              try {
                var children = $app.findRecordsByFilter(
                  'plano_contas_itens',
                  'conta_pai = {:contaId} && (ativo = null || ativo = true)',
                  '',
                  1,
                  0,
                  { contaId: rec.id },
                )
                subcontasAtivas = Array.isArray(children) ? children.length : 0
              } catch (_) {
                subcontasAtivas = 0
              }

              if (subcontasAtivas > 0) {
                planoContaCache[contaId] = null
                return null
              }

              planoContaCache[contaId] = rec.id
              return rec.id
            }
            planoContaCache[contaId] = null
            return null
          } catch (_) {
            planoContaCache[contaId] = null
            return null
          }
        }

        // Cache de resolução de conta espelho do SKU
        var skuContaCache = {}
        function getContaForSku(targetSkuId) {
          if (!targetSkuId) return null
          if (skuContaCache[targetSkuId] !== undefined) {
            return skuContaCache[targetSkuId]
          }
          try {
            var targetSkuRec = $app.findRecordById('skus', targetSkuId)
            if (!targetSkuRec) {
              skuContaCache[targetSkuId] = null
              return null
            }
            var targetPaiId = String(targetSkuRec.getString('plano_conta_pai') || '').trim()
            if (!targetPaiId) {
              skuContaCache[targetSkuId] = null
              return null
            }
            var skuNome = String(targetSkuRec.getString('item') || '')
              .trim()
              .toLowerCase()

            var filhos = []
            try {
              filhos = $app.findRecordsByFilter(
                'plano_contas_itens',
                'conta_pai = {:pai} && (ativo = null || ativo = true)',
                '',
                0,
                0,
                { pai: targetPaiId },
              )
            } catch (_) {
              filhos = []
            }

            var escolhida = null
            for (var f = 0; f < filhos.length; f++) {
              var nomeFilho = String(filhos[f].getString('nome') || '')
                .trim()
                .toLowerCase()
              if (skuNome && nomeFilho === skuNome) {
                escolhida = filhos[f].id
                break
              }
            }
            if (!escolhida && filhos.length > 0) {
              escolhida = filhos[0].id
            }
            skuContaCache[targetSkuId] = escolhida
            return escolhida
          } catch (_) {
            skuContaCache[targetSkuId] = null
            return null
          }
        }

        // ---------------------------------------------------------------------
        // LOOP DE ITENS
        // ---------------------------------------------------------------------
        var resultsList = []

        for (var i = 0; i < itemsArray.length; i++) {
          var itemObj = itemsArray[i] || {}
          var codigoProduto = String(
            itemObj.codigo_produto !== undefined && itemObj.codigo_produto !== null
              ? itemObj.codigo_produto
              : '',
          ).trim()
          var descricao = String(
            itemObj.descricao !== undefined && itemObj.descricao !== null ? itemObj.descricao : '',
          ).trim()
          var descricaoLower = descricao.toLowerCase()

          var matched = false
          var skuId = null
          var skuLabel = null
          var fatorConversao = 1
          var confianca = null
          var contaResolvida = null
          // Direcao da conversao e unidade de destino (12/12/2026).
          // Sem a direcao, um fator 12 pode ser "1 CX x 12 = 12 UN" OU
          // "12 UN / 12 = 1 CX" e o sistema adivinharia errado.
          var direcao = 'multiplicar'
          var unidadeEstoque = ''
          var fatorOrigem = null

          // PRIORIDADE 1
          if (codigoProduto) {
            for (var d1 = 0; d1 < deparaRecords.length; d1++) {
              var dRec1 = deparaRecords[d1]
              var dCod1 = String(dRec1.getString('codigo_xml') || '').trim()
              if (dCod1 === codigoProduto) {
                matched = true
                skuId = dRec1.getString('sku')
                var fcRaw1 = dRec1.get('fator_conversao')
                fatorConversao =
                  fcRaw1 !== null && fcRaw1 !== undefined && Number(fcRaw1) > 0 ? Number(fcRaw1) : 1
                confianca = 'auto'
                skuLabel = getSkuLabel(skuId)
                direcao =
                  String(dRec1.getString('direcao') || 'multiplicar').trim() || 'multiplicar'
                unidadeEstoque = String(dRec1.getString('unidade_estoque') || '').trim()
                fatorOrigem = String(dRec1.getString('fator_origem') || '').trim() || null
                if (direcao !== 'multiplicar' && direcao !== 'dividir') {
                  direcao = 'multiplicar'
                }
                var rawConta1 = String(dRec1.getString('conta') || '').trim()
                if (rawConta1) {
                  contaResolvida = getValidPlanoConta(rawConta1)
                }
                break
              }
            }
          }

          // PRIORIDADE 2
          if (!matched && descricaoLower) {
            for (var d2 = 0; d2 < deparaRecords.length; d2++) {
              var dRec2 = deparaRecords[d2]
              var dDesc2 = String(dRec2.getString('descricao_xml') || '')
                .trim()
                .toLowerCase()
              var dSku2 = String(dRec2.getString('sku') || '').trim()
              if (
                dSku2 &&
                dDesc2 &&
                (dDesc2.indexOf(descricaoLower) !== -1 || descricaoLower.indexOf(dDesc2) !== -1)
              ) {
                matched = true
                skuId = dRec2.getString('sku')
                var fcRaw2 = dRec2.get('fator_conversao')
                fatorConversao =
                  fcRaw2 !== null && fcRaw2 !== undefined && Number(fcRaw2) > 0 ? Number(fcRaw2) : 1
                confianca = 'auto'
                skuLabel = getSkuLabel(skuId)
                direcao =
                  String(dRec2.getString('direcao') || 'multiplicar').trim() || 'multiplicar'
                unidadeEstoque = String(dRec2.getString('unidade_estoque') || '').trim()
                fatorOrigem = String(dRec2.getString('fator_origem') || '').trim() || null
                if (direcao !== 'multiplicar' && direcao !== 'dividir') {
                  direcao = 'multiplicar'
                }
                var rawConta2 = String(dRec2.getString('conta') || '').trim()
                if (rawConta2) {
                  contaResolvida = getValidPlanoConta(rawConta2)
                }
                break
              }
            }
          }

          // PRIORIDADE 3
          if (!matched && codigoProduto !== '' && !isNaN(codigoProduto)) {
            var codigoNum = Number(codigoProduto)
            for (var s3 = 0; s3 < skuRecords.length; s3++) {
              var sRec3 = skuRecords[s3]
              var sCod3 = Number(sRec3.get('codigo'))
              if (!isNaN(sCod3) && sCod3 === codigoNum) {
                matched = true
                skuId = sRec3.id
                skuLabel = sRec3.getString('item') || ''
                var fcCompra3 = sRec3.get('fator_conversao_compra')
                fatorConversao =
                  fcCompra3 !== null && fcCompra3 !== undefined && Number(fcCompra3) > 0
                    ? Number(fcCompra3)
                    : 1
                confianca = 'manual'
                direcao = 'multiplicar'
                fatorOrigem = 'manual'
                break
              }
            }
          }

          // PRIORIDADE 4
          if (!matched && descricaoLower) {
            var descNorm = descricaoLower
            for (var s4 = 0; s4 < skuRecords.length; s4++) {
              var sRec4 = skuRecords[s4]
              var sItemNorm = String(sRec4.getString('item') || '')
                .trim()
                .toLowerCase()
              if (
                sItemNorm &&
                (sItemNorm.indexOf(descNorm) !== -1 || descNorm.indexOf(sItemNorm) !== -1)
              ) {
                matched = true
                skuId = sRec4.id
                skuLabel = sRec4.getString('item') || ''
                var fcCompra4 = sRec4.get('fator_conversao_compra')
                fatorConversao =
                  fcCompra4 !== null && fcCompra4 !== undefined && Number(fcCompra4) > 0
                    ? Number(fcCompra4)
                    : 1
                confianca = 'manual'
                direcao = 'multiplicar'
                fatorOrigem = 'manual'
                break
              }
            }
          }

          // PRIORIDADE 5: produtos
          var produtoId = null
          var produtoLabel = null

          // (a) de-para por codigo_xml com produto preenchido
          if (!matched && codigoProduto) {
            for (var dp1 = 0; dp1 < deparaRecords.length; dp1++) {
              var dpRec1 = deparaRecords[dp1]
              var dpCod1 = String(dpRec1.getString('codigo_xml') || '').trim()
              var dpProd1 = String(dpRec1.getString('produto') || '').trim()
              if (dpCod1 === codigoProduto && dpProd1) {
                matched = true
                produtoId = dpProd1
                var fcRawProd1 = dpRec1.get('fator_conversao')
                fatorConversao =
                  fcRawProd1 !== null && fcRawProd1 !== undefined && Number(fcRawProd1) > 0
                    ? Number(fcRawProd1)
                    : 1
                confianca = 'auto'
                produtoLabel = getProdutoLabel(produtoId)
                direcao =
                  String(dpRec1.getString('direcao') || 'multiplicar').trim() || 'multiplicar'
                unidadeEstoque = String(dpRec1.getString('unidade_estoque') || '').trim()
                fatorOrigem = String(dpRec1.getString('fator_origem') || '').trim() || null
                if (direcao !== 'multiplicar' && direcao !== 'dividir') {
                  direcao = 'multiplicar'
                }
                var rawContaProd1 = String(dpRec1.getString('conta') || '').trim()
                if (rawContaProd1) {
                  contaResolvida = getValidPlanoConta(rawContaProd1)
                }
                break
              }
            }
          }

          // (b) de-para por descricao_xml com produto preenchido
          if (!matched && descricaoLower) {
            for (var dp2 = 0; dp2 < deparaRecords.length; dp2++) {
              var dpRec2 = deparaRecords[dp2]
              var dpDesc2 = String(dpRec2.getString('descricao_xml') || '')
                .trim()
                .toLowerCase()
              var dpProd2 = String(dpRec2.getString('produto') || '').trim()
              if (
                dpProd2 &&
                dpDesc2 &&
                (dpDesc2.indexOf(descricaoLower) !== -1 || descricaoLower.indexOf(dpDesc2) !== -1)
              ) {
                matched = true
                produtoId = dpProd2
                var fcRawProd2 = dpRec2.get('fator_conversao')
                fatorConversao =
                  fcRawProd2 !== null && fcRawProd2 !== undefined && Number(fcRawProd2) > 0
                    ? Number(fcRawProd2)
                    : 1
                confianca = 'auto'
                produtoLabel = getProdutoLabel(produtoId)
                direcao =
                  String(dpRec2.getString('direcao') || 'multiplicar').trim() || 'multiplicar'
                unidadeEstoque = String(dpRec2.getString('unidade_estoque') || '').trim()
                fatorOrigem = String(dpRec2.getString('fator_origem') || '').trim() || null
                if (direcao !== 'multiplicar' && direcao !== 'dividir') {
                  direcao = 'multiplicar'
                }
                var rawContaProd2 = String(dpRec2.getString('conta') || '').trim()
                if (rawContaProd2) {
                  contaResolvida = getValidPlanoConta(rawContaProd2)
                }
                break
              }
            }
          }

          // (c) produto por codigo numerico
          if (!matched && codigoProduto !== '' && !isNaN(codigoProduto)) {
            var codigoNumProd = Number(codigoProduto)
            for (var pr3 = 0; pr3 < produtoRecords.length; pr3++) {
              var pRec3 = produtoRecords[pr3]
              var pCod3 = Number(pRec3.get('codigo'))
              if (!isNaN(pCod3) && pCod3 === codigoNumProd) {
                matched = true
                produtoId = pRec3.id
                produtoLabel = pRec3.getString('nome') || ''
                fatorConversao = 1
                confianca = 'manual'
                break
              }
            }
          }

          // (d) produto por nome exato
          if (!matched && descricaoLower) {
            for (var pr4 = 0; pr4 < produtoRecords.length; pr4++) {
              var pRec4 = produtoRecords[pr4]
              var pNome4 = String(pRec4.getString('nome') || '')
                .trim()
                .toLowerCase()
              if (pNome4 && pNome4 === descricaoLower) {
                matched = true
                produtoId = pRec4.id
                produtoLabel = pRec4.getString('nome') || ''
                fatorConversao = 1
                confianca = 'manual'
                break
              }
            }
          }

          // Se produto foi resolvido, nunca definir skuId
          if (produtoId) {
            skuId = null
            skuLabel = null
          }

          // Fallback de conta espelho do SKU
          if (!contaResolvida && skuId) {
            contaResolvida = getContaForSku(skuId)
          }

          if (!matched) {
            resultsList.push({
              codigo_produto: codigoProduto,
              descricao: descricao,
              matched: false,
              skuId: null,
              skuLabel: null,
              produtoId: null,
              produtoLabel: null,
              fator_conversao: 1,
              confianca: null,
              conta: null,
              conta_resolvida: null,
              direcao: 'multiplicar',
              unidade_estoque: null,
              fator_origem: null,
              fator_nota: itemObj.fator_sugerido != null ? Number(itemObj.fator_sugerido) : null,
              direcao_nota: itemObj.direcao_sugerida === 'dividir' ? 'dividir' : 'multiplicar',
              divergente: false,
            })
          } else {
            resultsList.push({
              codigo_produto: codigoProduto,
              descricao: descricao,
              matched: true,
              skuId: skuId || null,
              skuLabel: skuLabel || null,
              produtoId: produtoId || null,
              produtoLabel: produtoLabel || null,
              fator_conversao: fatorConversao,
              confianca: confianca,
              conta: contaResolvida || null,
              conta_resolvida: contaResolvida || null,
              // Direcao e unidade de destino (12/12/2026).
              direcao: direcao,
              unidade_estoque: unidadeEstoque || null,
              fator_origem: fatorOrigem,
              // Divergencia entre cadastro e nota: o sistema nao escolhe sozinho.
              fator_nota: itemObj.fator_sugerido != null ? Number(itemObj.fator_sugerido) : null,
              direcao_nota: itemObj.direcao_sugerida === 'dividir' ? 'dividir' : 'multiplicar',
              divergente: Boolean(
                itemObj.fator_sugerido != null &&
                Number(itemObj.fator_sugerido) > 0 &&
                Math.abs(Number(itemObj.fator_sugerido) - Number(fatorConversao)) > 0.0001,
              ),
            })
          }
        }

        return resultsList
      }

      var results = resolveDeparaForItens(fornecedorId, itens)

      return e.json(200, { results: results })
    } catch (err) {
      console.error('[depara_resolve] Erro ao resolver de-para:', err)
      return e.json(500, { message: 'Erro ao resolver de-para' })
    }
  },
  $apis.requireAuth(),
)
