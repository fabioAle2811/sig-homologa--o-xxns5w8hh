// Server-side route: POST /backend/v1/mogo/exportar
// Exporta lancamentos pendentes (tipo_mov = 'Gera XML' && transf_mogo = 'Pendente')
// gerando XML de NF-e de transferencia (nfeProc 4.00) para o sistema Mogo.

routerAdd(
  'POST',
  '/backend/v1/mogo/exportar',
  (e) => {
    try {
      // 1. Helpers
      function removeAccents(str) {
        if (!str || typeof str !== 'string') return ''
        return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      }

      function xmlEscape(str) {
        if (!str || typeof str !== 'string') return ''
        return str
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;')
      }

      function sanitizeFileName(str) {
        if (!str || typeof str !== 'string') return ''
        return str.replace(/[\/\\:*?"<>|]/g, '_').replace(/\s+/g, '_')
      }

      function formatNumber(num, decimals) {
        const n = typeof num === 'number' && !isNaN(num) ? num : Number(num) || 0
        return n.toFixed(decimals)
      }

      function padZeros(val, length) {
        let str = String(val !== undefined && val !== null ? val : '')
        while (str.length < length) {
          str = '0' + str
        }
        return str
      }

      function parseYyyyMmDd(dateStr) {
        if (!dateStr || typeof dateStr !== 'string') return '00000000'
        const clean = dateStr.slice(0, 10).replace(/-/g, '')
        if (clean.length === 8) return clean
        return '00000000'
      }

      // 2. Obter lancamentoIds da requisicao
      let lancamentoIds = []
      try {
        const reqInfo = e.requestInfo()
        const body = reqInfo && reqInfo.body ? reqInfo.body : {}
        if (Array.isArray(body.lancamentoIds)) {
          lancamentoIds = body.lancamentoIds
        }
      } catch (errBody) {
        console.error('[mogo-export] Erro ao ler corpo da requisicao:', errBody)
      }

      // Quando lancamentoIds ausente ou vazio, responder 200 com mensagem neutra
      if (!lancamentoIds || lancamentoIds.length === 0) {
        return e.json(200, {
          success: true,
          count: 0,
          files: [],
          updatedLancamentos: 0,
          ignoredCount: 0,
          message: 'Nenhum lancamento selecionado para exportar',
        })
      }

      // Buscar individualmente cada lancamento fornecido com findRecordById e validar tipo_mov e transf_mogo
      const lancamentos = []
      let ignoredCount = 0

      for (let i = 0; i < lancamentoIds.length; i++) {
        const id = lancamentoIds[i]
        if (!id || typeof id !== 'string') {
          continue
        }
        try {
          const rec = $app.findRecordById('lancamentos', id)
          if (!rec) {
            continue
          }
          const tipoMov = String(rec.getString('tipo_mov') || '').trim()
          const transfMogo = String(rec.getString('transf_mogo') || '').trim()

          if (tipoMov === 'Gera XML' && transfMogo === 'Pendente') {
            lancamentos.push(rec)
          } else {
            ignoredCount++
          }
        } catch (errFind) {
          // Registro nao existe ou id invalido - pular
          continue
        }
      }

      if (lancamentos.length === 0) {
        return e.json(200, {
          success: true,
          count: 0,
          files: [],
          updatedLancamentos: 0,
          ignoredCount: ignoredCount,
          message: 'Nenhum lancamento pendente para exportar',
        })
      }

      // 3. Caches de apoio para evitar lookups repetidos
      const fornecedoresCache = {}
      function getFornecedor(fornecedorId) {
        if (!fornecedorId) return null
        if (fornecedoresCache[fornecedorId] !== undefined) {
          return fornecedoresCache[fornecedorId]
        }
        try {
          const rec = $app.findRecordById('fornecedores', fornecedorId)
          fornecedoresCache[fornecedorId] = rec
          return rec
        } catch (errForn) {
          console.error(
            '[mogo-export] Falha ao consultar fornecedor ' + fornecedorId + ':',
            errForn,
          )
          fornecedoresCache[fornecedorId] = null
          return null
        }
      }

      const unidadesCache = {}
      function getUnidadeMedidaSigla(unidadeId) {
        if (!unidadeId) return 'UN'
        if (unidadesCache[unidadeId] !== undefined) {
          return unidadesCache[unidadeId]
        }
        try {
          const rec = $app.findRecordById('unidades_medida', unidadeId)
          const sigla = rec ? String(rec.getString('sigla') || '').trim() : ''
          const res = sigla || 'UN'
          unidadesCache[unidadeId] = res
          return res
        } catch (errUnid) {
          console.error(
            '[mogo-export] Falha ao consultar unidade_medida ' + unidadeId + ':',
            errUnid,
          )
          unidadesCache[unidadeId] = 'UN'
          return 'UN'
        }
      }

      const deparaCache = {}
      function getDeparaRecords(fornecedorId) {
        if (!fornecedorId) return []
        if (deparaCache[fornecedorId] !== undefined) {
          return deparaCache[fornecedorId]
        }
        try {
          const filterDepara = 'fornecedor = {:fornecedorId} && ativo = true'
          const records = $app.findRecordsByFilter('depara_itens', filterDepara, '-created', 0, 0, {
            fornecedorId: fornecedorId,
          })
          deparaCache[fornecedorId] = records || []
          return deparaCache[fornecedorId]
        } catch (errDepara) {
          console.error(
            '[mogo-export] Falha ao consultar depara_itens para fornecedor ' + fornecedorId + ':',
            errDepara,
          )
          deparaCache[fornecedorId] = []
          return []
        }
      }

      const skusCache = {}
      function getSku(skuId) {
        if (!skuId) return null
        if (skusCache[skuId] !== undefined) {
          return skusCache[skuId]
        }
        try {
          const rec = $app.findRecordById('skus', skuId)
          skusCache[skuId] = rec
          return rec
        } catch (errSku) {
          console.error('[mogo-export] Falha ao consultar sku ' + skuId + ':', errSku)
          skusCache[skuId] = null
          return null
        }
      }

      const planoContasCache = {}
      function getPlanoConta(contaId) {
        if (!contaId) return null
        if (planoContasCache[contaId] !== undefined) {
          return planoContasCache[contaId]
        }
        try {
          const rec = $app.findRecordById('plano_contas_itens', contaId)
          planoContasCache[contaId] = rec
          return rec
        } catch (errPlano) {
          console.error(
            '[mogo-export] Falha ao consultar plano_contas_itens ' + contaId + ':',
            errPlano,
          )
          planoContasCache[contaId] = null
          return null
        }
      }

      // 4. Preparar lancamentos e agrupar
      const groupsMap = {}
      const groupOrder = []

      for (let i = 0; i < lancamentos.length; i++) {
        const lanc = lancamentos[i]
        const favId = String(lanc.getString('favorecido') || '').trim()
        const fornRec = favId ? getFornecedor(favId) : null

        const rawFornNome = fornRec
          ? String(fornRec.getString('nome') || '').trim()
          : 'Sem Fornecedor'
        const fornNomeNorm = removeAccents(rawFornNome).trim().toLowerCase()

        // CNPJ do fornecedor: digitos; pad com zeros a esquerda ate 14; se ainda < 14, fallback 99999999000199
        let fornCnpjClean = fornRec
          ? String(fornRec.getString('cnpj') || '').replace(/\D/g, '')
          : ''
        if (fornCnpjClean.length > 0 && fornCnpjClean.length < 14) {
          fornCnpjClean = padZeros(fornCnpjClean, 14)
        }
        if (fornCnpjClean.length !== 14) {
          fornCnpjClean = '99999999000199'
        }

        // Destino resolvido
        const destRaw = String(lanc.getString('destino') || '').trim()
        const filRaw = String(lanc.getString('filial') || '').trim()
        const destinoFinal = destRaw || filRaw || 'Santo Disco'

        // Data de competencia como yyyymmdd
        const dataCompetenciaYmd = parseYyyyMmDd(lanc.getString('data'))

        // Chave de grupo: origem_TO_destino_ON_data_CNPJ
        // nome do fornecedor (sem acentos, trim, minusculo) + nome do destino + data de competencia como yyyymmdd + CNPJ do fornecedor
        const groupKey =
          fornNomeNorm + '_TO_' + destinoFinal + '_ON_' + dataCompetenciaYmd + '_' + fornCnpjClean

        if (!groupsMap[groupKey]) {
          groupsMap[groupKey] = {
            groupKey: groupKey,
            fornecedorNomeOriginal: rawFornNome,
            fornecedorNomeNorm: fornNomeNorm,
            destinoNomeOriginal: destinoFinal,
            fornecedorCnpj: fornCnpjClean,
            dataYmd: dataCompetenciaYmd,
            lancamentos: [],
          }
          groupOrder.push(groupKey)
        }

        groupsMap[groupKey].lancamentos.push(lanc)
      }

      // 5. Processar itens de cada grupo e resolver de-para
      const files = []
      let totalUpdatedConfirmado = 0
      const erroLancamentosToUpdate = []

      // Timestamps e datas para o bloco ide
      const now = new Date()
      const nowHh = padZeros(now.getHours(), 2)
      const nowMm = padZeros(now.getMinutes(), 2)
      const nowSs = padZeros(now.getSeconds(), 2)
      const horaAtualStr = nowHh + ':' + nowMm + ':' + nowSs

      let sequenceCounter = 1 // Sequencial de arquivo para nNF e cNF

      for (let g = 0; g < groupOrder.length; g++) {
        const grp = groupsMap[groupOrder[g]]
        const grpLancamentos = grp.lancamentos
        const resolvedItems = []
        let groupHasError = false

        for (let l = 0; l < grpLancamentos.length; l++) {
          const itemLanc = grpLancamentos[l]
          const favId = String(itemLanc.getString('favorecido') || '').trim()
          const rawDesc = String(itemLanc.getString('descricao') || '').trim()

          const unidId = String(itemLanc.getString('unidade_medida') || '').trim()
          const uCom = getUnidadeMedidaSigla(unidId)

          const qtdVal = Number(itemLanc.get('qtd') || 0)
          const pesoTotalRaw = itemLanc.get('peso_total')
          const pesoTotalVal =
            pesoTotalRaw !== null && pesoTotalRaw !== undefined && Number(pesoTotalRaw) > 0
              ? Number(pesoTotalRaw)
              : 0

          const numParcelasRaw = itemLanc.get('num_parcelas')
          const numParcelasVal =
            numParcelasRaw !== null &&
            numParcelasRaw !== undefined &&
            numParcelasRaw !== '' &&
            !isNaN(Number(numParcelasRaw))
              ? Number(numParcelasRaw)
              : 0
          const isInstallmentWithWeight = numParcelasVal > 1 && pesoTotalVal > 0

          const qComNum = isInstallmentWithWeight
            ? pesoTotalVal / numParcelasVal
            : pesoTotalVal > 0
              ? pesoTotalVal
              : qtdVal

          const valorUnitVal = Number(itemLanc.get('valor_unit') || 0)
          const valorPesoKgRaw = itemLanc.get('valor_peso_kg')
          const valorPesoKgVal =
            valorPesoKgRaw !== null && valorPesoKgRaw !== undefined && Number(valorPesoKgRaw) > 0
              ? Number(valorPesoKgRaw)
              : 0

          // Total do produto (vProd):
          // Quando parcelamento com peso: (peso_total / num_parcelas) * valor_peso_kg (se valor_peso_kg > 0)
          // Precedência normal: quando peso_total e valor_peso_kg forem > 0, peso_total * valor_peso_kg
          // Fallback: total da linha (campo valor) quando existir (>0), senão qtd * valor_unit
          const valorLinhaRaw = itemLanc.get('valor')
          let vProdVal = 0
          if (isInstallmentWithWeight && valorPesoKgVal > 0) {
            vProdVal = (pesoTotalVal / numParcelasVal) * valorPesoKgVal
          } else if (pesoTotalVal > 0 && valorPesoKgVal > 0) {
            vProdVal = pesoTotalVal * valorPesoKgVal
          } else if (
            valorLinhaRaw !== null &&
            valorLinhaRaw !== undefined &&
            Number(valorLinhaRaw) > 0
          ) {
            vProdVal = Number(valorLinhaRaw)
          } else {
            vProdVal = qtdVal * valorUnitVal
          }

          // Historico para o bloco infAdic: campo de historico/observacoes quando existir, senao descricao do item
          const historicoNorm = removeAccents(rawDesc).trim()

          // Resolucao do cProd e captura do nome do item para fallback de xProd:
          // 1. Resolução primária contábil: lancamento.conta -> plano_contas_itens.codigo e plano_contas_itens.nome
          // 2. Fallback de-para: depara_itens (Precedência 1: codigo_xml vs documento; Precedência 2: descricao_xml vs descricao) -> sku -> skus.codigo e skus.item
          let cProdResolved = null
          let failureReason = null
          let itemNomeResolved = ''

          const contaId = String(itemLanc.getString('conta') || '').trim()
          let planoContaRec = null
          let contaHasNoCodigo = false
          let contaHasOrigemIdEmpty = false

          if (contaId) {
            planoContaRec = getPlanoConta(contaId)
            if (planoContaRec) {
              const planoNome = String(planoContaRec.getString('nome') || '').trim()
              if (planoNome) {
                itemNomeResolved = planoNome
              }

              const planoCodigoVal = planoContaRec.get('codigo')
              if (
                planoCodigoVal !== null &&
                planoCodigoVal !== undefined &&
                planoCodigoVal !== ''
              ) {
                const numVal =
                  typeof planoCodigoVal === 'number' ? planoCodigoVal : Number(planoCodigoVal)
                if (!isNaN(numVal)) {
                  cProdResolved = String(numVal)
                }
              }

              if (!cProdResolved) {
                contaHasNoCodigo = true
                const origemId = String(planoContaRec.getString('origem_id') || '').trim()
                if (!origemId) {
                  contaHasOrigemIdEmpty = true
                }
              }
            }
          }

          // Se a resolucao contabil falhar, tentar o de-para como fallback
          let matchedDepara = null
          if (!cProdResolved) {
            const deparaRecords = favId ? getDeparaRecords(favId) : []
            const docCodigo = String(itemLanc.getString('documento') || '').trim()
            const itemDescLower = rawDesc.toLowerCase()

            // Precedência 1: match exato de codigo_xml com documento (se documento existir)
            if (docCodigo) {
              for (let d = 0; d < deparaRecords.length; d++) {
                const dRec = deparaRecords[d]
                const dCod = String(dRec.getString('codigo_xml') || '').trim()
                if (dCod === docCodigo) {
                  matchedDepara = dRec
                  break
                }
              }
            }

            // Precedência 2: match por substring case-insensitive em descricao_xml
            if (!matchedDepara && itemDescLower) {
              for (let d = 0; d < deparaRecords.length; d++) {
                const dRec = deparaRecords[d]
                const dDesc = String(dRec.getString('descricao_xml') || '')
                  .trim()
                  .toLowerCase()
                if (
                  dDesc &&
                  (dDesc.indexOf(itemDescLower) !== -1 || itemDescLower.indexOf(dDesc) !== -1)
                ) {
                  matchedDepara = dRec
                  break
                }
              }
            }

            if (matchedDepara) {
              const skuId = String(matchedDepara.getString('sku') || '').trim()
              if (skuId) {
                const skuRec = getSku(skuId)
                if (skuRec) {
                  const skuItem = String(skuRec.getString('item') || '').trim()
                  if (skuItem) {
                    itemNomeResolved = skuItem
                  }

                  const skuCodigoVal = skuRec.get('codigo')
                  if (skuCodigoVal !== null && skuCodigoVal !== undefined && skuCodigoVal !== '') {
                    const numVal =
                      typeof skuCodigoVal === 'number' ? skuCodigoVal : Number(skuCodigoVal)
                    if (!isNaN(numVal)) {
                      cProdResolved = String(numVal)
                    }
                  }
                }
              }
            }
          }

          // Montagem do xProd: descricao como primária; fallback no itemNomeResolved se descricao estiver vazia após trim
          const finalRawDesc = rawDesc || itemNomeResolved
          const descNorm = removeAccents(finalRawDesc).trim()
          const xProdEscaped = xmlEscape(descNorm)

          if (!cProdResolved) {
            // Determinar o motivo específico do erro
            if (matchedDepara && !String(matchedDepara.getString('sku') || '').trim()) {
              failureReason = 'De-para sem SKU vinculado'
            } else if (contaHasNoCodigo) {
              if (contaHasOrigemIdEmpty) {
                failureReason = 'Conta sem item vinculado (origem_id vazio)'
              } else {
                failureReason = 'Conta sem codigo de item no plano de contas'
              }
            } else {
              failureReason = 'Sem vínculo de item (conta, de-para e descrição ausentes)'
            }

            // REGRA DE NEGOCIO: lancamento sem cProd resolvido -> setar transf_mogo = 'Erro' nesse lancamento
            // e NAO gerar o XML do seu grupo; os demais lancamentos do grupo permanecem Pendente
            groupHasError = true
            erroLancamentosToUpdate.push({
              lancamento: itemLanc,
              motivo: failureReason,
            })
          } else {
            resolvedItems.push({
              lancamento: itemLanc,
              xProd: xProdEscaped,
              uCom: uCom,
              qtd: qtdVal,
              qCom: qComNum,
              valorUnit: valorUnitVal,
              vProd: vProdVal,
              historico: historicoNorm,
              cProd: cProdResolved,
            })
          }
        }

        // Se houver qualquer lancamento com erro no grupo, o XML do grupo NAO e gerado
        if (groupHasError) {
          continue
        }

        // 6. Montar o XML do grupo
        // yymmdd e yymm a partir de dataYmd
        const yymmdd = grp.dataYmd.slice(2, 8)
        const yymm = grp.dataYmd.slice(2, 6)
        const yyyyMmDdIso =
          grp.dataYmd.slice(0, 4) + '-' + grp.dataYmd.slice(4, 6) + '-' + grp.dataYmd.slice(6, 8)
        const dhEmiStr = yyyyMmDdIso + 'T' + horaAtualStr + '-03:00'

        const nNfSeq = padZeros(sequenceCounter, 3)
        const nNF = yymmdd + nNfSeq
        const cNF = padZeros(sequenceCounter, 8)
        sequenceCounter++

        // Chave de acesso (44 digitos): cUF 35 + yymm + CNPJ fornecedor (14 digitos) + mod 55 + serie 001 + nNF (9 digitos) + cNF (8 digitos) + tpEmis 1 + cDV 1
        const chaveAcesso = '35' + yymm + grp.fornecedorCnpj + '55001' + nNF + cNF + '11'

        let xml = '<?xml version="1.0" encoding="UTF-8"?>'
        xml += '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">'
        xml += '<NFe>'
        xml += '<infNFe versao="4.00" Id="NFe' + chaveAcesso + '">'

        // Bloco ide
        xml += '<ide>'
        xml += '<cUF>35</cUF>'
        xml += '<cNF>' + cNF + '</cNF>'
        xml += '<natOp>TRANSFERENCIA INTERNA DE ESTOQUE</natOp>'
        xml += '<mod>55</mod>'
        xml += '<serie>1</serie>'
        xml += '<nNF>' + nNF + '</nNF>'
        xml += '<dhEmi>' + dhEmiStr + '</dhEmi>'
        xml += '<dhSaiEnt>' + dhEmiStr + '</dhSaiEnt>'
        xml += '<tpNF>0</tpNF>'
        xml += '<idDest>1</idDest>'
        xml += '<cMunFG>3550308</cMunFG>'
        xml += '<tpImp>1</tpImp>'
        xml += '<tpEmis>1</tpEmis>'
        xml += '<cDV>1</cDV>'
        xml += '<tpAmb>1</tpAmb>'
        xml += '<finNFe>1</finNFe>'
        xml += '<indFinal>0</indFinal>'
        xml += '<indPres>1</indPres>'
        xml += '<indIntermed>0</indIntermed>'
        xml += '<procEmi>0</procEmi>'
        xml += '<verProc>1.0</verProc>'
        xml += '</ide>'

        // Bloco emit
        const emitNomeEscaped = xmlEscape(removeAccents(grp.fornecedorNomeOriginal).trim())
        xml += '<emit>'
        xml += '<CNPJ>' + grp.fornecedorCnpj + '</CNPJ>'
        xml += '<xNome>' + emitNomeEscaped + '</xNome>'
        xml += '<IE>999999999999</IE>'
        xml += '<CRT>3</CRT>'
        xml += '</emit>'

        // Bloco dest
        const destNomeEscaped = xmlEscape(removeAccents(grp.destinoNomeOriginal).trim())
        xml += '<dest>'
        xml += '<CNPJ>99999999000199</CNPJ>'
        xml += '<xNome>' + destNomeEscaped + '</xNome>'
        xml += '<indIEDest>1</indIEDest>'
        xml += '<IE>999999999999</IE>'
        xml += '</dest>'

        // Itens (det)
        let totalProdSoma = 0
        const historicosValidos = []

        for (let idx = 0; idx < resolvedItems.length; idx++) {
          const itm = resolvedItems[idx]
          const nItem = idx + 1
          totalProdSoma += itm.vProd

          if (itm.historico && itm.historico.trim()) {
            historicosValidos.push(itm.historico.trim())
          }

          const qComStr = formatNumber(itm.qCom, 4)
          const vUnComStr = formatNumber(itm.valorUnit, 10)
          const vProdStr = formatNumber(itm.vProd, 2)
          const qTribStr = qComStr
          const vUnTribStr = vUnComStr

          xml += '<det nItem="' + nItem + '">'
          xml += '<prod>'
          xml += '<cProd>' + xmlEscape(itm.cProd) + '</cProd>'
          xml += '<cEAN>SEM GTIN</cEAN>'
          xml += '<xProd>' + itm.xProd + '</xProd>'
          xml += '<NCM>00000000</NCM>'
          xml += '<CFOP>5927</CFOP>'
          xml += '<uCom>' + xmlEscape(itm.uCom) + '</uCom>'
          xml += '<qCom>' + qComStr + '</qCom>'
          xml += '<vUnCom>' + vUnComStr + '</vUnCom>'
          xml += '<vProd>' + vProdStr + '</vProd>'
          xml += '<cEANTrib>SEM GTIN</cEANTrib>'
          xml += '<uTrib>' + xmlEscape(itm.uCom) + '</uTrib>'
          xml += '<qTrib>' + qTribStr + '</qTrib>'
          xml += '<vUnTrib>' + vUnTribStr + '</vUnTrib>'
          xml += '<vFrete>0.00</vFrete>'
          xml += '<vDesc>0.00</vDesc>'
          xml += '<indTot>1</indTot>'
          xml += '</prod>'

          // Bloco imposto
          xml += '<imposto>'
          xml += '<vTotTrib>0.00</vTotTrib>'
          xml += '<ICMS>'
          xml += '<ICMS00>'
          xml += '<orig>0</orig>'
          xml += '<CST>00</CST>'
          xml += '<modBC>3</modBC>'
          xml += '<vBC>0.00</vBC>'
          xml += '<pICMS>0.00</pICMS>'
          xml += '<vICMS>0.00</vICMS>'
          xml += '</ICMS00>'
          xml += '</ICMS>'
          xml += '<IPI>'
          xml += '<cEnq>999</cEnq>'
          xml += '<IPINT>'
          xml += '<CST>51</CST>'
          xml += '</IPINT>'
          xml += '</IPI>'
          xml += '<PIS>'
          xml += '<PISAliq>'
          xml += '<CST>01</CST>'
          xml += '<vBC>0.00</vBC>'
          xml += '<pPIS>0.00</pPIS>'
          xml += '<vPIS>0.00</vPIS>'
          xml += '</PISAliq>'
          xml += '</PIS>'
          xml += '<COFINS>'
          xml += '<COFINSAliq>'
          xml += '<CST>01</CST>'
          xml += '<vBC>0.00</vBC>'
          xml += '<pCOFINS>0.00</pCOFINS>'
          xml += '<vCOFINS>0.00</vCOFINS>'
          xml += '</COFINSAliq>'
          xml += '</COFINS>'
          xml += '</imposto>'

          xml += '</det>'
        }

        // Bloco total
        const totalProdStr = formatNumber(totalProdSoma, 2)
        xml += '<total>'
        xml += '<ICMSTot>'
        xml += '<vBC>0.00</vBC>'
        xml += '<vICMS>0.00</vICMS>'
        xml += '<vICMSDeson>0.00</vICMSDeson>'
        xml += '<vFCP>0.00</vFCP>'
        xml += '<vBCST>0.00</vBCST>'
        xml += '<vST>0.00</vST>'
        xml += '<vFCPST>0.00</vFCPST>'
        xml += '<vFCPSTRet>0.00</vFCPSTRet>'
        xml += '<vProd>' + totalProdStr + '</vProd>'
        xml += '<vFrete>0.00</vFrete>'
        xml += '<vSeg>0.00</vSeg>'
        xml += '<vDesc>0.00</vDesc>'
        xml += '<vII>0.00</vII>'
        xml += '<vIPI>0.00</vIPI>'
        xml += '<vIPIDevol>0.00</vIPIDevol>'
        xml += '<vPIS>0.00</vPIS>'
        xml += '<vCOFINS>0.00</vCOFINS>'
        xml += '<vOutro>0.00</vOutro>'
        xml += '<vNF>' + totalProdStr + '</vNF>'
        xml += '</ICMSTot>'
        xml += '</total>'

        // Bloco infAdic SOMENTE quando pelo menos um item tiver historico
        if (historicosValidos.length > 0) {
          let infCplText = 'Itens: ' + xmlEscape(historicosValidos[0])
          for (let h = 1; h < historicosValidos.length; h++) {
            infCplText += '; ' + xmlEscape(historicosValidos[h])
          }
          xml += '<infAdic>'
          xml += '<infCpl>' + infCplText + '</infCpl>'
          xml += '</infAdic>'
        }

        xml += '</infNFe>'
        xml += '</NFe>'
        xml += '</nfeProc>'

        // Nome do arquivo: Transferencia_Mogo_ORIGEM_TO_DESTINO_ON_DATA_NF_nNF_.xml
        const origemSanitized = sanitizeFileName(removeAccents(grp.fornecedorNomeOriginal).trim())
        const destinoSanitized = sanitizeFileName(removeAccents(grp.destinoNomeOriginal).trim())
        const fileName =
          'Transferencia_Mogo_' +
          origemSanitized +
          '_TO_' +
          destinoSanitized +
          '_ON_' +
          grp.dataYmd +
          '_NF_' +
          nNF +
          '_.xml'

        files.push({
          nome: fileName,
          xmlContent: xml,
        })

        // Atualizar cada lancamento do grupo com transf_mogo = 'Confirmado' e limpar mogo_erro_motivo
        for (let idx = 0; idx < resolvedItems.length; idx++) {
          const itmLanc = resolvedItems[idx].lancamento
          try {
            itmLanc.set('transf_mogo', 'Confirmado')
            itmLanc.set('mogo_erro_motivo', '')
            $app.save(itmLanc)
            totalUpdatedConfirmado++
          } catch (errSaveConfirmado) {
            console.error(
              '[mogo-export] Falha ao atualizar lancamento para Confirmado ' + itmLanc.id + ':',
              errSaveConfirmado,
            )
          }
        }
      }

      // Atualizar lancamentos com erro para transf_mogo = 'Erro' e salvar motivo
      for (let errIdx = 0; errIdx < erroLancamentosToUpdate.length; errIdx++) {
        const errItem = erroLancamentosToUpdate[errIdx]
        const errLanc = errItem.lancamento
        try {
          errLanc.set('transf_mogo', 'Erro')
          errLanc.set('mogo_erro_motivo', errItem.motivo || '')
          $app.save(errLanc)
        } catch (errSaveErro) {
          console.error(
            '[mogo-export] Falha ao atualizar lancamento para Erro ' + errLanc.id + ':',
            errSaveErro,
          )
        }
      }

      const msg =
        files.length > 0
          ? 'Exportacao concluida com sucesso'
          : 'Nenhum arquivo gerado (verifique os itens com erro de de-para)'

      return e.json(200, {
        success: true,
        count: files.length,
        files: files,
        updatedLancamentos: totalUpdatedConfirmado,
        ignoredCount: ignoredCount,
        message: msg,
      })
    } catch (err) {
      console.error('[mogo-export] Erro fatal no endpoint:', err)
      return e.json(500, {
        message: 'Erro interno ao exportar para o Mogo',
      })
    }
  },
  $apis.requireAuth(),
)
