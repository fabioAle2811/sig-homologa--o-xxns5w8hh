// Server-side route: POST /backend/v1/import/nfe
// Parser de NF-e 4.00 com JavaScript puro inline sem require externo.
// Sem DOMParser, sem dependencias npm, sem setTimeout/setInterval.
// Todo o escopo e funcoes auxiliares vivem DENTRO do callback do routerAdd para compatibilidade com o pool JSVM do PocketBase.

routerAdd('POST', '/backend/v1/import/nfe', (e) => {
  // Checagem de autenticação: bloqueia acesso de usuários não autenticados
  if (!e.auth) {
    return e.json(401, { message: 'Nao autorizado' })
  }

  try {
    const info = e.requestInfo()
    if (!info || !info.body || typeof info.body !== 'object' || typeof info.body.xml !== 'string') {
      return e.json(400, { message: 'XML nao e uma NF-e valida' })
    }

    let xml = info.body.xml.replace(/^\uFEFF/, '')
    if (xml.trim() === '') {
      return e.json(400, { message: 'XML nao e uma NF-e valida' })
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
      const match = xmlStr.match(
        new RegExp(
          '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
          'i',
        ),
      )
      return match ? unescapeXml(match[1].trim()) : ''
    }

    function extractTagRaw(xmlStr, tag) {
      const match = xmlStr.match(
        new RegExp(
          '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
          'i',
        ),
      )
      return match ? match[1] : ''
    }

    function extractAllBlocks(xmlStr, tag) {
      const regex = new RegExp(
        '<(?:[a-zA-Z0-9_]+:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?' + tag + '>',
        'gi',
      )
      const results = []
      let match
      while ((match = regex.exec(xmlStr)) !== null) {
        results.push(match[1])
      }
      return results
    }

    function parseDecimal(val) {
      if (val === null || val === undefined) return 0
      const s = String(val).trim().replace(',', '.')
      const n = parseFloat(s)
      return isNaN(n) ? 0 : n
    }

    const FORMAS_PAGAMENTO_MAP = {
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
      const s = String(rawVal).trim()
      if (!s) return 'Boleto'

      // Known variations & XML descriptions (normalizados para os valores aceitos no select)
      if (s === 'Boleto Bancario' || s.toUpperCase().indexOf('BOLETO') !== -1) return 'Boleto'

      // Exact match with allowed select values
      const allowed = [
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
      const nomeArquivo = fileName || 'NF-e'

      if (!xmlText || typeof xmlText !== 'string') {
        throw new Error('Arquivo ' + nomeArquivo + ': conteudo XML invalido ou vazio.')
      }

      const cleanXml = xmlText.replace(/^\uFEFF/, '').trim()
      if (!cleanXml) {
        throw new Error('Arquivo ' + nomeArquivo + ': conteudo XML vazio.')
      }

      // Bloco infNFe e obrigatorio em uma NF-e
      const infNFeBlock = extractTagRaw(cleanXml, 'infNFe')
      if (!infNFeBlock) {
        throw new Error('Arquivo ' + nomeArquivo + ': secao infNFe ausente ou invalida.')
      }

      // Chave de acesso: atributo Id do infNFe ou tag chNFe
      let chaveAcesso = ''
      const idMatch =
        infNFeBlock.match(/Id=["'](?:NFe)?(\d{44})["']/i) ||
        cleanXml.match(/Id=["'](?:NFe)?(\d{44})["']/i)
      if (idMatch) {
        chaveAcesso = idMatch[1]
      } else {
        chaveAcesso = extractTag(cleanXml, 'chNFe')
      }

      // Bloco ide
      const ideBlock = extractTagRaw(infNFeBlock, 'ide')
      if (!ideBlock) {
        throw new Error('Arquivo ' + nomeArquivo + ': secao ide ausente.')
      }
      const numeroNf = extractTag(ideBlock, 'nNF')
      const serie = extractTag(ideBlock, 'serie')
      const dataEmissaoRaw = extractTag(ideBlock, 'dhEmi') || extractTag(ideBlock, 'dEmi')
      const dataEmissao = dataEmissaoRaw ? dataEmissaoRaw.split('T')[0] : ''
      const naturezaOperacao = extractTag(ideBlock, 'natOp')

      // Bloco emit
      const emitBlock = extractTagRaw(infNFeBlock, 'emit')
      if (!emitBlock) {
        throw new Error('Arquivo ' + nomeArquivo + ': secao emit ausente.')
      }
      const emitenteCnpj = extractTag(emitBlock, 'CNPJ') || extractTag(emitBlock, 'CPF')
      const emitenteNome = extractTag(emitBlock, 'xNome') || extractTag(emitBlock, 'xFant')

      // Bloco dest
      const destBlock = extractTagRaw(infNFeBlock, 'dest')
      const destinatarioCnpj = destBlock
        ? extractTag(destBlock, 'CNPJ') || extractTag(destBlock, 'CPF')
        : ''
      const destinatarioNome = destBlock
        ? extractTag(destBlock, 'xNome') || extractTag(destBlock, 'xFant')
        : ''

      // Bloco total
      const totalBlock = extractTagRaw(infNFeBlock, 'total')
      let valorTotalNf = 0
      let pesoLiquido = 0
      let pesoBruto = 0
      if (totalBlock) {
        const vNF = extractTag(totalBlock, 'vNF')
        valorTotalNf = parseDecimal(vNF)
      }

      // Peso da carga em transpt/vol
      const transptBlock = extractTagRaw(infNFeBlock, 'transp')
      if (transptBlock) {
        const volBlock = extractTagRaw(transptBlock, 'vol')
        if (volBlock) {
          pesoLiquido = parseDecimal(extractTag(volBlock, 'pesoL'))
          pesoBruto = parseDecimal(extractTag(volBlock, 'pesoB'))
        }
      }

      // Bloco det (itens)
      const detBlocks = extractAllBlocks(infNFeBlock, 'det')
      if (detBlocks.length === 0) {
        throw new Error('Arquivo ' + nomeArquivo + ': secao det (itens) ausente.')
      }

      const itens = []
      for (let i = 0; i < detBlocks.length; i++) {
        const detXml = detBlocks[i]
        const prodBlock = extractTagRaw(detXml, 'prod')
        if (!prodBlock) continue

        // nItem pode estar no atributo do det (<det nItem="1">) ou internamente
        let nItem = ''
        const nItemAttrMatch = detXml.match(/nItem=["'](\d+)["']/i)
        if (nItemAttrMatch) {
          nItem = nItemAttrMatch[1]
        } else {
          nItem = String(i + 1)
        }

        const cProd = extractTag(prodBlock, 'cProd')
        const xProd = extractTag(prodBlock, 'xProd')
        const ncm = extractTag(prodBlock, 'NCM')
        const qCom = parseDecimal(extractTag(prodBlock, 'qCom'))
        const uCom = extractTag(prodBlock, 'uCom')
        const vUnCom = parseDecimal(extractTag(prodBlock, 'vUnCom'))
        const vProd = parseDecimal(extractTag(prodBlock, 'vProd'))

        // FATOR E DIRECAO DECLARADOS PELO FORNECEDOR (12/12/2026).
        //
        // A NF-e traz DUAS unidades para o mesmo item:
        //   uCom/qCom   -> como o fornecedor VENDE (ex: CX)
        //   uTrib/qTrib -> como ele TRIBUTA, normalmente a unidade de consumo (ex: UN)
        // A razao entre elas e o fator que o proprio fornecedor ja declarou.
        //
        // A razao SOZINHA nao basta: 12 pode ser "1 CX x 12 = 12 UN" ou
        // "12 UN / 12 = 1 CX". Por isso devolvemos DIRECAO junto do fator,
        // sempre com fator >= 1 (normalizado), como fazem ABC71 e Senior.
        //
        // Nao converte nada aqui: apenas SUGERE. Quem decide e o de-para.
        const uTrib = extractTag(prodBlock, 'uTrib')
        const qTrib = parseDecimal(extractTag(prodBlock, 'qTrib'))
        const vUnTrib = parseDecimal(extractTag(prodBlock, 'vUnTrib'))

        var fatorSugerido = 1
        var direcaoSugerida = 'multiplicar'
        if (qCom > 0 && qTrib > 0) {
          var razao = qTrib / qCom
          var razaoArred = Math.round(razao * 10000) / 10000
          if (razaoArred >= 1 && razaoArred <= 10000) {
            // uTrib maior que uCom: fornecedor vende em caixa, consumo em unidade.
            fatorSugerido = razaoArred
            direcaoSugerida = 'multiplicar'
          } else if (razaoArred > 0 && razaoArred < 1) {
            // uTrib MENOR que uCom: fornecedor vende em unidade, consumo em caixa.
            // Inverte para manter fator >= 1 e carregar a inversao na direcao.
            var inverso = Math.round((qCom / qTrib) * 10000) / 10000
            if (inverso >= 1 && inverso <= 10000) {
              fatorSugerido = inverso
              direcaoSugerida = 'dividir'
            }
          }
          // Fora da faixa plausivel: mantem 1 e 'multiplicar' (nao converte).
        }
        const pesoRaw = extractTag(prodBlock, 'pesoL') || extractTag(prodBlock, 'qBCProd') || ''
        const pesoItem = pesoRaw ? parseDecimal(pesoRaw) : null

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
          // Unidade TRIBUTAVEL e fator declarado pelo fornecedor (12/12/2026).
          // `uCom`/`qCom` seguem sendo a unidade e quantidade de COMPRA.
          // `uTrib`/`qTrib` sao a unidade e quantidade de CONSUMO declaradas.
          // `fator_sugerido` = qTrib / qCom: a tela usa como padrao quando
          // ainda nao existe fator proprio para o par fornecedor + item.
          unidade_tributavel: uTrib || '',
          quantidade_tributavel: qTrib > 0 ? qTrib : null,
          valor_unitario_tributavel: vUnTrib > 0 ? vUnTrib : null,
          fator_sugerido: fatorSugerido,
          direcao_sugerida: direcaoSugerida,
        })
      }

      // Bloco cobr (duplicatas/faturas)
      const cobrBlock = extractTagRaw(infNFeBlock, 'cobr')
      const parcelas = []
      if (cobrBlock) {
        const dupBlocks = extractAllBlocks(cobrBlock, 'dup')
        for (let j = 0; j < dupBlocks.length; j++) {
          const dupXml = dupBlocks[j]
          const nDup = extractTag(dupXml, 'nDup')
          const dVenc = extractTag(dupXml, 'dVenc')
          const vDup = parseDecimal(extractTag(dupXml, 'vDup'))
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
      const pagBlock = extractTagRaw(infNFeBlock, 'pag')
      let pagamentoCodigo = ''
      let pagamentoNomeSugerido = ''
      let pagamentoValor = 0

      if (pagBlock) {
        const tPag = extractTag(pagBlock, 'tPag')
        if (tPag) {
          pagamentoCodigo = tPag
          pagamentoNomeSugerido = FORMAS_PAGAMENTO_MAP[tPag] || 'Outros'
        }
        const vPag = extractTag(pagBlock, 'vPag')
        if (vPag) {
          pagamentoValor = parseDecimal(vPag)
        }
      }

      // Bloco infAdic (informacoes complementares)
      const infAdicBlock = extractTagRaw(infNFeBlock, 'infAdic')
      let informacoesComplementares = ''
      let infCpl = ''
      let infAdFisco = ''
      if (infAdicBlock) {
        infCpl = extractTag(infAdicBlock, 'infCpl')
        infAdFisco = extractTag(infAdicBlock, 'infAdFisco')
        informacoesComplementares = [infCpl, infAdFisco].filter(Boolean).join(' | ')
      }

      // Vencimento principal: primeira parcela ou dataEmissao
      let vencimento = ''
      if (parcelas.length > 0 && parcelas[0].dVenc) {
        vencimento = parcelas[0].dVenc
      } else {
        vencimento = dataEmissao
      }

      // Codigo de barras da NF-e (chave de acesso)
      const codigoBarrasNfe = chaveAcesso || ''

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
        pagamento_nome_sugerido: normalizeTipoPgto(pagamentoNomeSugerido),
        pagamento_valor: pagamentoValor,
        codigo_barras: codigoBarrasNfe,
        infAdic: informacoesComplementares,
        infCpl: infCpl,
        infAdFisco: infAdFisco,
        informacoes_complementares: informacoesComplementares,
      }
    }

    let parsed
    try {
      parsed = parseNfeXml(xml, 'NF-e')
    } catch (parseErr) {
      console.warn('[nfe_import] Falha na leitura do XML:', parseErr && parseErr.message)
      return e.json(400, { message: 'XML nao e uma NF-e valida' })
    }

    // Garantir fornecedor (emitente) existente na colecao fornecedores
    let fornecedorId = null
    const emitenteCnpjClean = parsed.emitente_cnpj
      ? String(parsed.emitente_cnpj).replace(/\D/g, '')
      : ''

    if (emitenteCnpjClean) {
      try {
        const todosFornecedores = $app.findRecordsByFilter('fornecedores', '', 'nome', 0, 0)
        let fornecedorAchado = null

        for (let f = 0; f < todosFornecedores.length; f++) {
          const fRec = todosFornecedores[f]
          const fCnpjClean = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
          if (fCnpjClean === emitenteCnpjClean) {
            fornecedorAchado = fRec
            break
          }
        }

        if (fornecedorAchado) {
          fornecedorId = fornecedorAchado.id
        } else {
          const colFornecedores = $app.findCollectionByNameOrId('fornecedores')
          const novoFornecedor = new Record(colFornecedores)

          novoFornecedor.set('nome', parsed.emitente_nome || emitenteCnpjClean)
          novoFornecedor.set('tipo_pessoa', 'PJ')
          novoFornecedor.set('cnpj', emitenteCnpjClean)
          novoFornecedor.set('razao_social', parsed.emitente_nome || '')
          novoFornecedor.set('ativo', true)
          novoFornecedor.set('isFornecedor', true)

          $app.save(novoFornecedor)
          fornecedorId = novoFornecedor.id
        }
      } catch (errFornecedor) {
        console.error('[nfe_import] Erro ao garantir fornecedor:', errFornecedor)
      }
    }

    // Manter o formato exato esperado pelo frontend applyXmlData:
    // Itens contendo numero_item, codigo_produto, descricao (xProd), descricao_xml (xProd), ncm, quantidade, unidade, valor_unitario, valor_total
    const itensResponse = (parsed.itens || []).map((it) => ({
      numero_item: it.numero_item || it.nItem,
      codigo_produto: it.codigo_produto || it.cProd || '',
      descricao: it.xProd || it.descricao || '',
      descricao_xml: it.xProd || it.descricao_xml || it.descricao || '',
      ncm: it.ncm || '',
      quantidade: it.quantidade !== undefined ? it.quantidade : it.qCom,
      unidade: it.unidade || it.uCom || '',
      valor_unitario: it.valor_unitario !== undefined ? it.valor_unitario : it.vUnCom,
      valor_total: it.valor_total !== undefined ? it.valor_total : it.vProd,
      // Unidade TRIBUTAVEL e fator declarado pelo fornecedor (12/12/2026).
      unidade_tributavel: it.unidade_tributavel || '',
      quantidade_tributavel: it.quantidade_tributavel != null ? it.quantidade_tributavel : null,
      valor_unitario_tributavel:
        it.valor_unitario_tributavel != null ? it.valor_unitario_tributavel : null,
      fator_sugerido:
        typeof it.fator_sugerido === 'number' && it.fator_sugerido > 0 ? it.fator_sugerido : 1,
      direcao_sugerida: it.direcao_sugerida === 'dividir' ? 'dividir' : 'multiplicar',
    }))

    // Parcelas contendo numero, vencimento, valor
    const parcelasResponse = (parsed.parcelas || []).map((p) => ({
      numero: p.numero || p.nDup || '',
      vencimento: p.vencimento || p.dVenc || '',
      valor: p.valor !== undefined ? p.valor : p.vDup,
    }))

    // Retorno final conforme contrato consumido por LancamentoLote.tsx
    return e.json(200, {
      chave_acesso: parsed.chave_acesso,
      numero_nf: parsed.numero_nf,
      serie: parsed.serie,
      data_emissao: parsed.data_emissao,
      natureza_operacao: parsed.natureza_operacao,
      emitente_cnpj: parsed.emitente_cnpj,
      emitente_nome: parsed.emitente_nome,
      fornecedor_id: fornecedorId,
      destinatario_cnpj: parsed.destinatario_cnpj,
      destinatario_nome: parsed.destinatario_nome,
      itens: itensResponse,
      valor_total_nf: parsed.valor_total_nf,
      vencimento: parsed.vencimento,
      parcelas: parcelasResponse,
      pagamento_codigo: parsed.pagamento_codigo,
      pagamento_nome_sugerido: parsed.pagamento_nome_sugerido,
      pagamento_valor: parsed.pagamento_valor,
      codigo_barras: parsed.codigo_barras,
      informacoes_complementares: parsed.informacoes_complementares,
      infAdic: parsed.infAdic || parsed.informacoes_complementares,
      infCpl: parsed.infCpl || '',
      infAdFisco: parsed.infAdFisco || '',
    })
  } catch (err) {
    console.error('[nfe_import] Erro interno no processamento:', err)
    return e.json(500, { message: 'Erro ao processar XML' })
  }
})
