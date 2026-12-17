// Server-side route: POST /backend/v1/import/nfe-batch
// Importação automática de lote de arquivos XML de NF-e
// Produz rascunhos equivalentes ao fluxo clássico com parser e de-para inline (sem require externo):
// - Lê todos os itens de produto da nota (<det>)
// - Lê todas as duplicatas/parcelas de cobrança (<cobr><dup>)
// - Resolução de conta analítica por item via lógica inline de de-para
// - Fallback para conta transitória apenas se não houver match no de-para
// - Cria registros irmãos em lancamentos compartilhando o mesmo lote_id
// - Parcelamento plano equivalente ao fluxo clássico (recorrencia='Mais de uma vez', num_parcelas, parcela_atual, vencimento escalonado por duplicata)
// - Deduplicação determinística por chave_acesso e por documento+favorecido mantida intacta
// - Rollback seguro por arquivo em caso de erro (sem rascunhos parciais órfãos)
// - Scoping estrito dentro do callback sem setTimeout/setInterval

routerAdd(
  'POST',
  '/backend/v1/import/nfe-batch',
  (e) => {
    try {
      var authRecord = e.requestInfo().auth
      if (!authRecord) {
        return e.json(401, { error: 'Não autenticado' })
      }

      var deadline = Date.now() + 28000
      var body = e.requestInfo().body || {}
      var files = body.files && Array.isArray(body.files) ? body.files : []

      if (!files || files.length === 0) {
        return e.json(400, { error: 'Nenhum arquivo XML enviado para processamento.' })
      }

      function unescapeXml(text) {
        if (!text) return ''
        return text
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
      }

      function extractTag(xmlStr, tag) {
        var match = xmlStr.match(
          new RegExp(
            '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
            'i',
          ),
        )
        return match ? unescapeXml(match[1].trim()) : ''
      }

      function extractTagRaw(xmlStr, tag) {
        var match = xmlStr.match(
          new RegExp(
            '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
            'i',
          ),
        )
        return match ? match[1] : ''
      }

      function extractAllBlocks(xmlStr, tag) {
        var regex = new RegExp(
          '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
          'gi',
        )
        var results = []
        var match
        while ((match = regex.exec(xmlStr)) !== null) {
          results.push(match[1])
        }
        return results
      }

      function parseDecimal(val) {
        if (val === null || val === undefined) return 0
        var s = String(val).trim().replace(',', '.')
        var n = parseFloat(s)
        return isNaN(n) ? 0 : n
      }

      var FORMAS_PAGAMENTO_MAP = {
        '01': 'Dinheiro',
        '02': 'Cheque',
        '03': 'Cartao de Credito',
        '04': 'Cartao de Debito',
        '05': 'Credito Loja',
        10: 'Vale Alimentacao',
        11: 'Vale Refeicao',
        12: 'Vale Presente',
        13: 'Vale Combustivel',
        14: 'Duplicata Mercantil',
        15: 'Boleto Bancario',
        16: 'Deposito Bancario',
        17: 'Pagamento Instantaneo (PIX)',
        18: 'Transferencia bancaria, Carteira Digital',
        19: 'Programa de fidelidade, Cashback, Credito Virtual',
        90: 'Sem pagamento',
        99: 'Outros',
      }

      function normalizeTipoPgto(rawVal) {
        if (!rawVal) return 'Boleto'
        var s = String(rawVal).trim()
        if (!s) return 'Boleto'

        // Known variations & XML descriptions (normalizados para os valores aceitos no select)
        if (s === 'Boleto Bancario' || s.toUpperCase().indexOf('BOLETO') !== -1) return 'Boleto'

        // Exact match with allowed select values
        var allowed = [
          'Boleto',
          'Credito',
          'Debito',
          'Dinheiro',
          'PIX',
          'Transferencia',
          'Conta Fiado',
          'Fiado',
          'Crédito',
          'Débito',
          'Transferência',
        ]
        if (allowed.indexOf(s) !== -1) {
          return s
        }
        if (s === 'Cartao de Credito' || s === 'Cartão de Crédito') return 'Credito'
        if (s === 'Cartao de Debito' || s === 'Cartão de Débito') return 'Debito'
        if (s === 'Pagamento Instantaneo (PIX)' || s === 'Pagamento Instantâneo (PIX)') return 'PIX'
        if (
          s === 'Transferencia bancaria, Carteira Digital' ||
          s === 'Transferência bancária, Carteira Digital' ||
          s === 'Deposito Bancario' ||
          s === 'Depósito Bancário'
        ) {
          return 'Transferencia'
        }
        if (s === 'Outros') return 'Boleto'

        // Safe fallback
        return 'Boleto'
      }

      function parseNfeXml(xmlText, fileName) {
        var nomeArquivo = fileName || 'NF-e'

        if (!xmlText || typeof xmlText !== 'string') {
          throw new Error('Arquivo ' + nomeArquivo + ': conteudo XML invalido ou vazio.')
        }

        var cleanXml = xmlText.replace(/^\uFEFF/, '').trim()
        if (!cleanXml) {
          throw new Error('Arquivo ' + nomeArquivo + ': conteudo XML vazio.')
        }

        // Bloco infNFe e obrigatorio em uma NF-e
        var infNFeBlock = extractTagRaw(cleanXml, 'infNFe')
        if (!infNFeBlock) {
          throw new Error('Arquivo ' + nomeArquivo + ': secao infNFe ausente ou invalida.')
        }

        // Chave de acesso: atributo Id do infNFe ou tag chNFe
        var chaveAcesso = ''
        var idMatch =
          infNFeBlock.match(/Id=["'](?:NFe)?(\d{44})["']/i) ||
          cleanXml.match(/Id=["'](?:NFe)?(\d{44})["']/i)
        if (idMatch) {
          chaveAcesso = idMatch[1]
        } else {
          chaveAcesso = extractTag(cleanXml, 'chNFe')
        }

        // Bloco ide
        var ideBlock = extractTagRaw(infNFeBlock, 'ide')
        if (!ideBlock) {
          throw new Error('Arquivo ' + nomeArquivo + ': secao ide ausente.')
        }
        var numeroNf = extractTag(ideBlock, 'nNF')
        var serie = extractTag(ideBlock, 'serie')
        var dataEmissaoRaw = extractTag(ideBlock, 'dhEmi') || extractTag(ideBlock, 'dEmi')
        var dataEmissao = dataEmissaoRaw ? dataEmissaoRaw.split('T')[0] : ''
        var naturezaOperacao = extractTag(ideBlock, 'natOp')

        // Bloco emit
        var emitBlock = extractTagRaw(infNFeBlock, 'emit')
        if (!emitBlock) {
          throw new Error('Arquivo ' + nomeArquivo + ': secao emit ausente.')
        }
        var emitenteCnpj = extractTag(emitBlock, 'CNPJ') || extractTag(emitBlock, 'CPF')
        var emitenteNome = extractTag(emitBlock, 'xNome') || extractTag(emitBlock, 'xFant')

        // Bloco dest
        var destBlock = extractTagRaw(infNFeBlock, 'dest')
        var destinatarioCnpj = destBlock
          ? extractTag(destBlock, 'CNPJ') || extractTag(destBlock, 'CPF')
          : ''
        var destinatarioNome = destBlock
          ? extractTag(destBlock, 'xNome') || extractTag(destBlock, 'xFant')
          : ''

        // Bloco total
        var totalBlock = extractTagRaw(infNFeBlock, 'total')
        var valorTotalNf = 0
        var pesoLiquido = 0
        var pesoBruto = 0
        if (totalBlock) {
          var vNF = extractTag(totalBlock, 'vNF')
          valorTotalNf = parseDecimal(vNF)
        }

        // Peso da carga em transpt/vol
        var transptBlock = extractTagRaw(infNFeBlock, 'transp')
        if (transptBlock) {
          var volBlock = extractTagRaw(transptBlock, 'vol')
          if (volBlock) {
            pesoLiquido = parseDecimal(extractTag(volBlock, 'pesoL'))
            pesoBruto = parseDecimal(extractTag(volBlock, 'pesoB'))
          }
        }

        // Bloco det (itens)
        var detBlocks = extractAllBlocks(infNFeBlock, 'det')
        if (detBlocks.length === 0) {
          throw new Error('Arquivo ' + nomeArquivo + ': secao det (itens) ausente.')
        }

        var itens = []
        for (var idx = 0; idx < detBlocks.length; idx++) {
          var detXml = detBlocks[idx]
          var prodBlock = extractTagRaw(detXml, 'prod')
          if (!prodBlock) continue

          // nItem pode estar no atributo do det (<det nItem="1">) ou internamente
          var nItem = ''
          var nItemAttrMatch = detXml.match(/nItem=["'](\d+)["']/i)
          if (nItemAttrMatch) {
            nItem = nItemAttrMatch[1]
          } else {
            nItem = String(idx + 1)
          }

          var cProd = extractTag(prodBlock, 'cProd')
          var xProd = extractTag(prodBlock, 'xProd')
          var ncm = extractTag(prodBlock, 'NCM')
          var qCom = parseDecimal(extractTag(prodBlock, 'qCom'))
          var uCom = extractTag(prodBlock, 'uCom')
          var vUnCom = parseDecimal(extractTag(prodBlock, 'vUnCom'))
          var vProd = parseDecimal(extractTag(prodBlock, 'vProd'))

          // UNIDADE TRIBUTÁVEL (12/12/2026).
          //
          // A NF-e traz DUAS unidades para o mesmo item:
          //   uCom/qCom   -> como o fornecedor VENDE (ex.: CX)
          //   uTrib/qTrib -> como ele TRIBUTA, normalmente a unidade de consumo (ex.: UN)
          // A razão entre elas é o fator de conversão que o fornecedor já declarou
          // em cada nota, de graça. Ler essas duas tags é o que permite ao de-para
          // nascer com o fator certo em vez de 1.
          //
          // Fator sempre >= 1, com a inversão em `direcao_nota` — mesma convenção
          // de ABC71 e Senior. Razão fora de faixa plausível é tratada como
          // "sem declaração": fica 1 e multiplicar, jamais um chute.
          var uTrib = extractTag(prodBlock, 'uTrib')
          var qTrib = parseDecimal(extractTag(prodBlock, 'qTrib'))
          var vUnTrib = parseDecimal(extractTag(prodBlock, 'vUnTrib'))

          var fatorNota = 1
          var direcaoNota = 'multiplicar'
          if (qCom > 0 && qTrib > 0) {
            var razaoTrib = Math.round((qTrib / qCom) * 10000) / 10000
            if (razaoTrib >= 1 && razaoTrib <= 100000) {
              fatorNota = razaoTrib
              direcaoNota = 'multiplicar'
            } else if (razaoTrib > 0 && razaoTrib < 1) {
              var inversoTrib = Math.round((qCom / qTrib) * 10000) / 10000
              if (inversoTrib >= 1 && inversoTrib <= 100000) {
                fatorNota = inversoTrib
                direcaoNota = 'dividir'
              }
            }
          }

          // Peso por item quando disponivel (ex: pesoL ou qBCProd)
          var pesoRaw = extractTag(prodBlock, 'pesoL') || extractTag(prodBlock, 'qBCProd') || ''
          var pesoItem = pesoRaw ? parseDecimal(pesoRaw) : null

          itens.push({
            nItem: nItem,
            numero_item: nItem,
            cProd: cProd,
            codigo_produto: cProd,
            xProd: xProd,
            descricao: xProd,
            descricao_xml: xProd,
            ncm: ncm,
            qCom: qCom,
            quantidade: qCom,
            unidade: uCom,
            vUnCom: vUnCom,
            valor_unitario: vUnCom,
            vProd: vProd,
            valor_total: vProd,
            peso: pesoItem,
            valor_peso_kg: pesoItem,
            // Testemunho do que a NOTA declarou. Não converte nada aqui:
            // o de-para é quem decide a conversão. Isso só evita que a
            // informação se perca entre a importação e o vínculo.
            unidade_tributavel: uTrib || '',
            quantidade_tributavel: qTrib > 0 ? qTrib : null,
            valor_unitario_tributavel: vUnTrib > 0 ? vUnTrib : null,
            fator_nota: fatorNota,
            direcao_nota: direcaoNota,
          })
        }

        // Bloco cobr (duplicatas/faturas)
        var cobrBlock = extractTagRaw(infNFeBlock, 'cobr')
        var parcelas = []
        if (cobrBlock) {
          var dupBlocks = extractAllBlocks(cobrBlock, 'dup')
          for (var j = 0; j < dupBlocks.length; j++) {
            var dupXml = dupBlocks[j]
            var nDup = extractTag(dupXml, 'nDup')
            var dVenc = extractTag(dupXml, 'dVenc')
            var vDup = parseDecimal(extractTag(dupXml, 'vDup'))
            parcelas.push({
              nDup: nDup,
              numero: nDup,
              dVenc: dVenc,
              vencimento: dVenc,
              vDup: vDup,
              valor: vDup,
            })
          }
        }

        // Bloco pag (formas de pagamento)
        var pagBlock = extractTagRaw(infNFeBlock, 'pag')
        var pagamentoCodigo = ''
        var pagamentoNomeSugerido = ''
        var pagamentoValor = 0

        if (pagBlock) {
          var tPag = extractTag(pagBlock, 'tPag')
          if (tPag) {
            pagamentoCodigo = tPag
            pagamentoNomeSugerido = FORMAS_PAGAMENTO_MAP[tPag] || 'Outros'
          }
          var vPag = extractTag(pagBlock, 'vPag')
          if (vPag) {
            pagamentoValor = parseDecimal(vPag)
          }
        }

        // Bloco infAdic (informacoes complementares)
        var infAdicBlock = extractTagRaw(infNFeBlock, 'infAdic')
        var informacoesComplementares = ''
        var infCpl = ''
        var infAdFisco = ''
        if (infAdicBlock) {
          infCpl = extractTag(infAdicBlock, 'infCpl')
          infAdFisco = extractTag(infAdicBlock, 'infAdFisco')
          informacoesComplementares = [infCpl, infAdFisco].filter(Boolean).join(' | ')
        }

        // Vencimento principal: primeira parcela ou dataEmissao
        var vencimento = ''
        if (parcelas.length > 0 && parcelas[0].dVenc) {
          vencimento = parcelas[0].dVenc
        } else {
          vencimento = dataEmissao
        }

        // Codigo de barras da NF-e (chave de acesso)
        var codigoBarrasNfe = chaveAcesso || ''

        return {
          chave_acesso: chaveAcesso,
          numero_nf: numeroNf,
          serie: serie,
          data_emissao: dataEmissao,
          natureza_operacao: naturezaOperacao,
          emitente_cnpj: emitenteCnpj,
          emitente_nome: emitenteNome,
          destinatario_cnpj: destinatarioCnpj,
          destinatario_nome: destinatarioNome,
          valor_total_nf: valorTotalNf,
          peso_liquido_nf: pesoLiquido,
          peso_bruto_nf: pesoBruto,
          vencimento: vencimento,
          itens: itens,
          parcelas: parcelas,
          pagamento_codigo: pagamentoCodigo,
          pagamento_nome_sugerido: pagamentoNomeSugerido,
          pagamento_valor: pagamentoValor,
          codigo_barras: codigoBarrasNfe,
          infAdic: informacoesComplementares,
          infCpl: infCpl,
          infAdFisco: infAdFisco,
          informacoes_complementares: informacoesComplementares,
        }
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
          console.error('[nfe_batch_import] Falha ao consultar depara_itens:', errDepara)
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
          console.error('[nfe_batch_import] Falha ao consultar skus do fornecedor:', errSkus)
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

        // Cache de validação de plano_contas_itens para evitar lookups repetidos
        // Só sugere se a conta existir, estiver ativa, for Analítica e NÃO for sintética/totalizadora (sem subcontas ativas)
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

        var resultsList = []

        for (var idxItem = 0; idxItem < itemsArray.length; idxItem++) {
          var itemObj = itemsArray[idxItem] || {}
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
          var direcaoDepara = 'multiplicar'
          var fonteFator = ''
          var confianca = null
          var contaResolvida = null

          // PRIORIDADE 1: depara_itens onde fornecedor = fornecedorId AND codigo_xml = codigo_produto AND ativo = true
          if (codigoProduto) {
            for (var d1 = 0; d1 < deparaRecords.length; d1++) {
              var dRec1 = deparaRecords[d1]
              var dCod1 = String(dRec1.getString('codigo_xml') || '').trim()
              if (dCod1 === codigoProduto) {
                matched = true
                skuId = dRec1.getString('sku')
                direcaoDepara =
                  String(dRec1.getString('direcao') || '') === 'dividir' ? 'dividir' : 'multiplicar'
                fonteFator = 'depara'
                var fcRaw1 = dRec1.get('fator_conversao')
                fatorConversao =
                  fcRaw1 !== null && fcRaw1 !== undefined && Number(fcRaw1) > 0 ? Number(fcRaw1) : 1
                confianca = 'auto'
                skuLabel = getSkuLabel(skuId)
                var rawConta1 = String(dRec1.getString('conta') || '').trim()
                if (rawConta1) {
                  contaResolvida = getValidPlanoConta(rawConta1)
                }
                break
              }
            }
          }

          // PRIORIDADE 2: depara_itens onde fornecedor = fornecedorId AND descricao_xml corresponde à descricao (substring case-insensitive) AND ativo = true
          if (!matched && descricaoLower) {
            for (var d2 = 0; d2 < deparaRecords.length; d2++) {
              var dRec2 = deparaRecords[d2]
              var dDesc2 = String(dRec2.getString('descricao_xml') || '')
                .trim()
                .toLowerCase()
              if (
                dDesc2 &&
                (dDesc2.indexOf(descricaoLower) !== -1 || descricaoLower.indexOf(dDesc2) !== -1)
              ) {
                matched = true
                skuId = dRec2.getString('sku')
                direcaoDepara =
                  String(dRec2.getString('direcao') || '') === 'dividir' ? 'dividir' : 'multiplicar'
                fonteFator = 'depara'
                var fcRaw2 = dRec2.get('fator_conversao')
                fatorConversao =
                  fcRaw2 !== null && fcRaw2 !== undefined && Number(fcRaw2) > 0 ? Number(fcRaw2) : 1
                confianca = 'auto'
                skuLabel = getSkuLabel(skuId)
                var rawConta2 = String(dRec2.getString('conta') || '').trim()
                if (rawConta2) {
                  contaResolvida = getValidPlanoConta(rawConta2)
                }
                break
              }
            }
          }

          // PRIORIDADE 3: skus onde fornecedor = fornecedorId AND codigo = codigo_produto (comparação numérica)
          var codigoNum = Number(codigoProduto)
          if (!matched && codigoProduto !== '' && !isNaN(codigoNum)) {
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
                break
              }
            }
          }

          // PRIORIDADE 4: skus onde fornecedor = fornecedorId AND item contém a descricao (substring case-insensitive)
          if (!matched && descricaoLower) {
            for (var s4 = 0; s4 < skuRecords.length; s4++) {
              var sRec4 = skuRecords[s4]
              var sItem4 = String(sRec4.getString('item') || '')
                .trim()
                .toLowerCase()
              if (
                sItem4 &&
                (sItem4.indexOf(descricaoLower) !== -1 || descricaoLower.indexOf(sItem4) !== -1)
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
                break
              }
            }
          }

          // PRIORIDADE 5: Nenhum match
          if (!matched) {
            resultsList.push({
              codigo_produto: codigoProduto,
              descricao: descricao,
              matched: false,
              skuId: null,
              skuLabel: null,
              fator_conversao: 1,
              confianca: null,
              conta: null,
              conta_resolvida: null,
            })
          } else {
            resultsList.push({
              codigo_produto: codigoProduto,
              descricao: descricao,
              matched: true,
              skuId: skuId || null,
              skuLabel: skuLabel || null,
              fator_conversao: fatorConversao,
              direcao: direcaoDepara,
              fonte_fator: fonteFator,
              confianca: confianca,
              conta: contaResolvida || null,
              conta_resolvida: contaResolvida || null,
            })
          }
        }

        return resultsList
      }

      // Normalizador de string
      var cleanStr = function (v) {
        if (v === null || v === undefined) return ''
        return String(v).trim()
      }

      // Normalizador de data ISO YYYY-MM-DD para PocketBase 'YYYY-MM-DD 00:00:00.000Z'
      var formatDbDate = function (dStr) {
        if (!dStr) return null
        var s = cleanStr(dStr)
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (m) {
          return m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00.000Z'
        }
        return null
      }

      // Normalizador de data apenas YYYY-MM-DD
      var formatIsoDate = function (dStr) {
        if (!dStr) return null
        var s = cleanStr(dStr)
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (m) {
          return m[1] + '-' + m[2] + '-' + m[3]
        }
        return null
      }

      // Formatação de moeda BRL para mensagens amigáveis
      var formatCurrency = function (val) {
        var n = Number(val) || 0
        return 'R$ ' + n.toFixed(2).replace('.', ',')
      }

      // Mapeamento de filiais conhecidas
      var filiaisCadastradas = []
      try {
        filiaisCadastradas = $app.findRecordsByFilter('filiais', 'ativa=true', 'nome', 0, 0)
      } catch (errFiliais) {
        console.error('[nfe_batch_import] Falha ao carregar coleção filiais:', errFiliais)
        filiaisCadastradas = []
      }

      var normalizeSlug = function (str) {
        return cleanStr(str)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
      }

      var getFilialLabel = function (nome) {
        var u = cleanStr(nome).toUpperCase()
        if (u.indexOf('SPAZIO') !== -1) return 'Spazio'
        if (u.indexOf('BSIDE') !== -1 || u.indexOf('B-SIDE') !== -1) return 'BSide'
        return 'Santo Disco'
      }

      // Resolução de filial destinatária por CNPJ ou nome
      var resolveFilial = function (destCnpj, destNome) {
        if (!filiaisCadastradas || filiaisCadastradas.length === 0) {
          return null
        }

        var cnpjLimpo = cleanStr(destCnpj).replace(/\D/g, '')
        if (cnpjLimpo) {
          for (var f = 0; f < filiaisCadastradas.length; f++) {
            var fRec = filiaisCadastradas[f]
            var fCnpj = cleanStr(fRec.getString('cnpj')).replace(/\D/g, '')
            if (fCnpj && fCnpj === cnpjLimpo) {
              var fNome = fRec.getString('nome') || ''
              return {
                id: fRec.id,
                label: getFilialLabel(fNome),
              }
            }
          }
        }

        var destNorm = normalizeSlug(destNome)
        if (destNorm) {
          for (var fn = 0; fn < filiaisCadastradas.length; fn++) {
            var recNorm = filiaisCadastradas[fn]
            var nNorm = normalizeSlug(recNorm.getString('nome') || '')
            if (
              nNorm &&
              (nNorm === destNorm ||
                destNorm.indexOf(nNorm) !== -1 ||
                nNorm.indexOf(destNorm) !== -1)
            ) {
              var recNome = recNorm.getString('nome') || ''
              return {
                id: recNorm.id,
                label: getFilialLabel(recNome),
              }
            }
          }
        }

        // Fallback: busca registro Santo Disco pelo nome na coleção já carregada
        var fallbackRec = null
        for (var fs = 0; fs < filiaisCadastradas.length; fs++) {
          var candRec = filiaisCadastradas[fs]
          var candNome = cleanStr(candRec.getString('nome')).toUpperCase()
          if (candNome.indexOf('SANTO DISCO') !== -1) {
            fallbackRec = candRec
            break
          }
        }
        if (!fallbackRec && filiaisCadastradas.length > 0) {
          fallbackRec = filiaisCadastradas[0]
        }

        if (fallbackRec) {
          return {
            id: fallbackRec.id,
            label: 'Santo Disco',
          }
        }

        return null
      }

      // Mapeamento de unidades de medida existentes na base
      var unidadesMedidaCache = {}
      try {
        var unids = $app.findRecordsByFilter('unidades_medida', '', 'nome', 0, 0)
        for (var u = 0; u < unids.length; u++) {
          var uRec = unids[u]
          var uId = uRec.id
          var uSigla = cleanStr(uRec.getString('sigla')).toUpperCase()
          var uNome = cleanStr(uRec.getString('nome')).toUpperCase()
          if (uSigla && !unidadesMedidaCache[uSigla]) unidadesMedidaCache[uSigla] = uId
          if (uNome && !unidadesMedidaCache[uNome]) unidadesMedidaCache[uNome] = uId
        }
      } catch (_) {}

      // QUANTIDADE E UNIDADE DA LINHA DE NF — Onda 1 (decisão do dono, 17/12/2026).
      // Com item vinculado, a quantidade vai para a UNIDADE DE CONTAGEM do item e o
      // rótulo é essa unidade:
      //   1. fator explícito do De-Para (fornecedor + código, confirmado por pessoa,
      //      diferente de 1) → qCom × fator (ou ÷, conforme a direção);
      //   2. item contado em KG e a nota traz peso líquido → o peso;
      //   3. sigla da nota equivalente à de contagem (regra da casa: Kg é o que se
      //      fraciona, sólido ou líquido) → KG/KGS/KILO/LT/L = 1; G/GR/ML = 0,001;
      //      UN/UND/UNID/PC/PÇ = 1 para Unid; mesma sigla = 1 → qCom × multiplicador.
      // Sem item, sem unidade de contagem ou sem equivalência o robô NÃO chuta: grava
      // como antes (peso líquido, rotulado KG; senão a quantidade da nota com a sigla
      // da nota) e a linha fica para revisão. O FCCE do cadastro continua sem converter.
      var decidirQuantidadeUnidade = function (o) {
        var norm = function (s) {
          return String(s || '')
            .trim()
            .toUpperCase()
        }
        var u = norm(o.uCom)
        var c = norm(o.contagem)
        var qCom = Number(o.qCom) || 0
        var peso = o.pesoL !== null && o.pesoL !== undefined ? Number(o.pesoL) || 0 : 0
        var f = Number(o.fatorDepara) || 0
        var r4q = function (n) {
          return Math.round(n * 10000) / 10000
        }
        var EQ_KG = {
          KG: 1,
          KGS: 1,
          KILO: 1,
          KILOS: 1,
          QUILO: 1,
          QUILOS: 1,
          KILOGRAMA: 1,
          QUILOGRAMA: 1,
          LT: 1,
          LTS: 1,
          L: 1,
          LITRO: 1,
          LITROS: 1,
          G: 0.001,
          GR: 0.001,
          GRS: 0.001,
          GRAMA: 0.001,
          GRAMAS: 0.001,
          ML: 0.001,
        }
        var EQ_UN = {
          UN: 1,
          UND: 1,
          UNID: 1,
          UNIDADE: 1,
          UNIDADES: 1,
          PC: 1,
          PCA: 1,
          PÇ: 1,
          PECA: 1,
          PEÇA: 1,
        }
        var comoAntes = function (regra) {
          if (peso > 0) return { qtd: r4q(peso), sigla: 'KG', regra: regra + ':peso' }
          return { qtd: r4q(qCom), sigla: String(o.uCom || '').trim(), regra: regra + ':nota' }
        }
        if (!o.temSku) return comoAntes('sem_item')
        if (!c) return comoAntes('sem_contagem')
        if (f > 0 && f !== 1 && qCom > 0) {
          return {
            qtd: r4q(o.direcaoDepara === 'dividir' ? qCom / f : qCom * f),
            sigla: String(o.contagem).trim(),
            regra: 'depara',
          }
        }
        if (c === 'KG' && peso > 0)
          return { qtd: r4q(peso), sigla: String(o.contagem).trim(), regra: 'peso' }
        var m = null
        if (u && u === c) m = 1
        else if (c === 'KG' && EQ_KG[u] !== undefined) m = EQ_KG[u]
        else if ((c === 'UNID' || c === 'UN') && EQ_UN[u] !== undefined) m = EQ_UN[u]
        if (m !== null && qCom > 0) {
          return { qtd: r4q(qCom * m), sigla: String(o.contagem).trim(), regra: 'equivalencia' }
        }
        return comoAntes('sem_equivalencia')
      }

      var resolveUnidadeMedida = function (uComRaw) {
        if (!uComRaw) return null
        var sigla = cleanStr(uComRaw).toUpperCase()
        if (unidadesMedidaCache[sigla]) {
          return unidadesMedidaCache[sigla]
        }
        // Aliases comuns de NF-e
        // ALIAS APONTA PARA SIGLA QUE EXISTE NO CADASTRO (Fábio, 11/12/2026).
        // Antes UN/UND/UNID → 'UN', que não existe: o cadastro tem 'Unid'.
        // Devolvia null e `unidade_medida` ficava vazio em 59,4% das NF-e.
        var aliases = {
          UN: 'Unid',
          UND: 'Unid',
          UNID: 'Unid',
          UNIDADE: 'Unid',
          PC: 'PCT',
          PCA: 'PCT',
          CX: 'CX',
          CXA: 'CX',
          KG: 'KG',
          KGS: 'KG',
          LT: 'LT',
          LTS: 'LT',
          L: 'LT',
          G: 'G',
          GR: 'G',
          M: 'M',
          MT: 'M',
          FD: 'FDO',
          FDO: 'FDO',
          PCT: 'PCT',
        }
        var aliasMatch = aliases[sigla]
        if (aliasMatch && unidadesMedidaCache[aliasMatch]) {
          return unidadesMedidaCache[aliasMatch]
        }
        // (Fábio, 16/12/2026) O cache guarda as siglas em MAIÚSCULAS ('UNID') e o alias
        // aponta 'Unid': a busca acima nunca casava e UN/UND ficavam sem unidade
        // (55 de 91 rascunhos desde 12/12). Procura o alias em maiúsculas.
        if (aliasMatch && unidadesMedidaCache[String(aliasMatch).toUpperCase()]) {
          return unidadesMedidaCache[String(aliasMatch).toUpperCase()]
        }
        var siglaLower = String(sigla || '').toLowerCase()
        for (var chaveUn in unidadesMedidaCache) {
          if (String(chaveUn || '').toLowerCase() === siglaLower) {
            return unidadesMedidaCache[chaveUn]
          }
        }
        return null
      }

      // CONTA DE SUSPENSO (válvula de escape) para item que a rotina não conseguiu
      // classificar. Regra: CÓDIGO FIXO 99991010. Nunca buscar por chave_contabil
      // nem por nome — a busca antiga varria as analíticas do grupo 9999 em ordem
      // de código e caía na 99991006 "Transferência de Valores entre Contas"
      // (única analítica do grupo), desviando compras para a conta de transferência.
      var fallbackContaId = ''
      try {
        var suspenso = $app.findRecordsByFilter(
          'plano_contas_itens',
          'ativo=true && codigo=99991010',
          'codigo',
          1,
          0,
        )
        if (suspenso && suspenso.length > 0) {
          fallbackContaId = suspenso[0].id
        }
      } catch (_) {}
      if (!fallbackContaId) {
        console.error(
          '[nfe_batch_import] Conta de suspenso 99991010 nao encontrada — a nota ficara sem conta.',
        )
      }

      // Encontra ou cria fornecedor (PJ)
      var getOrCreateFornecedor = function (cnpjRaw, nomeRaw) {
        var cnpjClean = cleanStr(cnpjRaw).replace(/\D/g, '')
        var nomeClean = cleanStr(nomeRaw)
        if (!cnpjClean && !nomeClean) return null

        try {
          if (cnpjClean) {
            var fornecedoresPorCnpj = $app.findRecordsByFilter(
              'fornecedores',
              'cnpj = {:cnpj}',
              'nome',
              1,
              0,
              { cnpj: cnpjClean },
            )
            if (fornecedoresPorCnpj && fornecedoresPorCnpj.length > 0) {
              return fornecedoresPorCnpj[0]
            }
          }

          if (nomeClean) {
            var fornecedoresPorNome = $app.findRecordsByFilter(
              'fornecedores',
              'nome = {:nome} || razao_social = {:nome}',
              'nome',
              1,
              0,
              { nome: nomeClean },
            )
            if (fornecedoresPorNome && fornecedoresPorNome.length > 0) {
              return fornecedoresPorNome[0]
            }
          }

          // Criar novo fornecedor na base
          var colFornecedores = $app.findCollectionByNameOrId('fornecedores')
          var novoFornecedor = new Record(colFornecedores)
          var nomeFinal = nomeClean || cnpjClean
          novoFornecedor.set('nome', nomeFinal)
          novoFornecedor.set('tipo_pessoa', cnpjClean.length === 11 ? 'PF' : 'PJ')
          novoFornecedor.set('cnpj', cnpjClean)
          novoFornecedor.set('razao_social', nomeClean || '')
          novoFornecedor.set('ativo', true)
          novoFornecedor.set('isFornecedor', true)
          $app.save(novoFornecedor)
          return novoFornecedor
        } catch (errF) {
          console.error('[nfe_batch_import] Erro ao obter/criar fornecedor:', errF)
          return null
        }
      }

      var lancamentosCol = $app.findCollectionByNameOrId('lancamentos')
      var results = []
      var batchPrefix = 'nfe_auto_' + Date.now() + '_'

      for (var i = 0; i < files.length; i++) {
        if (Date.now() > deadline) {
          results.push({
            fileName: files[i].name || 'arquivo_' + (i + 1) + '.xml',
            status: 'error',
            message: 'Tempo limite do processamento excedido.',
          })
          continue
        }

        var fileObj = files[i] || {}
        var fileName = cleanStr(fileObj.name) || 'arquivo_' + (i + 1) + '.xml'
        var rawXml = cleanStr(fileObj.content).replace(/^\uFEFF/, '')

        if (!rawXml) {
          results.push({
            fileName: fileName,
            status: 'error',
            message: 'O arquivo ' + fileName + ' está vazio ou com conteúdo inválido.',
          })
          continue
        }

        var parsedNota
        try {
          parsedNota = parseNfeXml(rawXml, fileName)
        } catch (errParse) {
          results.push({
            fileName: fileName,
            status: 'error',
            message: errParse && errParse.message ? errParse.message : 'Falha na leitura do XML.',
          })
          continue
        }

        var chaveAcesso = parsedNota.chave_acesso || ''
        var numeroNota = parsedNota.numero_nf || ''
        var dataEmissaoIso = formatIsoDate(parsedNota.data_emissao)
        var emitenteCnpj = parsedNota.emitente_cnpj || ''
        var emitenteNome = parsedNota.emitente_nome || ''
        var destinatarioCnpj = parsedNota.destinatario_cnpj || ''
        var destinatarioNome = parsedNota.destinatario_nome || ''
        var filialInfo = resolveFilial(destinatarioCnpj, destinatarioNome)
        if (!filialInfo || !filialInfo.id) {
          console.error(
            '[nfe_batch_import] Erro: Falha ao carregar ou resolver filial destinatária ativa para o arquivo ' +
              fileName +
              '.',
          )
          results.push({
            fileName: fileName,
            status: 'error',
            message:
              'Não foi possível identificar uma filial ativa no sistema para a nota ' +
              (numeroNota || fileName) +
              '.',
          })
          continue
        }
        var filialId = filialInfo.id
        var filialLabel = filialInfo.label

        var parsedItens = parsedNota.itens || []
        if (parsedItens.length === 0) {
          results.push({
            fileName: fileName,
            status: 'error',
            message: 'O arquivo ' + fileName + ' não contém nenhum item de produto no bloco <det>.',
          })
          continue
        }

        var valorTotalNf = parsedNota.valor_total_nf || 0
        var duplicatas = parsedNota.parcelas || []

        // =====================================================================
        // RATEIO DO vNF SOBRE OS ITENS (Fábio, 11/12/2026) — igual ao
        // nfe_auto_receive: o valor de cada linha passa a ser o `vProd`
        // ajustado pelo fator vNF ÷ Σ vProd, e Σ das linhas == vNF exato.
        // O resíduo de centavo vai para a MAIOR linha.
        // =====================================================================
        var fatorNfB = 1
        var valoresRateadosB = []
        {
          var somaVprodB = 0
          for (var svB = 0; svB < parsedItens.length; svB++) {
            somaVprodB += Number(parsedItens[svB].vProd || 0)
          }
          if (Number(valorTotalNf) > 0 && somaVprodB > 0) {
            var difB = Math.round((Number(valorTotalNf) - somaVprodB) * 100) / 100
            if (Math.abs(difB) >= 0.005) {
              fatorNfB = Number(valorTotalNf) / somaVprodB
              var somaArredB = 0
              var idxMaiorB = 0
              var maiorB = -1
              for (var riB = 0; riB < parsedItens.length; riB++) {
                var vBaseB = Number(parsedItens[riB].vProd || 0)
                var vFinB = Math.round(vBaseB * fatorNfB * 100) / 100
                valoresRateadosB.push(vFinB)
                somaArredB += vFinB
                if (vFinB > maiorB) {
                  maiorB = vFinB
                  idxMaiorB = riB
                }
              }
              var resB = Math.round((Number(valorTotalNf) - somaArredB) * 100) / 100
              if (resB !== 0 && valoresRateadosB.length > 0) {
                valoresRateadosB[idxMaiorB] =
                  Math.round((valoresRateadosB[idxMaiorB] + resB) * 100) / 100
              }
            }
          }
        }
        var fallbackVencimentoIso =
          dataEmissaoIso || formatIsoDate(new Date(Date.now() - 3 * 3600 * 1000).toISOString())

        var tipoPgto = normalizeTipoPgto(parsedNota.pagamento_nome_sugerido)

        // CONTA PADRÃO DA FILIAL (Fábio, 16/12/2026). O robô nunca gravava a conta:
        // na produção, 969 de 971 rascunhos estavam sem Conta Pgto. Mesma regra do modal
        // (resolveContaPadraoParaForma): a conta padrão da filial entra quando pertence à
        // filial e está entre as contas compatíveis da forma de pagamento da nota.
        var contaPadraoNota = ''
        try {
          var semAcento = function (v) {
            var s = String(v || '')
              .toLowerCase()
              .trim()
            var de = 'áàãâäéèêëíìîïóòõôöúùûüç'
            var para = 'aaaaaeeeeiiiiooooouuuuc'
            var out = ''
            for (var ci = 0; ci < s.length; ci++) {
              var pos = de.indexOf(s.charAt(ci))
              out += pos >= 0 ? para.charAt(pos) : s.charAt(ci)
            }
            return out
          }
          var filialRecCp = $app.findRecordById('filiais', filialId)
          var contaPadraoId = String(filialRecCp.getString('conta_padrao') || '').trim()
          if (contaPadraoId && tipoPgto) {
            var contaRecCp = $app.findRecordById('contas_pagamento', contaPadraoId)
            var filiaisDaConta = contaRecCp.getStringSlice('filiais') || []
            var pertenceAFilial =
              filiaisDaConta.length === 0 || filiaisDaConta.indexOf(filialId) >= 0
            var formasCp = $app.findRecordsByFilter('formas_pgto', '', '', 0, 0)
            var alvoForma = semAcento(tipoPgto)
            for (var fi = 0; fi < formasCp.length; fi++) {
              if (semAcento(formasCp[fi].getString('nome')) !== alvoForma) continue
              var compativeis = formasCp[fi].getStringSlice('contas_compativeis') || []
              if (pertenceAFilial && compativeis.indexOf(contaPadraoId) >= 0) {
                contaPadraoNota = contaPadraoId
              }
              break
            }
          }
        } catch (errCp) {
          console.warn('[nfe_batch_import] conta padrão da filial não resolvida: ' + errCp)
        }

        // Obter ou criar fornecedor
        var fornecedorRec = getOrCreateFornecedor(emitenteCnpj, emitenteNome)
        var fornecedorId = fornecedorRec ? fornecedorRec.id : ''
        var fornecedorNome = fornecedorRec
          ? fornecedorRec.getString('nome') || fornecedorRec.getString('razao_social')
          : emitenteNome || 'Fornecedor XML'

        // DEDUPLICAÇÃO DETERMINÍSTICA:
        // Se já existir lançamento com mesma chave_acesso OU mesmo número de nota e mesmo fornecedor
        var lancamentoExistente = null
        try {
          if (chaveAcesso) {
            var porChave = $app.findRecordsByFilter(
              'lancamentos',
              'chave_acesso = {:chave}',
              'created',
              1,
              0,
              { chave: chaveAcesso },
            )
            if (porChave && porChave.length > 0) {
              lancamentoExistente = porChave[0]
            }
          }

          if (!lancamentoExistente && numeroNota && fornecedorId) {
            var porDoc = $app.findRecordsByFilter(
              'lancamentos',
              'documento = {:doc} && favorecido = {:fav}',
              'created',
              1,
              0,
              { doc: numeroNota, fav: fornecedorId },
            )
            if (porDoc && porDoc.length > 0) {
              lancamentoExistente = porDoc[0]
            }
          }
        } catch (errBusca) {
          console.error('[nfe_batch_import] Erro ao checar duplicata:', errBusca)
        }

        if (lancamentoExistente) {
          var numNotaAviso = numeroNota || chaveAcesso || 'S/N'
          results.push({
            fileName: fileName,
            status: 'duplicated',
            numero_nota: numeroNota,
            chave_acesso: chaveAcesso,
            fornecedor: fornecedorNome,
            valor: valorTotalNf,
            existing_id: lancamentoExistente.id,
            message:
              'Nota ' +
              numNotaAviso +
              ' já existe no sistema (' +
              fornecedorNome +
              ' - ' +
              formatCurrency(valorTotalNf) +
              '). Lançamento atual mantido intacto.',
          })
          continue
        }

        // Resolução de conta contábil e sku por item via de-para inline
        var deparaResolvedMap = {}
        var deparaSkuResolvedMap = {}
        var deparaFatorMap = {}
        if (fornecedorId && parsedItens.length > 0) {
          try {
            var deparaQueryItens = parsedItens.map(function (it) {
              return {
                codigo_produto: it.cProd || it.codigo_produto || '',
                descricao: it.xProd || it.descricao || '',
              }
            })
            var deparaResults = resolveDeparaForItens(fornecedorId, deparaQueryItens)
            if (Array.isArray(deparaResults)) {
              for (var dr = 0; dr < deparaResults.length; dr++) {
                var dItem = deparaResults[dr]
                var contaAchada =
                  dItem && dItem.matched ? dItem.conta_resolvida || dItem.conta : null
                if (contaAchada) {
                  deparaResolvedMap[dr] = contaAchada
                }
                var skuAchado = dItem && dItem.matched ? dItem.skuId || null : null
                if (skuAchado) {
                  deparaSkuResolvedMap[dr] = skuAchado
                }
                if (
                  dItem &&
                  dItem.matched &&
                  dItem.fonte_fator === 'depara' &&
                  Number(dItem.fator_conversao) > 0
                ) {
                  deparaFatorMap[dr] = {
                    fator: Number(dItem.fator_conversao),
                    direcao: dItem.direcao,
                  }
                }
              }
            }
          } catch (errDeparaCall) {
            console.error('[nfe_batch_import] Erro na resolução de de-para inline:', errDeparaCall)
          }
        }

        // Estrutura de parcelas e lote para este arquivo XML
        // Cada XML ganha um lote_id único compartilhado por todos os itens e parcelas
        var invoiceLoteId = batchPrefix + (i + 1) + '_' + Math.random().toString(36).substring(2, 7)
        var dataLancDb =
          formatDbDate(dataEmissaoIso) ||
          formatDbDate(new Date(Date.now() - 3 * 3600 * 1000).toISOString())
        var numDuplicatas = duplicatas.length

        // Soma dos valores das duplicatas para rateio proporcional idêntico ao clássico
        var sumDuplicataValores = 0
        if (numDuplicatas > 1) {
          for (var sd = 0; sd < numDuplicatas; sd++) {
            sumDuplicataValores +=
              Number(
                duplicatas[sd].valor !== undefined ? duplicatas[sd].valor : duplicatas[sd].vDup,
              ) || 0
          }
        }

        // Lista de registros a criar com rollback atômico em caso de erro
        var createdRecordIds = []
        var saveFailed = false
        var saveErrorMessage = ''
        var firstCreatedId = ''
        var primeVencimentoRetorno =
          numDuplicatas > 0 && (duplicatas[0].vencimento || duplicatas[0].dVenc)
            ? duplicatas[0].vencimento || duplicatas[0].dVenc
            : fallbackVencimentoIso

        try {
          for (var itIndex = 0; itIndex < parsedItens.length; itIndex++) {
            var item = parsedItens[itIndex]
            var itemConta = deparaResolvedMap[itIndex] || fallbackContaId || null
            var itemSku = deparaSkuResolvedMap[itIndex] || null
            var itemUnidadeId = resolveUnidadeMedida(item.uCom || item.unidade)
            var itemXProd = item.xProd || item.descricao || ''
            var itemDescricaoVisivel =
              itemXProd || 'Item ' + (item.nItem || item.numero_item || itIndex + 1)
            // VALOR DA LINHA = vProd RATEADO PELO vNF (Fábio, 11/12/2026).
            var itemVprodOriginalB =
              Number(item.vProd !== undefined ? item.vProd : item.valor_total) || 0
            var itemValorTotal =
              fatorNfB !== 1 && valoresRateadosB[itIndex] !== undefined
                ? valoresRateadosB[itIndex]
                : itemVprodOriginalB
            var itemQtd = item.qCom !== undefined ? item.qCom : item.quantidade || 0
            var itemVUnCom = item.vUnCom !== undefined ? item.vUnCom : item.valor_unitario || 0
            var itemPeso = item.peso !== undefined && item.peso !== null ? item.peso : null
            // Onda 1: quantidade e unidade decididas pela unidade de contagem do item
            var contagemItem = ''
            if (itemSku) {
              try {
                contagemItem =
                  $app.findRecordById('skus', String(itemSku)).getString('unidade_contagem') || ''
              } catch (_) {
                contagemItem = ''
              }
            }
            var fatorDeparaItem = deparaFatorMap[itIndex] || null
            var decisaoUn = decidirQuantidadeUnidade({
              temSku: Boolean(itemSku),
              contagem: contagemItem,
              uCom: item.uCom || item.unidade || '',
              qCom: itemQtd,
              pesoL: itemPeso,
              fatorDepara: fatorDeparaItem ? fatorDeparaItem.fator : 0,
              direcaoDepara: fatorDeparaItem ? fatorDeparaItem.direcao : '',
            })
            itemUnidadeId = decisaoUn.sigla ? resolveUnidadeMedida(decisaoUn.sigla) : null

            // Base de cada registro irmão
            var buildBaseRecord = function () {
              var rec = new Record(lancamentosCol)
              rec.set('tipo', 'Debito')
              rec.set('natureza', 'Debito')
              rec.set('data', dataLancDb)
              rec.set('data_competencia', dataLancDb)
              rec.set('favorecido', fornecedorId)
              rec.set('filial', filialId)
              rec.set('destino', filialLabel)
              rec.set('documento', numeroNota)
              rec.set('chave_acesso', chaveAcesso)
              rec.set('descricao', itemDescricaoVisivel)
              rec.set('descricao_xml', itemXProd)
              // qtd FIXA EM 1 e grandeza em peso_total (Fábio, 14/11/2026)
              rec.set('qtd', 1)
              if (itemUnidadeId) {
                rec.set('unidade_medida', itemUnidadeId)
              }
              if (itemVUnCom > 0) {
                rec.set('valor_unit', itemVUnCom)
              }
              // GRANDEZA -> peso_total: `pesoL` quando existir; senão a quantidade
              // da nota (qCom) na unidade de compra — a legenda QTD do Mogo.
              // Onda 1: a grandeza vem da decisão acima (unidade de contagem do item)
              var grandezaFinal = decisaoUn.qtd > 0 ? decisaoUn.qtd : 0
              if (grandezaFinal > 0) {
                // O `peso_total` está em UNIDADES de compra (opção A). O $ Unit
                // é por unidade de CONSUMO, então divide a grandeza pelo FCCE:
                //   Ovo: 120 un × 0,045 = 5,400 kg → 53,80 / 5,400 = R$ 9,96
                // Antes dividia por 120 e gravava R$ 0,45 (22× menor).
                var fcceB = 0
                try {
                  if (itemSku) {
                    var skuFcceB = $app.findRecordById('skus', String(itemSku))
                    fcceB = Number(
                      (skuFcceB.get
                        ? skuFcceB.get('fator_conversao_compra')
                        : skuFcceB.fator_conversao_compra) || 0,
                    )
                  }
                } catch (errFcceB) {
                  fcceB = 0
                }
                rec.set('peso_total', grandezaFinal)

                // Só converte quando a linha está em unidade de COMPRA
                // (uCom diferente da unidade de consumo do item).
                var unidConsB = ''
                try {
                  if (itemSku) {
                    var skuUB = $app.findRecordById('skus', String(itemSku))
                    unidConsB = String(
                      (skuUB.getString
                        ? skuUB.getString('unidade_consumo')
                        : skuUB.get('unidade_consumo')) || '',
                    )
                      .trim()
                      .toUpperCase()
                  }
                } catch (errUConsB) {
                  unidConsB = ''
                }
                var uComB = String(item.uCom || '')
                  .trim()
                  .toUpperCase()
                var linhaEhConsumoB = uComB !== '' && uComB === unidConsB

                // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
                // Custo = valor / grandeza. Sem fator, sem unidade de consumo.
                var calcKgB = Math.round((itemValorTotal / grandezaFinal) * 100) / 100
                if (calcKgB) rec.set('valor_peso_kg', calcKgB)
              }
              if (itemConta) {
                rec.set('conta', itemConta)
              }
              if (itemSku) {
                rec.set('sku', itemSku)
              }
              if (tipoPgto) {
                rec.set('tipo_pgto', tipoPgto)
              }
              if (contaPadraoNota) {
                rec.set('conta_pagamento', contaPadraoNota)
              }
              // DECOMPOSIÇÃO AUDITÁVEL (mig 0492, 11/12/2026):
              // valor = valor_produto + acrescimo_nf  e  Σ valor == vNF.
              if (itemVprodOriginalB > 0) {
                rec.set('valor_produto', itemVprodOriginalB)
              }
              var acrescimoLinhaB = Math.round((itemValorTotal - itemVprodOriginalB) * 100) / 100
              if (acrescimoLinhaB !== 0) {
                rec.set('acrescimo_nf', acrescimoLinhaB)
              }
              rec.set('aguardando_aprovacao', true)
              rec.set('origem_importacao', 'importacao-automatica-nfe')
              rec.set('lote_id', invoiceLoteId)
              rec.set('tipo_mov', 'Nao Gera XML')

              // O que a NOTA declarou sobre unidade/conversao (migration 0495).
              // Gravado aqui para a fila de de-para saber o fator semanas depois,
              // sem precisar reprocessar o XML. Nao converte nada: o de-para e
              // quem decide a conversao, com direcao explicita.
              if (item.unidade_tributavel) {
                rec.set('unidade_tributavel', String(item.unidade_tributavel).trim())
              }
              if (item.quantidade_tributavel) {
                rec.set('quantidade_tributavel', Number(item.quantidade_tributavel))
              }
              if (item.valor_unitario_tributavel) {
                rec.set('valor_unitario_tributavel', Number(item.valor_unitario_tributavel))
              }
              if (item.fator_nota !== undefined && item.fator_nota !== null) {
                rec.set('fator_nota', Number(item.fator_nota))
                rec.set('direcao_nota', item.direcao_nota === 'dividir' ? 'dividir' : 'multiplicar')
              }

              rec.set('validado', false)
              rec.set('liquidado', false)
              rec.set('conciliado', false)
              rec.set('ativo', true)
              return rec
            }

            if (numDuplicatas > 1) {
              // PARCELAMENTO EQUIVALENTE AO FLUXO CLÁSSICO:
              // Para cada item da grade, cria uma linha por duplicata escalonando vencimento
              // Rateio de valor: proporcional ao valor da duplicata; última parcela ajusta a diferença de arredondamento
              var sumPreviousParcelas = 0

              for (var p = 1; p <= numDuplicatas; p++) {
                var dup = duplicatas[p - 1]
                var valParcela = 0

                if (p === numDuplicatas) {
                  valParcela = Math.round((itemValorTotal - sumPreviousParcelas) * 100) / 100
                } else {
                  var dupValor = Number(dup.valor !== undefined ? dup.valor : dup.vDup) || 0
                  if (sumDuplicataValores > 0) {
                    valParcela =
                      Math.round(((itemValorTotal * dupValor) / sumDuplicataValores) * 100) / 100
                  } else {
                    valParcela = Math.round((itemValorTotal / numDuplicatas) * 100) / 100
                  }
                  sumPreviousParcelas = Math.round((sumPreviousParcelas + valParcela) * 100) / 100
                }

                var vencimentoParcelaIso = dup.vencimento || dup.dVenc || fallbackVencimentoIso
                var vencLancDb = formatDbDate(vencimentoParcelaIso) || dataLancDb

                var recParcela = buildBaseRecord()
                recParcela.set('valor', valParcela)
                recParcela.set('vencimento', vencLancDb)
                recParcela.set('recorrencia', 'Mais de uma vez')
                recParcela.set('num_parcelas', numDuplicatas)
                recParcela.set('parcela_atual', p)

                $app.save(recParcela)
                createdRecordIds.push(recParcela.id)
                if (!firstCreatedId) firstCreatedId = recParcela.id
              }
            } else {
              // Parcela única (0 ou 1 duplicata)
              var singleVencIso =
                numDuplicatas === 1 && (duplicatas[0].vencimento || duplicatas[0].dVenc)
                  ? duplicatas[0].vencimento || duplicatas[0].dVenc
                  : fallbackVencimentoIso
              var singleVencDb = formatDbDate(singleVencIso) || dataLancDb

              var singleRec = buildBaseRecord()
              singleRec.set('valor', itemValorTotal)
              singleRec.set('vencimento', singleVencDb)
              // CORRIGIDO EM 13/11/2026 (NF 12661, Eccopec):
              //
              // Aqui estava `set('recorrencia', 'Mais de uma vez')` com
              // `num_parcelas = 1` — uma contradição. O efeito no editor de
              // rascunho: `num_parcelas` será 1, então o painel mostra
              // "PARCELAS (1)" e a competência sai certa; mas a condição
              // `header.recorrencia === 'Mais de uma vez'` do LancamentoLote
              // abre o bloco laranja pedindo Nº de parcelas, e ao salvar ele
              // chama calculateInstallmentCascade com numP ≥ 2 e GERA parcelas
              // que não existem no XML da nota.
              //
              // Comparação medida na base: os 289 registros com este defeito
              // têm todos `recorrencia='Mais de uma vez'` + `num_parcelas=1` +
              // `parcela_atual=1` e ZERO `recorrencia_id` (nunca formaram
              // série). Os 85 registros gravados corretamente por esta mesma
              // rota usam `'Nao se repete'` com `num_parcelas=0`. Este é o
              // padrão correto para nota sem duplicata.
              singleRec.set('recorrencia', 'Nao se repete')
              singleRec.set('num_parcelas', 0)
              singleRec.set('parcela_atual', 0)

              $app.save(singleRec)
              createdRecordIds.push(singleRec.id)
              if (!firstCreatedId) firstCreatedId = singleRec.id
            }
          }
        } catch (errSaveAll) {
          saveFailed = true
          saveErrorMessage =
            'Falha ao gravar os itens da nota ' +
            (numeroNota || fileName) +
            '. Operação revertida sem registros parciais.'
          console.error('[nfe_batch_import] Erro ao gravar lote de itens:', errSaveAll)

          // ROLLBACK: exclui registros que foram criados antes da falha
          for (var rb = 0; rb < createdRecordIds.length; rb++) {
            try {
              var recToDelete = $app.findRecordById('lancamentos', createdRecordIds[rb])
              if (recToDelete) {
                $app.delete(recToDelete)
              }
            } catch (_) {}
          }
        }

        if (saveFailed) {
          results.push({
            fileName: fileName,
            status: 'error',
            numero_nota: numeroNota,
            message: saveErrorMessage,
          })
          continue
        }

        results.push({
          fileName: fileName,
          status: 'created',
          id: firstCreatedId,
          numero_nota: numeroNota,
          chave_acesso: chaveAcesso,
          fornecedor: fornecedorNome,
          valor: valorTotalNf,
          data_emissao: dataEmissaoIso,
          vencimento: primeVencimentoRetorno,
          filial: filialLabel,
          message:
            'Nota ' +
            (numeroNota || 'S/N') +
            ' importada com sucesso (' +
            parsedItens.length +
            ' itens' +
            (numDuplicatas > 1 ? ', ' + numDuplicatas + ' parcelas' : '') +
            ') para a fila de conferência.',
        })

        // Gravação no histórico nfe_recebimentos_automaticos com fail-safe
        try {
          var recebimentosCol = $app.findCollectionByNameOrId('nfe_recebimentos_automaticos')
          if (recebimentosCol) {
            var docNormHist =
              String(numeroNota || '')
                .replace(/\D/g, '')
                .replace(/^0+/, '') || ''
            var histRec = new Record(recebimentosCol)
            histRec.set('arquivo', cleanStr(fileName) || 'arquivo.xml')
            histRec.set('origem', invoiceLoteId)
            histRec.set(
              'empresa',
              cleanStr(destinatarioNome || destinatarioCnpj || filialLabel) || '',
            )
            histRec.set('chave_acesso', cleanStr(chaveAcesso) || '')
            histRec.set('resultado', 'criado')
            histRec.set(
              'mensagem',
              'NF ' +
                (numeroNota || docNormHist || 'S/N') +
                ' importada em lote com sucesso (' +
                parsedItens.length +
                ' itens) para a fila de conferência.',
            )
            histRec.set('lote_id', invoiceLoteId)
            if (firstCreatedId) {
              histRec.set('lancamento_id', firstCreatedId)
            }
            histRec.set('numero_nota', docNormHist || cleanStr(numeroNota))
            histRec.set('fornecedor', cleanStr(fornecedorNome))
            var vNumHist = Number(valorTotalNf)
            if (!isNaN(vNumHist)) {
              histRec.set('valor', vNumHist)
            }
            $app.save(histRec)
          }
        } catch (errHistBatch) {
          console.error(
            '[nfe_batch_import] Erro ao gravar histórico de recebimento automático:',
            errHistBatch,
          )
        }
      }

      var summary = {
        total: files.length,
        created: 0,
        duplicated: 0,
        errors: 0,
      }

      for (var r = 0; r < results.length; r++) {
        if (results[r].status === 'created') summary.created++
        else if (results[r].status === 'duplicated') summary.duplicated++
        else summary.errors++
      }

      return e.json(200, {
        summary: summary,
        batchId: batchPrefix + 'complete',
        results: results,
      })
    } catch (errGlobal) {
      console.error('[nfe_batch_import] Erro inesperado no processamento do lote:', errGlobal)
      return e.json(500, {
        error: 'Erro interno ao processar lote de notas fiscais. Tente novamente mais tarde.',
      })
    }
  },
  $apis.requireAuth(),
)
