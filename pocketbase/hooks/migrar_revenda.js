// Server-side route: POST /backend/v1/migrar-revenda
// Endpoint de migração idempotente:
// Move todo produto de Revenda para o sku gêmeo, reaponta lançamentos, espelhos N4 e depara,
// e desativa os registros originais em produtos (sem deletar nenhum registro).
//
// Regras JSVM PocketBase:
// - Nada de escopo top-level referenciado dentro de callbacks de hook
// - Funções utilitárias DENTRO do callback
// - try/catch ao redor de cada operação assíncrona/banco
// - Erros logados com prefixo [migrar-revenda] e retornados em português brasileiro sem bloquear resposta

// ============================================================================
// DESATIVADA EM 11/11/2026 — Regra do Tronco (E9, mig 0414).
//
// POR QUE ESTA ROTA MORREU: é o CÓDIGO-FONTE dos 9 duplicados. Ela transforma
// produto `tipo=Revenda` em SKU gêmeo (reativando ou criando), reaponta
// lançamentos e espelhos para o SKU e desativa o produto — o caminho INVERSO
// de R2 ("revenda é PRODUTO, não SKU").
//
// A REGRA DE NEGÓCIO QUE A MANDAVA RODAR FOI REVOGADA no mesmo dia:
// "Migração Revenda: produtos viram skus" (v0.0.1174) → status Revogada pela
// mig 0411 (Caronte), substituída por "Revenda é PRODUTO, não SKU".
// Ou seja: sem esta trava, o sistema teria uma rota viva executando um
// comportamento que o Hades já não manda — e que o guard do Tronco rejeita.
//
// Verificado em 11/11: o front NÃO chama esta rota em nenhum ponto.
// O arquivo NÃO é deletado (padrão da casa: desligar com trilha).
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/migrar-revenda',
  (e) => {
    return e.json(410, {
      sucesso: false,
      desativada: true,
      mensagem:
        'Rota desativada pela Regra do Tronco: revenda é PRODUTO, não SKU. ' +
        'O produto de revenda permanece produto e recebe o comportamento produto_revenda ' +
        'na conta de mesmo código. A regra "Migração Revenda: produtos viram skus" foi revogada ' +
        'em 11/11/2026 (Caronte, mig 0411).',
    })

    /* eslint-disable no-unreachable */
    var inicioMs = Date.now()

    var resposta = {
      sucesso: true,
      mensagem: 'Migração de produtos Revenda para SKUs concluída.',
      processados: 0,
      skusReativados: 0,
      skusCriados: 0,
      skusAtualizados: 0,
      lancamentosRepointados: 0,
      espelhosRepointados: 0,
      espelhosDuplicadosDesativados: 0,
      deparaRepointados: 0,
      produtosDesativados: 0,
      erros: [],
      duracaoMs: 0,
    }

    var registrarErro = function (msg, detalhe) {
      console.error('[migrar-revenda] ' + msg, detalhe || '')
      var errTxt = msg
      if (detalhe) {
        var detStr = ''
        try {
          detStr = detalhe.message || String(detalhe)
        } catch (_) {
          detStr = String(detalhe)
        }
        if (detStr && detStr !== '[object Object]') {
          errTxt += ': ' + detStr
        }
      }
      resposta.erros.push(errTxt)
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var getFieldVal = function (rec, fieldName) {
      if (!rec) return null
      if (typeof rec.get === 'function') {
        var v = rec.get(fieldName)
        if (v !== undefined) return v
      }
      if (typeof rec.getString === 'function') {
        var s = rec.getString(fieldName)
        if (s !== undefined && s !== '') return s
      }
      return rec[fieldName]
    }

    try {
      // ---------------------------------------------------------------------
      // 0. Resoluções preliminares (sub_natureza Revenda e natureza Insumo)
      // ---------------------------------------------------------------------
      var subNaturezaRevendaId = 'jsed1sq9ifir0j2' // fallback id conhecido
      try {
        var subNatRecs = $app.findRecordsByFilter(
          'sub_naturezas',
          'nome = "Revenda" && ativo = true',
          '-created',
          1,
          0,
        )
        if (subNatRecs && subNatRecs.length > 0) {
          subNaturezaRevendaId = subNatRecs[0].id
        }
      } catch (errSubNat) {
        registrarErro(
          'Aviso ao resolver sub_natureza "Revenda" por query, usando id padrão',
          errSubNat,
        )
      }

      var naturezaInsumoId = 'w8vcn6775xk5in4' // fallback id conhecido
      try {
        var natRecs = $app.findRecordsByFilter(
          'naturezas',
          'nome = "Insumo" && ativo = true',
          '-created',
          1,
          0,
        )
        if (natRecs && natRecs.length > 0) {
          naturezaInsumoId = natRecs[0].id
        }
      } catch (errNat) {
        registrarErro('Aviso ao resolver natureza "Insumo" por query, usando id padrão', errNat)
      }

      // ---------------------------------------------------------------------
      // 1. Carregar todos os produtos cujo tipo é Revenda
      // ---------------------------------------------------------------------
      var produtosRevenda = []
      try {
        produtosRevenda = $app.findRecordsByFilter('produtos', 'tipo = "Revenda"', 'codigo', 0, 0)
      } catch (errProd) {
        registrarErro('Falha crítica ao buscar produtos com tipo Revenda', errProd)
        resposta.sucesso = false
        resposta.mensagem = 'Erro ao consultar produtos de Revenda.'
        resposta.duracaoMs = Date.now() - inicioMs
        return e.json(500, resposta)
      }

      resposta.processados = produtosRevenda ? produtosRevenda.length : 0

      // Mapas de relacionamento para repoint nas próximas fases:
      // prodIdToSkuId: produto.id -> sku.id
      // codigoToSkuRec: sku.codigo -> record sku
      // migratedSkusMap: sku.id -> { id, codigo }
      var prodIdToSkuId = {}
      var migratedSkusList = []

      var skusCollection = null
      try {
        skusCollection = $app.findCollectionByNameOrId('skus')
      } catch (errColSku) {
        registrarErro('Falha ao obter coleção skus', errColSku)
      }

      // ---------------------------------------------------------------------
      // STEP 2: SKU REACTIVATION AND CREATION
      // ---------------------------------------------------------------------
      for (var p = 0; p < produtosRevenda.length; p++) {
        var prodRec = produtosRevenda[p]
        var prodId = String(prodRec.id || '')
        var prodCodigo = Number(prodRec.getInt ? prodRec.getInt('codigo') : prodRec.get('codigo'))
        var prodNome = toStr(prodRec.getString ? prodRec.getString('nome') : prodRec.get('nome'))
        var prodPlanoPai = toStr(
          prodRec.getString ? prodRec.getString('plano_conta_pai') : prodRec.get('plano_conta_pai'),
        )
        var prodFornecedor = toStr(
          prodRec.getString ? prodRec.getString('fornecedor') : prodRec.get('fornecedor'),
        )
        var prodUnidadeCompra = toStr(
          prodRec.getString ? prodRec.getString('unidade_compra') : prodRec.get('unidade_compra'),
        )

        // prod.filiais pode ser array relation
        var prodFiliais = []
        try {
          var rawFil = getFieldVal(prodRec, 'filiais')
          if (Array.isArray(rawFil)) {
            prodFiliais = rawFil
          } else if (rawFil) {
            prodFiliais = [String(rawFil)]
          }
        } catch (_) {
          prodFiliais = []
        }

        if (isNaN(prodCodigo) || prodCodigo <= 0) {
          registrarErro('Produto com código inválido pulado: id=' + prodId + ', nome=' + prodNome)
          continue
        }

        var skuFound = null
        try {
          skuFound = $app.findFirstRecordByData('skus', 'codigo', prodCodigo)
        } catch (_) {
          skuFound = null
        }

        var targetSkuId = ''

        if (skuFound) {
          targetSkuId = String(skuFound.id || '')
          prodIdToSkuId[prodId] = targetSkuId
          migratedSkusList.push({ id: targetSkuId, codigo: prodCodigo })

          try {
            var skuAtivo = Boolean(
              skuFound.getBool ? skuFound.getBool('ativo') : skuFound.get('ativo'),
            )
            var skuSubNat = toStr(
              skuFound.getString
                ? skuFound.getString('sub_natureza')
                : skuFound.get('sub_natureza'),
            )
            var skuPlanoPai = toStr(
              skuFound.getString
                ? skuFound.getString('plano_conta_pai')
                : skuFound.get('plano_conta_pai'),
            )
            var skuContaEstoque = Boolean(
              skuFound.getBool ? skuFound.getBool('conta_estoque') : skuFound.get('conta_estoque'),
            )
            var skuUnidadeContagem = toStr(
              skuFound.getString
                ? skuFound.getString('unidade_contagem')
                : skuFound.get('unidade_contagem'),
            )

            var skuDestino = []
            try {
              var rawDest = getFieldVal(skuFound, 'destino')
              if (Array.isArray(rawDest)) skuDestino = rawDest
              else if (rawDest) skuDestino = [String(rawDest)]
            } catch (_) {
              skuDestino = []
            }

            var skuFornecedor = []
            try {
              var rawForn = getFieldVal(skuFound, 'fornecedor')
              if (Array.isArray(rawForn)) skuFornecedor = rawForn
              else if (rawForn) skuFornecedor = [String(rawForn)]
            } catch (_) {
              skuFornecedor = []
            }

            var precisouModificar = false
            var foiReativado = false

            // Reativação
            if (!skuAtivo) {
              skuFound.set('ativo', true)
              precisouModificar = true
              foiReativado = true
            }

            // sub_natureza apontando para Revenda se vazio
            if (!skuSubNat && subNaturezaRevendaId) {
              skuFound.set('sub_natureza', subNaturezaRevendaId)
              precisouModificar = true
            }

            // plano_conta_pai copiado do produto se vazio
            if (!skuPlanoPai && prodPlanoPai) {
              skuFound.set('plano_conta_pai', prodPlanoPai)
              precisouModificar = true
            }

            // conta_estoque set to true
            if (!skuContaEstoque) {
              skuFound.set('conta_estoque', true)
              precisouModificar = true
            }

            // destino copiado das filiais do produto se vazio
            if (skuDestino.length === 0 && prodFiliais.length > 0) {
              skuFound.set('destino', prodFiliais)
              precisouModificar = true
            }

            // fornecedor copiado do produto se vazio
            if (skuFornecedor.length === 0 && prodFornecedor) {
              skuFound.set('fornecedor', [prodFornecedor])
              precisouModificar = true
            }

            // unidade_contagem copiada de unidade_compra do produto se vazio
            if (!skuUnidadeContagem && prodUnidadeCompra) {
              skuFound.set('unidade_contagem', prodUnidadeCompra)
              precisouModificar = true
            }

            if (precisouModificar) {
              $app.save(skuFound)
              if (foiReativado) {
                resposta.skusReativados++
              } else {
                resposta.skusAtualizados++
              }
            }
          } catch (errSkuUpdate) {
            registrarErro(
              'Erro ao atualizar/reativar sku código ' + prodCodigo + ' (id=' + targetSkuId + ')',
              errSkuUpdate,
            )
          }
        } else {
          // SKU não existe: criar novo
          if (!skusCollection) {
            registrarErro('Coleção skus indisponível para criar sku código ' + prodCodigo)
            continue
          }

          try {
            var newSku = new Record(skusCollection)
            newSku.set('item', prodNome)
            newSku.set('codigo', prodCodigo)
            newSku.set('ativo', true)
            newSku.set('sub_natureza', subNaturezaRevendaId)
            if (naturezaInsumoId) {
              newSku.set('natureza', naturezaInsumoId)
            }
            if (prodPlanoPai) {
              newSku.set('plano_conta_pai', prodPlanoPai)
            }
            newSku.set('conta_estoque', true)
            if (prodFiliais && prodFiliais.length > 0) {
              newSku.set('destino', prodFiliais)
            }
            if (prodFornecedor) {
              newSku.set('fornecedor', [prodFornecedor])
            }
            if (prodUnidadeCompra) {
              newSku.set('unidade_contagem', prodUnidadeCompra)
            }

            $app.save(newSku)
            targetSkuId = String(newSku.id || '')
            prodIdToSkuId[prodId] = targetSkuId
            migratedSkusList.push({ id: targetSkuId, codigo: prodCodigo })
            resposta.skusCriados++
          } catch (errSkuCreate) {
            registrarErro(
              'Erro ao criar sku para produto código ' + prodCodigo + ' (nome: ' + prodNome + ')',
              errSkuCreate,
            )
          }
        }
      }

      // ---------------------------------------------------------------------
      // STEP 3: LANÇAMENTOS REPOINT
      // Para cada lancamento cujo produto aponta para produto tipo Revenda:
      // set sku = targetSkuId, clear produto relation.
      // Produtos de outros tipos NUNCA são tocados.
      // ---------------------------------------------------------------------
      try {
        var lancamentosComProduto = $app.findRecordsByFilter(
          'lancamentos',
          'produto != "" && produto != null',
          'created',
          0,
          0,
        )

        if (lancamentosComProduto && lancamentosComProduto.length > 0) {
          for (var l = 0; l < lancamentosComProduto.length; l++) {
            var lancRec = lancamentosComProduto[l]
            var lProdId = toStr(
              lancRec.getString ? lancRec.getString('produto') : lancRec.get('produto'),
            )

            // Verifica se este produto pertence ao mapeamento de produtos Revenda migrados
            if (lProdId && prodIdToSkuId[lProdId]) {
              var targetSkuForLanc = prodIdToSkuId[lProdId]
              try {
                lancRec.set('sku', targetSkuForLanc)
                lancRec.set('produto', '')
                $app.save(lancRec)
                resposta.lancamentosRepointados++
              } catch (errLancSave) {
                registrarErro(
                  'Erro ao reapontar lancamento id=' + lancRec.id + ' para sku=' + targetSkuForLanc,
                  errLancSave,
                )
              }
            }
          }
        }
      } catch (errLancFilter) {
        registrarErro('Erro ao buscar lançamentos vinculados a produtos', errLancFilter)
      }

      // ---------------------------------------------------------------------
      // STEP 4: MIRROR ACCOUNTS REPOINT (plano_contas_itens)
      // Parte 1: Para cada conta cujo origem_tipo='produto' e origem_id é um Revenda migrado:
      // update origem_tipo='insumo' e origem_id=mirrored sku id.
      // ---------------------------------------------------------------------
      try {
        var espelhosProduto = $app.findRecordsByFilter(
          'plano_contas_itens',
          'origem_tipo = "produto"',
          'codigo',
          0,
          0,
        )

        if (espelhosProduto && espelhosProduto.length > 0) {
          for (var ep = 0; ep < espelhosProduto.length; ep++) {
            var espRec = espelhosProduto[ep]
            var espOrigemId = toStr(
              espRec.getString ? espRec.getString('origem_id') : espRec.get('origem_id'),
            )

            if (espOrigemId && prodIdToSkuId[espOrigemId]) {
              var mirrorSkuId = prodIdToSkuId[espOrigemId]
              try {
                espRec.set('origem_tipo', 'insumo')
                espRec.set('origem_id', mirrorSkuId)
                $app.save(espRec)
                resposta.espelhosRepointados++
              } catch (errEspSave) {
                registrarErro(
                  'Erro ao reapontar espelho N4 id=' + espRec.id + ' para sku=' + mirrorSkuId,
                  errEspSave,
                )
              }
            }
          }
        }
      } catch (errEspFilter) {
        registrarErro('Erro ao buscar espelhos N4 com origem_tipo=produto', errEspFilter)
      }

      // Parte 2: Desativação de espelhos duplicados
      // Para cada migrated sku, encontrar QUALQUER OUTRA conta ativa com origem_tipo='insumo'
      // e origem_id igual a esse sku cujo codigo difere do sku.codigo, e set ativo=false.
      for (var ms = 0; ms < migratedSkusList.length; ms++) {
        var mItem = migratedSkusList[ms]
        var sId = mItem.id
        var sCodigo = mItem.codigo

        try {
          var filterDuplicados = 'origem_tipo = "insumo" && origem_id = {:skuId} && ativo = true'
          var contasDoSku = $app.findRecordsByFilter(
            'plano_contas_itens',
            filterDuplicados,
            'codigo',
            0,
            0,
            { skuId: sId },
          )

          if (contasDoSku && contasDoSku.length > 0) {
            for (var cs = 0; cs < contasDoSku.length; cs++) {
              var cRec = contasDoSku[cs]
              var cCodigo = Number(cRec.getInt ? cRec.getInt('codigo') : cRec.get('codigo'))
              if (cCodigo !== sCodigo) {
                try {
                  cRec.set('ativo', false)
                  $app.save(cRec)
                  resposta.espelhosDuplicadosDesativados++
                } catch (errDesatDup) {
                  registrarErro(
                    'Erro ao desativar espelho duplicado id=' +
                      cRec.id +
                      ' (codigo=' +
                      cCodigo +
                      ') do sku ' +
                      sCodigo,
                    errDesatDup,
                  )
                }
              }
            }
          }
        } catch (errBuscaDup) {
          registrarErro('Erro ao buscar espelhos duplicados para sku id=' + sId, errBuscaDup)
        }
      }

      // ---------------------------------------------------------------------
      // STEP 5: DE-PARA REPOINT (depara_itens)
      // Se depara_itens tiver campo relation 'produto', atualizar referências
      // apontando para produto Revenda migrado para apontar para o sku.
      // Pode legitimamente ser zero.
      // ---------------------------------------------------------------------
      try {
        var deparaComProduto = $app.findRecordsByFilter(
          'depara_itens',
          'produto != "" && produto != null',
          'created',
          0,
          0,
        )

        if (deparaComProduto && deparaComProduto.length > 0) {
          for (var dp = 0; dp < deparaComProduto.length; dp++) {
            var depRec = deparaComProduto[dp]
            var dProdId = toStr(
              depRec.getString ? depRec.getString('produto') : depRec.get('produto'),
            )

            if (dProdId && prodIdToSkuId[dProdId]) {
              var targetSkuForDep = prodIdToSkuId[dProdId]
              try {
                depRec.set('sku', targetSkuForDep)
                depRec.set('produto', '')
                $app.save(depRec)
                resposta.deparaRepointados++
              } catch (errDepSave) {
                registrarErro(
                  'Erro ao reapontar depara_item id=' + depRec.id + ' para sku=' + targetSkuForDep,
                  errDepSave,
                )
              }
            }
          }
        }
      } catch (errDepFilter) {
        registrarErro('Erro ao checar depara_itens vinculados a produtos', errDepFilter)
      }

      // ---------------------------------------------------------------------
      // STEP 6: DISABLE ORIGINAL PRODUCTS (produtos)
      // Para todo produto Revenda migrado: set ativo=false sem deletar
      // ---------------------------------------------------------------------
      for (var dp2 = 0; dp2 < produtosRevenda.length; dp2++) {
        var prodDesativar = produtosRevenda[dp2]
        try {
          var jaDesativado = !(prodDesativar.getBool
            ? prodDesativar.getBool('ativo')
            : prodDesativar.get('ativo'))
          if (!jaDesativado) {
            prodDesativar.set('ativo', false)
            $app.save(prodDesativar)
            resposta.produtosDesativados++
          }
        } catch (errProdDesat) {
          registrarErro('Erro ao desativar produto id=' + prodDesativar.id, errProdDesat)
        }
      }

      // ---------------------------------------------------------------------
      // STEP 7: RESPOSTA FINAL
      // ---------------------------------------------------------------------
      resposta.duracaoMs = Date.now() - inicioMs
      console.log(
        '[migrar-revenda] Concluído em ' +
          resposta.duracaoMs +
          'ms. skusReativados=' +
          resposta.skusReativados +
          ', skusCriados=' +
          resposta.skusCriados +
          ', skusAtualizados=' +
          resposta.skusAtualizados +
          ', lancamentosRepointados=' +
          resposta.lancamentosRepointados +
          ', espelhosRepointados=' +
          resposta.espelhosRepointados +
          ', espelhosDuplicadosDesativados=' +
          resposta.espelhosDuplicadosDesativados +
          ', deparaRepointados=' +
          resposta.deparaRepointados +
          ', produtosDesativados=' +
          resposta.produtosDesativados,
      )

      return e.json(200, resposta)
    } catch (errFatal) {
      console.error('[migrar-revenda] Erro fatal não tratado:', errFatal)
      resposta.sucesso = false
      resposta.mensagem = 'Erro interno inesperado durante a migração.'
      registrarErro('Erro fatal no endpoint', errFatal)
      resposta.duracaoMs = Date.now() - inicioMs
      return e.json(500, resposta)
    }
  },
  $apis.requireAuth(),
)
/* eslint-enable no-unreachable */
