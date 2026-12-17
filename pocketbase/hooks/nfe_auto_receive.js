// Server-side route: POST /backend/v1/import/nfe/auto-receive
// Ponto de recebimento automático de XMLs de NF-e para integração externa sem intervenção humana.
// Autenticação: cabeçalho com token validado contra segredo NFE_AUTO_RECEIVE_TOKEN.
// Regras JSVM: funções auxiliares declaradas dentro do callback; sem nada de top-level; tempo limite 28s.

routerAdd(
  'POST',
  '/backend/v1/import/nfe/auto-receive',
  (e) => {
    try {
      // 1. Leitura e validação do token
      var readVal = function (map, wantKey) {
        if (!map) return ''
        for (var k in map) {
          if (String(k).toLowerCase() === wantKey) {
            var v = map[k]
            if (v === null || v === undefined) return ''
            if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
            return String(v)
          }
        }
        return ''
      }

      var requestHeaders = e.requestInfo().headers || {}
      var requestQuery = (e.requestInfo() && e.requestInfo().query) || {}
      // Header pode falhar por canonicalização Go em chamadas server-to-server
      // (mesma pegadinha do ifood/mercearia) — aceita também query param.
      var tokenReceived =
        readVal(requestHeaders, 'x-nfe-token') ||
        readVal(requestHeaders, 'authorization') ||
        readVal(requestHeaders, 'x-token') ||
        readVal(requestHeaders, 'token') ||
        readVal(requestQuery, 'token') ||
        readVal(requestQuery, 'nfe_token')

      // Normaliza "Bearer <token>" se presente
      if (tokenReceived && tokenReceived.toLowerCase().indexOf('bearer ') === 0) {
        tokenReceived = tokenReceived.substring(7).trim()
      }

      var expectedToken = ''
      try {
        expectedToken = $secrets.get('NFE_AUTO_RECEIVE_TOKEN') || ''
      } catch (_) {
        expectedToken = ''
      }
      if (!expectedToken) {
        try {
          expectedToken = $os.getenv('NFE_AUTO_RECEIVE_TOKEN') || ''
        } catch (_) {
          expectedToken = ''
        }
      }

      if (!expectedToken || !tokenReceived || tokenReceived !== expectedToken) {
        return e.json(401, {
          success: false,
          mensagem: 'Token invalido',
        })
      }

      // 2. Contrato do corpo da requisição
      var body = e.requestInfo().body || {}
      var files = body.files && Array.isArray(body.files) ? body.files : []
      var reqOrigem = body.origem && typeof body.origem === 'string' ? body.origem.trim() : ''
      var reqEmpresa = body.empresa && typeof body.empresa === 'string' ? body.empresa.trim() : ''

      if (!files || files.length === 0) {
        return e.json(400, {
          success: false,
          mensagem: 'Nenhum arquivo XML enviado para processamento.',
        })
      }

      var deadline = Date.now() + 28000
      var loteId = 'auto_rec_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)

      // 3. Funções auxiliares internas de parsing e normalização
      var cleanStr = function (v) {
        if (v === null || v === undefined) return ''
        return String(v).trim()
      }

      var extractTag = function (source, tagName) {
        if (!source || typeof source !== 'string') return null
        var pattern = new RegExp(
          '<(?:[a-zA-Z0-9_-]+:)?' +
            tagName +
            '(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?' +
            tagName +
            '>',
          'i',
        )
        var match = source.match(pattern)
        return match ? match[1].trim() : null
      }

      var extractAttribute = function (tagString, attrName) {
        if (!tagString || typeof tagString !== 'string') return null
        var pattern = new RegExp(attrName + '=["\']([^"\']+)["\']', 'i')
        var match = tagString.match(pattern)
        return match ? match[1].trim() : null
      }

      var extractAllBlocks = function (source, tagName) {
        if (!source || typeof source !== 'string') return []
        var pattern = new RegExp(
          '<(?:[a-zA-Z0-9_-]+:)?' +
            tagName +
            '(\\s+[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?' +
            tagName +
            '>',
          'gi',
        )
        var blocks = []
        var match
        while ((match = pattern.exec(source)) !== null) {
          blocks.push({
            openingAttrs: match[1] || '',
            content: match[2] || '',
            full: match[0],
          })
        }
        return blocks
      }

      var formatDbDate = function (dStr) {
        if (!dStr) return null
        var s = cleanStr(dStr)
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (m) {
          return m[1] + '-' + m[2] + '-' + m[3] + ' 00:00:00.000Z'
        }
        return null
      }

      var formatIsoDate = function (dStr) {
        if (!dStr) return null
        var s = cleanStr(dStr)
        var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (m) {
          return m[1] + '-' + m[2] + '-' + m[3]
        }
        return null
      }

      var formatCurrency = function (val) {
        var n = Number(val) || 0
        return 'R$ ' + n.toFixed(2).replace('.', ',')
      }

      // Filiais cadastradas
      var filiaisCadastradas = []
      try {
        filiaisCadastradas = $app.findRecordsByFilter('filiais', 'ativa=true', 'nome', 0, 0)
      } catch (errFiliais) {
        console.error('[nfe_auto_receive] Falha ao carregar coleção filiais:', errFiliais)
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

      // 3.1 Decodificador de entidades HTML para nomes
      var decodeHtmlEntities = function (str) {
        if (!str || typeof str !== 'string') return ''
        return str
          .replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, function (match, dec, hex, named) {
            if (dec) {
              var code = parseInt(dec, 10)
              return !isNaN(code) ? String.fromCharCode(code) : match
            }
            if (hex) {
              var codeHex = parseInt(hex, 16)
              return !isNaN(codeHex) ? String.fromCharCode(codeHex) : match
            }
            var n = named.toLowerCase()
            if (n === 'amp') return '&'
            if (n === 'quot') return '"'
            if (n === 'apos') return "'"
            if (n === 'lt') return '<'
            if (n === 'gt') return '>'
            if (n === 'nbsp') return ' '
            return match
          })
          .replace(/\s+/g, ' ')
          .trim()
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
        // ALIAS SÓ VALE SE A SIGLA DO CADASTRO EXISTIR (Fábio, 11/12/2026).
        //
        // DEFEITO CORRIGIDO: o cadastro tem UNIDADES com siglas UNIDADE,
        // Fardo, Pacote, Caixa, Kilo — `sigla` do registro é 'Unid', 'FDO',
        // 'PCT', 'CX', 'KG'. O alias mandava UNID → 'UN' e UN → 'UN', mas NÃO
        // existe unidade com sigla 'UN'. Resultado: `resolveUnidadeMedida`
        // devolvia null para a maioria das notas e `unidade_medida` ficava
        // VAZIO. Medido: 632 de 1.064 NF-e ativas (59,4%) sem unidade.
        //
        // Sem unidade, `conversaoDaLinha` da tela devolve `linhaEhConsumo:false`
        // e o QTD/PESO não converte (mostra 24,000 em vez de 36,000 kg).
        //
        // Agora o alias aponta para uma sigla que EXISTE, e há uma última
        // tentativa por sinônimo comum (UN/UND/UNIDADE → 'Unid', etc.).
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
        // A sigla exata pode estar em caixa diferente no cadastro ('Unid' × 'UNID')
        var siglaLower = String(sigla || '').toLowerCase()
        for (var chaveUn in unidadesMedidaCache) {
          if (String(chaveUn || '').toLowerCase() === siglaLower) {
            return unidadesMedidaCache[chaveUn]
          }
        }
        return null
      }

      // CONTA DE SUSPENSO (válvula de escape) para item que a rotina não conseguiu
      // classificar. Regra: CÓDIGO FIXO. Nunca buscar por chave_contabil nem por
      // nome — a busca antiga varria as analíticas do grupo 9999 em ordem de código
      // e caía na 99991006 "Transferência de Valores entre Contas" (única analítica
      // do grupo), desviando compras de mercadoria para a conta de transferência.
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
          '[nfe_auto_receive] Conta de suspenso 99991010 nao encontrada — a nota ficara sem conta.',
        )
      }

      // 3.2 Resolução inline de de-para para itens da nota (espelhando depara_resolve.js)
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
          console.error('[nfe_auto_receive] Falha ao consultar depara_itens:', errDepara)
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
          console.error('[nfe_auto_receive] Falha ao consultar skus do fornecedor:', errSkus)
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
        // Só aceita se a conta existir, estiver ativa, for Analítica e NÃO for sintética/totalizadora (sem subcontas ativas)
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

      // Busca ou criação de fornecedor
      var getOrCreateFornecedor = function (cnpjRaw, nomeRaw) {
        var cnpjClean = cleanStr(cnpjRaw).replace(/\D/g, '')
        var nomeClean = decodeHtmlEntities(cleanStr(nomeRaw))
        if (!cnpjClean && !nomeClean) return null

        try {
          // 1. Busca por CNPJ normalizado em ambos os lados
          if (cnpjClean) {
            // Primeiro tenta correspondência direta pelo índice cnpj
            try {
              var direto = $app.findRecordsByFilter(
                'fornecedores',
                'cnpj = {:cnpj}',
                'created',
                1,
                0,
                { cnpj: cnpjClean },
              )
              if (direto && direto.length > 0) {
                return direto[0]
              }
            } catch (_) {}

            // Candidatos com CNPJ não vazio para comparação após remoção de não-dígitos em JS
            var candidatosCnpj = []
            try {
              candidatosCnpj = $app.findRecordsByFilter(
                'fornecedores',
                'cnpj != "" && cnpj != null',
                'created',
                0,
                0,
              )
            } catch (_) {}

            for (var c = 0; c < candidatosCnpj.length; c++) {
              var cand = candidatosCnpj[c]
              var candCnpj = cleanStr(cand.getString('cnpj')).replace(/\D/g, '')
              if (candCnpj && candCnpj === cnpjClean) {
                return cand
              }
            }
          }

          // 2. Fallback por nome/razão social normalizados (trim + case-insensitive)
          if (nomeClean) {
            var nomeCleanNorm = nomeClean.toUpperCase().trim()
            var candidatosNome = []
            try {
              candidatosNome = $app.findRecordsByFilter(
                'fornecedores',
                'nome != "" && nome != null',
                'created',
                0,
                0,
              )
            } catch (_) {}

            for (var n = 0; n < candidatosNome.length; n++) {
              var candN = candidatosNome[n]
              var candNome = decodeHtmlEntities(cleanStr(candN.getString('nome')))
                .toUpperCase()
                .trim()
              var candRazao = decodeHtmlEntities(cleanStr(candN.getString('razao_social')))
                .toUpperCase()
                .trim()
              if (
                (candNome && candNome === nomeCleanNorm) ||
                (candRazao && candRazao === nomeCleanNorm)
              ) {
                return candN
              }
            }
          }

          // 3. Criação de novo fornecedor caso nenhum coincida
          var colFornecedores = $app.findCollectionByNameOrId('fornecedores')
          var novoFornecedor = new Record(colFornecedores)
          var nomeFinal = nomeClean || cnpjClean
          novoFornecedor.set('nome', nomeFinal)
          novoFornecedor.set('tipo_pessoa', cnpjClean.length === 11 ? 'PF' : 'PJ')
          novoFornecedor.set('cnpj', cnpjClean)
          novoFornecedor.set('razao_social', nomeClean || '')
          novoFornecedor.set('ativo', true)
          novoFornecedor.set('isFornecedor', true)
          novoFornecedor.set('origem_cadastro', 'sistema')
          $app.save(novoFornecedor)
          return novoFornecedor
        } catch (errF) {
          console.error('[nfe_auto_receive] Erro ao obter/criar fornecedor:', errF)
          return null
        }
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

        if (s === 'Boleto Bancario' || s.toUpperCase().indexOf('BOLETO') !== -1) return 'Boleto'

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
          'Cartão de Crédito',
          'Cartão de Débito',
          'Debito Automatico',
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

        return 'Boleto'
      }

      var mapTipoPgto = function (tPag) {
        if (!tPag) return null
        var sugerido = FORMAS_PAGAMENTO_MAP[tPag]
        if (sugerido) {
          return normalizeTipoPgto(sugerido)
        }
        if (tPag === '01') return 'Dinheiro'
        if (tPag === '03') return 'Credito'
        if (tPag === '04') return 'Debito'
        if (tPag === '15') return 'Boleto'
        if (tPag === '16' || tPag === '18') return 'Transferencia'
        if (tPag === '17' || tPag === '19') return 'PIX'
        return null
      }

      var lancamentosCol = $app.findCollectionByNameOrId('lancamentos')
      var recebimentosCol = $app.findCollectionByNameOrId('nfe_recebimentos_automaticos')

      // Gravação no histórico com fail-safe
      var salvarHistorico = function (params) {
        try {
          var rec = new Record(recebimentosCol)
          rec.set('arquivo', cleanStr(params.arquivo) || 'arquivo.xml')
          rec.set('origem', cleanStr(params.origem) || 'automatica')
          rec.set('empresa', cleanStr(params.empresa) || '')
          rec.set('chave_acesso', cleanStr(params.chave_acesso) || '')
          rec.set('resultado', params.resultado)
          rec.set('mensagem', cleanStr(params.mensagem) || '')
          rec.set('lote_id', cleanStr(params.lote_id) || loteId)
          if (params.lancamento_id) {
            rec.set('lancamento_id', params.lancamento_id)
          }
          if (params.numero_nota !== undefined && params.numero_nota !== null) {
            rec.set('numero_nota', cleanStr(params.numero_nota))
          }
          if (params.fornecedor !== undefined && params.fornecedor !== null) {
            rec.set('fornecedor', cleanStr(params.fornecedor))
          }
          if (params.valor !== undefined && params.valor !== null) {
            var vNum = Number(params.valor)
            if (!isNaN(vNum)) {
              rec.set('valor', vNum)
            }
          }
          $app.save(rec)
          return rec.id
        } catch (errHist) {
          console.error('[nfe_auto_receive] Erro ao gravar histórico:', errHist)
          return null
        }
      }

      var results = []

      // 4. Loop de processamento de cada arquivo
      for (var i = 0; i < files.length; i++) {
        var fileObj = files[i] || {}
        var fileName = cleanStr(fileObj.name) || 'arquivo_' + (i + 1) + '.xml'

        if (Date.now() > deadline) {
          var msgDeadline = 'Tempo limite do lote excedido antes de processar este arquivo.'
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: reqEmpresa,
            resultado: 'ignorado',
            mensagem: msgDeadline,
            lote_id: loteId,
          })
          results.push({
            arquivo: fileName,
            resultado: 'ignorado',
            mensagem: msgDeadline,
          })
          continue
        }

        var rawXml = cleanStr(fileObj.content).replace(/^\uFEFF/, '')
        if (!rawXml) {
          var msgVazio = 'Conteúdo do XML vazio ou inválido.'
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: reqEmpresa,
            resultado: 'erro',
            mensagem: msgVazio,
            lote_id: loteId,
          })
          results.push({
            arquivo: fileName,
            resultado: 'erro',
            mensagem: msgVazio,
          })
          continue
        }

        // Localiza tag <infNFe>
        var infNFeOpenPattern = /<(?:[a-zA-Z0-9_-]+:)?infNFe(\s+[^>]*)?>/i
        var openMatch = rawXml.match(infNFeOpenPattern)
        if (!openMatch) {
          // Eventos fiscais (cancelamento, carta de correção etc.) vêm como
          // procEventoNFe/evento sobre a chave da nota original — não geram
          // lançamento; registra como ignorado (informativo).
          if (/<(?:[a-zA-Z0-9_-]+:)?(procEventoNFe|evento|retEvento)[\s>]/i.test(rawXml)) {
            salvarHistorico({
              arquivo: fileName,
              origem: reqOrigem,
              empresa: reqEmpresa,
              resultado: 'ignorado',
              mensagem: 'Evento fiscal sobre NF-e (cancelamento/correção) — não gera lançamento.',
              lote_id: loteId,
            })
            results.push({
              arquivo: fileName,
              resultado: 'ignorado',
              mensagem: 'Evento fiscal sobre NF-e — não gera lançamento.',
            })
            continue
          }
          // resNFe/resEvento = RESUMO distribuído pelo Ambiente Nacional quando
          // o XML completo ainda não está disponível (nota não manifestada).
          // Fica como ignorado e é re-tentado no próximo pull — quando o F360
          // liberar o XML completo (após manifestação), o SIG captura sozinho.
          if (/<(?:[a-zA-Z0-9_-]+:)?(resNFe|resEvento)[\s>]/i.test(rawXml)) {
            salvarHistorico({
              arquivo: fileName,
              origem: reqOrigem,
              empresa: reqEmpresa,
              resultado: 'ignorado',
              mensagem:
                'Resumo de NF-e (resNFe) — XML completo ainda não disponível no F360; manifeste a nota no F360 para liberar. Será re-tentado no próximo pull.',
              lote_id: loteId,
            })
            results.push({
              arquivo: fileName,
              resultado: 'ignorado',
              mensagem: 'Resumo de NF-e (resNFe) — aguardando XML completo.',
            })
            continue
          }
          var raiz = rawXml.replace(/^<\?xml[^>]*\?>/, '').replace(/^\s+/, '')
          var raizTag = raiz.substring(0, 120)
          var msgSemInfNFe =
            'Arquivo não é um XML de NF-e válido (tag infNFe ausente). Raiz: ' + raizTag
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: reqEmpresa,
            resultado: 'erro',
            mensagem: msgSemInfNFe,
            lote_id: loteId,
          })
          results.push({
            arquivo: fileName,
            resultado: 'erro',
            mensagem: msgSemInfNFe,
          })
          continue
        }

        var infNFeOpening = openMatch[0]
        var infNFeClosePattern = /<\/(?:[a-zA-Z0-9_-]+:)?infNFe>/i
        var closeMatch = rawXml.match(infNFeClosePattern)
        if (!closeMatch) {
          var msgTruncado = 'Arquivo com tag de fechamento de infNFe ausente ou truncado.'
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: reqEmpresa,
            resultado: 'erro',
            mensagem: msgTruncado,
            lote_id: loteId,
          })
          results.push({
            arquivo: fileName,
            resultado: 'erro',
            mensagem: msgTruncado,
          })
          continue
        }

        var startIndex = openMatch.index + infNFeOpening.length
        var endIndex = closeMatch.index
        var infNFeContent = rawXml.substring(startIndex, endIndex)

        // Chave de acesso (44 dígitos)
        var chaveAcesso = extractAttribute(infNFeOpening, 'Id') || ''
        if (chaveAcesso.toLowerCase().indexOf('nfe') === 0) {
          chaveAcesso = chaveAcesso.substring(3)
        }
        chaveAcesso = chaveAcesso.replace(/\D/g, '')
        if (chaveAcesso.length > 44) {
          chaveAcesso = chaveAcesso.substring(0, 44)
        }

        // Identificação (<ide>)
        var ideBlock = extractTag(infNFeContent, 'ide') || ''
        var numeroNota = extractTag(ideBlock, 'nNF') || ''
        var dEmi = extractTag(ideBlock, 'dEmi') || extractTag(ideBlock, 'dhEmi') || ''
        var dataEmissaoIso = formatIsoDate(dEmi)

        // Emitente (fornecedor)
        var emitBlock = extractTag(infNFeContent, 'emit') || ''
        var emitenteCnpj = extractTag(emitBlock, 'CNPJ') || extractTag(emitBlock, 'CPF') || ''
        var emitenteNome = decodeHtmlEntities(
          extractTag(emitBlock, 'xNome') || extractTag(emitBlock, 'xFant') || '',
        )

        // Destinatário (filial)
        var destBlock = extractTag(infNFeContent, 'dest') || ''
        var destinatarioCnpj = extractTag(destBlock, 'CNPJ') || extractTag(destBlock, 'CPF') || ''
        var destinatarioNome = extractTag(destBlock, 'xNome') || ''
        var filialInfo = resolveFilial(destinatarioCnpj, destinatarioNome)
        if (!filialInfo || !filialInfo.id) {
          console.error(
            '[nfe_auto_receive] Erro: Falha ao carregar ou resolver filial destinatária ativa para o arquivo ' +
              fileName +
              '.',
          )
          var msgErroFilial =
            'Não foi possível identificar uma filial ativa no sistema para a nota ' +
            (extractTag(infNFeContent, 'nNF') || fileName) +
            '.'
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: reqEmpresa || destinatarioNome || destinatarioCnpj || emitenteNome || '',
            chave_acesso: chaveAcesso,
            resultado: 'erro',
            mensagem: msgErroFilial,
            lote_id: loteId,
            numero_nota: extractTag(infNFeContent, 'nNF') || '',
            fornecedor: emitenteNome || 'Fornecedor XML',
            valor: 0,
          })
          results.push({
            arquivo: fileName,
            resultado: 'erro',
            numero_nota: extractTag(infNFeContent, 'nNF') || '',
            chave_acesso: chaveAcesso,
            mensagem: msgErroFilial,
          })
          continue
        }
        var filialId = filialInfo.id
        var filialLabel = filialInfo.label

        // Empresa identificada a partir do arquivo caso o caller não tenha informado
        var empresaIdentificada =
          reqEmpresa || destinatarioNome || destinatarioCnpj || emitenteNome || ''

        // Valor total (<total><ICMSTot><vNF>...</vNF></ICMSTot></total>)
        var totalBlock = extractTag(infNFeContent, 'total') || ''
        var icmsTotBlock = extractTag(totalBlock, 'ICMSTot') || totalBlock
        var vNFStr = extractTag(icmsTotBlock, 'vNF') || '0'
        var valorTotal = parseFloat(vNFStr.replace(',', '.')) || 0

        // Duplicatas (<cobr><dup>...)
        var cobrBlock = extractTag(infNFeContent, 'cobr') || ''
        var duplicatas = []
        if (cobrBlock) {
          var dupBlocks = extractAllBlocks(cobrBlock, 'dup')
          for (var j = 0; j < dupBlocks.length; j++) {
            var dupContent = dupBlocks[j].content || ''
            var nDup = extractTag(dupContent, 'nDup') || ''
            var dVenc = extractTag(dupContent, 'dVenc') || ''
            var vDupStr = extractTag(dupContent, 'vDup') || '0'
            var vDup = parseFloat(vDupStr.replace(',', '.')) || 0
            duplicatas.push({
              nDup: nDup,
              numero: nDup,
              dVenc: dVenc,
              vencimento: formatIsoDate(dVenc),
              vDup: vDup,
              valor: vDup,
            })
          }
        }

        var fallbackVencimentoIso =
          dataEmissaoIso || formatIsoDate(new Date(Date.now() - 3 * 3600 * 1000).toISOString())
        var vencimentoIso = null
        if (duplicatas.length > 0 && duplicatas[0].vencimento) {
          vencimentoIso = duplicatas[0].vencimento
        } else {
          vencimentoIso = fallbackVencimentoIso
        }

        // Forma de pagamento
        var pagBlock = extractTag(infNFeContent, 'pag') || ''
        var detPagBlock = pagBlock ? extractTag(pagBlock, 'detPag') : null
        if (!detPagBlock && pagBlock) detPagBlock = pagBlock
        var tPag = detPagBlock ? extractTag(detPagBlock, 'tPag') : null
        var tipoPgto = mapTipoPgto(tPag) || 'Boleto'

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
          console.warn('[nfe_auto_receive] conta padrão da filial não resolvida: ' + errCp)
        }

        // Fornecedor
        var fornecedorRec = getOrCreateFornecedor(emitenteCnpj, emitenteNome)
        var fornecedorId = fornecedorRec ? fornecedorRec.id : ''
        var fornecedorNome = fornecedorRec
          ? fornecedorRec.getString('nome') || fornecedorRec.getString('razao_social')
          : emitenteNome || 'Fornecedor XML'

        // Extração rica dos itens de produto (<det>) da NF-e (espelha parser do batch import)
        var detBlocks = extractAllBlocks(infNFeContent, 'det')
        var parsedItens = []
        for (var dIdx = 0; dIdx < detBlocks.length; dIdx++) {
          var detContent = detBlocks[dIdx].content || ''
          var prodBlock = extractTag(detContent, 'prod')
          if (!prodBlock) continue

          var nItem =
            extractAttribute(detBlocks[dIdx].openingAttrs || detBlocks[dIdx].full || '', 'nItem') ||
            String(dIdx + 1)
          var cProd = extractTag(prodBlock, 'cProd') || ''
          var xProd = decodeHtmlEntities(extractTag(prodBlock, 'xProd') || '')
          var ncm = extractTag(prodBlock, 'NCM') || ''
          var qComStr = extractTag(prodBlock, 'qCom') || '0'
          var qCom = parseFloat(qComStr.replace(',', '.')) || 0
          var uCom = extractTag(prodBlock, 'uCom') || ''
          var vUnComStr = extractTag(prodBlock, 'vUnCom') || '0'
          var vUnCom = parseFloat(vUnComStr.replace(',', '.')) || 0
          var vProdStr = extractTag(prodBlock, 'vProd') || '0'
          var vProd = parseFloat(vProdStr.replace(',', '.')) || 0

          var pesoRaw = extractTag(prodBlock, 'pesoL') || extractTag(prodBlock, 'qBCProd') || ''
          var pesoItem = pesoRaw ? parseFloat(pesoRaw.replace(',', '.')) || null : null

          parsedItens.push({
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
          })
        }

        // =====================================================================
        // RATEIO DO vNF SOBRE OS ITENS (Fábio, 11/12/2026)
        //
        // "O que fazemos manualmente é a distribuição proporcional entre os itens
        //  conforme o valor."
        //
        // O XML traz DOIS totais:
        //   vProd (Σ dos itens) — sem frete, seguro, outras despesas; sem desconto
        //   vNF  (total da nota) — com tudo, líquido de desconto
        //
        // Antes eu gravava `vProd` por linha e descartava o `vNF`: a diferença
        // desaparecia. Medido em 15 NFs: 7 divergiam, de −R$ 12,50 a +R$ 60,00.
        // Compra registrada abaixo do pago = custo médio menor que o real.
        //
        // Agora: fator = vNF ÷ Σ vProd, aplicado a cada item. O resíduo de
        // centavo vai para a MAIOR linha (onde menos distorce o $ Unit).
        // Σ das linhas passa a ser exatamente o vNF.
        //
        // A linha continua sendo o item: o frete não vira conta própria.
        // =====================================================================
        var fatorNf = 1
        var diferencaNf = 0
        if (valorTotal > 0 && parsedItens.length > 0) {
          var somaVprod = 0
          for (var sv = 0; sv < parsedItens.length; sv++) {
            somaVprod += Number(parsedItens[sv].vProd || 0)
          }
          if (somaVprod > 0) {
            diferencaNf = Math.round((valorTotal - somaVprod) * 100) / 100
            if (Math.abs(diferencaNf) >= 0.005) {
              fatorNf = valorTotal / somaVprod
            }
          }
        }

        // distribui o alvo entre os itens, devolvendo centavos exatos
        var valoresRateados = []
        if (fatorNf !== 1) {
          var somaArred = 0
          var idxMaior = 0
          var maiorValor = -1
          for (var ri = 0; ri < parsedItens.length; ri++) {
            var vBase = Number(parsedItens[ri].vProd || 0)
            var vFinal = Math.round(vBase * fatorNf * 100) / 100
            valoresRateados.push(vFinal)
            somaArred += vFinal
            if (vFinal > maiorValor) {
              maiorValor = vFinal
              idxMaior = ri
            }
          }
          var residuo = Math.round((valorTotal - somaArred) * 100) / 100
          if (residuo !== 0 && valoresRateados.length > 0) {
            valoresRateados[idxMaior] =
              Math.round((valoresRateados[idxMaior] + residuo) * 100) / 100
          }
        }

        // Resolução item a item via de-para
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
            console.error('[nfe_auto_receive] Erro na resolução de de-para inline:', errDeparaCall)
          }
        }

        // DEDUPLICAÇÃO DETERMINÍSTICA: chave_acesso depois documento + favorecido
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
            // Normaliza o número da nota (zeros à esquerda variam entre fontes:
            // F360 grava 000012277, XML grava 12277 — incidente ECCOPEC 18/10).
            // Compara por dígitos: strip de zeros + padding com zeros à esquerda.
            var docNorm = String(numeroNota).replace(/\D/g, '').replace(/^0+/, '') || '0'
            var docPad = String(numeroNota).replace(/\D/g, '').padStart(9, '0')
            var porDoc = []
            try {
              porDoc = $app.findRecordsByFilter(
                'lancamentos',
                'documento = {:doc} && favorecido = {:fav}',
                'created',
                1,
                0,
                { doc: numeroNota, fav: fornecedorId },
              )
            } catch (errDoc0) {
              porDoc = []
            }
            if (porDoc && porDoc.length > 0) {
              lancamentoExistente = porDoc[0]
            } else {
              // Varredura por favorecido, dedupe por documento normalizado.
              //
              // FIX 11/12/2026 (Fábio) — O FILTRO `ativo = true` ERA O DEFEITO:
              // a nota APROVADA vira `ativo = false` (ela sai do diário ao gerar
              // a movimentação de estoque). A checagem não a encontrava, e o pull
              // das 8h recriava a nota como rascunho todos os dias — cada ciclo
              // deixava uma geração morta inativa.
              // Medido: 42 linhas inativas de NF-e, TODAS nascidas no cron das
              // 11:00 UTC, 19 delas da Ambev.
              //
              // Agora olha a NOTA, não a linha viva: sem filtro de `ativo`.
              // Também sobe de 200 para 2000 candidatos (o fornecedor grande
              // passa de 200 notas e a nota antiga ficava fora da varredura).
              var candsDoc = []
              try {
                candsDoc = $app.findRecordsByFilter(
                  'lancamentos',
                  'favorecido = {:fav}',
                  '-created',
                  2000,
                  0,
                  { fav: fornecedorId },
                )
              } catch (errDoc1) {
                candsDoc = []
              }
              for (var cd = 0; cd < candsDoc.length; cd++) {
                var docCand = String(candsDoc[cd].getString('documento') || '').replace(/\D/g, '')
                var docCandNorm = docCand.replace(/^0+/, '') || '0'
                var docCandPad = docCand.padStart(9, '0')
                if (docCandNorm === docNorm || docCandPad === docPad) {
                  lancamentoExistente = candsDoc[cd]
                  break
                }
              }
            }
          }
        } catch (errBusca) {
          console.error('[nfe_auto_receive] Erro ao checar duplicata:', errBusca)
        }

        if (lancamentoExistente) {
          var numNotaAviso = numeroNota || chaveAcesso || 'S/N'
          var msgDuplicado =
            'Nota ' +
            numNotaAviso +
            ' já existe no sistema (' +
            fornecedorNome +
            ' - ' +
            formatCurrency(valorTotal) +
            '). Lançamento atual mantido intacto.'

          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: empresaIdentificada,
            chave_acesso: chaveAcesso,
            resultado: 'duplicado',
            mensagem: msgDuplicado,
            lancamento_id: lancamentoExistente.id,
            lote_id: loteId,
            numero_nota: numeroNota,
            fornecedor: fornecedorNome,
            valor: valorTotal,
          })

          results.push({
            arquivo: fileName,
            resultado: 'duplicado',
            numero_nota: numeroNota,
            chave_acesso: chaveAcesso,
            fornecedor: fornecedorNome,
            valor: valorTotal,
            lancamento_id: lancamentoExistente.id,
            mensagem: msgDuplicado,
          })
          continue
        }

        // Criação dos lançamentos rascunho com aguardando_aprovacao = true
        // Lote único por nota: cada nota fiscal importada recebe seu próprio lote_id
        var notaSufixo =
          (numeroNota
            ? 'nf_' + numeroNota
            : chaveAcesso
              ? 'ch_' + chaveAcesso.slice(-8)
              : 'doc_' + Math.random().toString(36).substring(2, 6)) +
          (fornecedorId ? '_fav_' + fornecedorId : '')
        var invoiceLoteId =
          'auto_rec_' +
          Date.now() +
          '_' +
          Math.random().toString(36).substring(2, 7) +
          '_' +
          notaSufixo

        var dataLancDb =
          formatDbDate(dataEmissaoIso) ||
          formatDbDate(new Date(Date.now() - 3 * 3600 * 1000).toISOString())
        var numDuplicatas = duplicatas.length

        // Soma dos valores das duplicatas para rateio proporcional idêntico ao batch import
        var sumDuplicataValores = 0
        if (numDuplicatas > 1) {
          for (var sd = 0; sd < numDuplicatas; sd++) {
            sumDuplicataValores +=
              Number(
                duplicatas[sd].valor !== undefined ? duplicatas[sd].valor : duplicatas[sd].vDup,
              ) || 0
          }
        }

        var createdRecordIds = []
        var saveFailed = false
        var saveErrorMessage = ''
        var firstCreatedId = ''
        var primeVencimentoRetorno =
          numDuplicatas > 0 && duplicatas[0].vencimento ? duplicatas[0].vencimento : vencimentoIso

        try {
          if (parsedItens.length === 0) {
            // FALLBACK PRESERVADO: nota sem itens legíveis no bloco <det>
            // Gera lançamento-resumo único com valor total da nota
            var singleVencDb = formatDbDate(vencimentoIso) || dataLancDb
            var resumoRec = new Record(lancamentosCol)
            resumoRec.set('tipo', 'Debito')
            resumoRec.set('natureza', 'Debito')
            resumoRec.set('data', dataLancDb)
            resumoRec.set('vencimento', singleVencDb)
            resumoRec.set('data_competencia', dataLancDb)
            resumoRec.set('valor', valorTotal)
            resumoRec.set('favorecido', fornecedorId)
            resumoRec.set('filial', filialId)
            resumoRec.set('destino', filialLabel)
            resumoRec.set('documento', numeroNota)
            resumoRec.set('chave_acesso', chaveAcesso)
            resumoRec.set(
              'descricao',
              'NF-e ' + (numeroNota ? '#' + numeroNota + ' ' : '') + fornecedorNome,
            )
            if (tipoPgto) {
              resumoRec.set('tipo_pgto', tipoPgto)
            }
            if (contaPadraoNota) {
              resumoRec.set('conta_pagamento', contaPadraoNota)
            }
            resumoRec.set('aguardando_aprovacao', true)
            resumoRec.set('origem_importacao', 'importacao-automatica-nfe')
            resumoRec.set('lote_id', invoiceLoteId)
            resumoRec.set('tipo_mov', 'Nao Gera XML')
            resumoRec.set('validado', false)
            resumoRec.set('liquidado', false)
            resumoRec.set('conciliado', false)
            resumoRec.set('ativo', true)
            resumoRec.set('qtd', 0)
            if (fallbackContaId) {
              resumoRec.set('conta', fallbackContaId)
            }
            if (numDuplicatas > 1) {
              resumoRec.set('recorrencia', 'Mais de uma vez')
              resumoRec.set('num_parcelas', numDuplicatas)
              resumoRec.set('parcela_atual', 1)
            } else {
              // Um vencimento so = nao e recorrencia (14/11/2026).
              // Antes ficava em branco; a tela entao inventava parcelas ao abrir.
              resumoRec.set('recorrencia', 'Nao se repete')
              resumoRec.set('num_parcelas', 0)
              resumoRec.set('parcela_atual', 0)
            }

            $app.save(resumoRec)
            createdRecordIds.push(resumoRec.id)
            firstCreatedId = resumoRec.id
          } else {
            // FLUXO CANÔNICO POR ITEM (espelhado do nfe_batch_import)
            for (var itIndex = 0; itIndex < parsedItens.length; itIndex++) {
              var item = parsedItens[itIndex]
              var itemConta = deparaResolvedMap[itIndex] || fallbackContaId || null
              var itemSku = deparaSkuResolvedMap[itIndex] || null
              var itemUnidadeId = resolveUnidadeMedida(item.uCom || item.unidade)
              var itemXProd = item.xProd || item.descricao || ''
              var itemDescricaoVisivel =
                itemXProd || 'Item ' + (item.nItem || item.numero_item || itIndex + 1)
              // VALOR DA LINHA = vProd RATEADO PELO vNF (Fábio, 11/12/2026).
              // Fora do fluxo de rateio (fator 1), é o próprio vProd.
              var itemVprodOriginal =
                Number(item.vProd !== undefined ? item.vProd : item.valor_total) || 0
              var itemValorTotal =
                fatorNf !== 1 && valoresRateados[itIndex] !== undefined
                  ? valoresRateados[itIndex]
                  : itemVprodOriginal
              // QTD FIXA EM 1 (Fábio, 14/11/2026). O campo `qtd` não tem mais
              // função no lançamento: a grandeza da linha vive em `peso_total`
              // (o "Qtd/Peso" da tela), igual à legenda QTD do Mogo. Manter `qtd`
              // em 1 evita o risco de um "12" acidental inflar o custo médio.
              var itemQtd = 1
              // A GRANDEZA vai para peso_total: qCom é a quantidade do XML na
              // unidade de compra (uCom) — litros, unidades, caixas, kg.
              var itemGrandeza =
                item.qCom !== undefined && item.qCom !== null
                  ? Number(item.qCom)
                  : Number(item.quantidade || 0)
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
                qCom: itemGrandeza,
                pesoL: itemPeso,
                fatorDepara: fatorDeparaItem ? fatorDeparaItem.fator : 0,
                direcaoDepara: fatorDeparaItem ? fatorDeparaItem.direcao : '',
              })
              itemUnidadeId = decisaoUn.sigla ? resolveUnidadeMedida(decisaoUn.sigla) : null

              var buildItemBaseRecord = function () {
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
                // FIX 11/11/2026: guardar o CÓDIGO DO FORNECEDOR (cProd do XML).
                // É a chave que o de-para usa na PRIORIDADE 1 (codigo_xml × cProd);
                // sem ele gravado, o de-para só conseguia casar por descrição e
                // falhava em nomes como "Queijo Mussarela 3KG" × SKU "Muçarela MP".
                var itemCodigoXml = item.cProd || item.codigo_produto || ''
                if (itemCodigoXml) {
                  rec.set('codigo_xml', String(itemCodigoXml).slice(0, 60))
                }
                rec.set('qtd', itemQtd)
                if (itemUnidadeId) {
                  rec.set('unidade_medida', itemUnidadeId)
                }
                if (itemVUnCom > 0) {
                  rec.set('valor_unit', itemVUnCom)
                }
                // GRANDEZA -> peso_total (Fábio, 14/11/2026).
                // Ordem: `pesoL` do XML quando existir (peso real em kg); senão a
                // QUANTIDADE da nota (qCom) na unidade de compra — que é a legenda
                // QTD do Mogo e o que o usuário preenche à mão quando edita um XML.
                // Antes disto, sem `pesoL`, o campo ficava vazio e o motor caía em
                // `qtd` — que agora é sempre 1.
                // Onda 1: a grandeza vem da decisão acima (unidade de contagem do item)
                var grandezaFinal = decisaoUn.qtd > 0 ? decisaoUn.qtd : 0
                if (grandezaFinal > 0) {
                  // O `peso_total` guarda a quantidade em UNIDADES de compra
                  // (é o Qtd/Peso da tela, opção A). O $ Unit tem de ser por
                  // unidade de CONSUMO (kg), então divide a grandeza pelo FCCE:
                  //   Ovo: 120 un × 0,045 = 5,400 kg → 53,80 / 5,400 = R$ 9,96
                  // Antes dividia por 120 e gravava R$ 0,45 — 22× menor.
                  var fcceItem = 0
                  try {
                    if (itemSku) {
                      var skuFcce = $app.findRecordById('skus', String(itemSku))
                      fcceItem = Number(
                        (skuFcce.get
                          ? skuFcce.get('fator_conversao_compra')
                          : skuFcce.fator_conversao_compra) || 0,
                      )
                    }
                  } catch (errFcce) {
                    fcceItem = 0
                  }
                  rec.set('peso_total', grandezaFinal)

                  // SÓ CONVERTE QUANDO A LINHA ESTÁ EM UNIDADE DE COMPRA
                  // (Fábio, 16/11/2026).
                  //
                  // O XML traz a unidade de compra em `uCom`. Se ela é igual à
                  // unidade de CONSUMO do item, não há o que converter:
                  //   Embalagem 1500ml: uCom=Unid, consumo=Unid -> NÃO converte
                  //   Pote PVC:         uCom=CX,   consumo=Unid -> converte (x144)
                  // Antes eu convertia sempre e isso estragaria os itens cuja
                  // linha já vem em consumo.
                  // FCCE É TEXTO — NÃO CONVERTE NADA (Fábio, 17/11/2026).
                  // Nenhuma unidade de consumo é lida aqui: a grandeza do XML é
                  // gravada como está e o custo é `valor ÷ grandeza`. Ponto.
                  void fcceItem

                  // ETAPA 2 (Fábio, 17/11/2026): O FCCE NÃO ENTRA NO CUSTO.
                  //
                  // O custo é sempre `valor ÷ peso_total`. O bloco acima que
                  // lia `fcceItem` e `unidConsumoItem` fica só como legenda
                  // (Etapa 3) e não participa desta conta.
                  //
                  // Antes: Pote PVC (1 CX x R$ 90,10, FCCE 144) gravava
                  // R$ 0,63 corretamente, mas Esccarola/Alecrim/Paris gravavam
                  // o valor da unidade de compra e o Kardex inflava.
                  var calcKg = Math.round((itemValorTotal / grandezaFinal) * 100) / 100
                  if (calcKg) rec.set('valor_peso_kg', calcKg)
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
                // valor_produto = vProd do XML; acrescimo_nf = a parte do
                // (vNF − Σ vProd) que coube a esta linha. Assim qualquer um
                // consegue provar depois: valor = valor_produto + acrescimo_nf
                // e Σ valor == vNF.
                if (itemVprodOriginal > 0) {
                  rec.set('valor_produto', itemVprodOriginal)
                }
                var acrescimoLinha = Math.round((itemValorTotal - itemVprodOriginal) * 100) / 100
                if (acrescimoLinha !== 0) {
                  rec.set('acrescimo_nf', acrescimoLinha)
                }
                rec.set('aguardando_aprovacao', true)
                rec.set('origem_importacao', 'importacao-automatica-nfe')
                rec.set('lote_id', invoiceLoteId)
                rec.set('tipo_mov', 'Nao Gera XML')
                rec.set('validado', false)
                rec.set('liquidado', false)
                rec.set('conciliado', false)
                rec.set('ativo', true)
                return rec
              }

              if (numDuplicatas > 1) {
                // Parcelamento proporcional por duplicata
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

                  var recParcela = buildItemBaseRecord()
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
                  numDuplicatas === 1 && duplicatas[0].vencimento
                    ? duplicatas[0].vencimento
                    : vencimentoIso
                var singleVencDb = formatDbDate(singleVencIso) || dataLancDb

                var singleRec = buildItemBaseRecord()
                singleRec.set('valor', itemValorTotal)
                singleRec.set('vencimento', singleVencDb)
                // NAO E RECORRENCIA (corrigido 14/11/2026). Este e o caminho da
                // nota SEM duplicata: ela tem UM vencimento e pronto. Marcar
                // 'Mais de uma vez' com num_parcelas=1 fazia a tela abrir o
                // rascunho com "Parcelas (6)" e 6 linhas fabricadas a partir de
                // um pagamento que nao existe (caso NF 231140 da Ambev).
                // 'Nao se repete' = um vencimento, nenhuma parcela.
                singleRec.set('recorrencia', 'Nao se repete')
                singleRec.set('num_parcelas', 0)
                singleRec.set('parcela_atual', 0)

                $app.save(singleRec)
                createdRecordIds.push(singleRec.id)
                if (!firstCreatedId) firstCreatedId = singleRec.id
              }
            }
          }
        } catch (errSaveAll) {
          saveFailed = true
          saveErrorMessage =
            'Falha ao gravar lançamento: ' +
            (errSaveAll && errSaveAll.message ? errSaveAll.message : 'Erro interno')
          console.error('[nfe_auto_receive] Erro ao gravar lote de itens da NF:', errSaveAll)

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
          salvarHistorico({
            arquivo: fileName,
            origem: reqOrigem,
            empresa: empresaIdentificada,
            chave_acesso: chaveAcesso,
            resultado: 'erro',
            mensagem: saveErrorMessage,
            lote_id: loteId,
            numero_nota: numeroNota,
            fornecedor: fornecedorNome,
            valor: valorTotal,
          })

          results.push({
            arquivo: fileName,
            resultado: 'erro',
            numero_nota: numeroNota,
            chave_acesso: chaveAcesso,
            mensagem: saveErrorMessage,
          })
          continue
        }

        var msgCriado =
          'Nota ' +
          (numeroNota || 'S/N') +
          ' recebida e criada com sucesso (' +
          (parsedItens.length > 0 ? parsedItens.length + ' itens' : 'resumo') +
          (numDuplicatas > 1 ? ', ' + numDuplicatas + ' parcelas' : '') +
          ') na fila de conferência.'

        salvarHistorico({
          arquivo: fileName,
          origem: reqOrigem,
          empresa: empresaIdentificada,
          chave_acesso: chaveAcesso,
          resultado: 'criado',
          mensagem: msgCriado,
          lancamento_id: firstCreatedId,
          lote_id: invoiceLoteId,
          numero_nota: numeroNota,
          fornecedor: fornecedorNome,
          valor: valorTotal,
        })

        results.push({
          arquivo: fileName,
          resultado: 'criado',
          lancamento_id: firstCreatedId,
          numero_nota: numeroNota,
          chave_acesso: chaveAcesso,
          fornecedor: fornecedorNome,
          valor: valorTotal,
          data_emissao: dataEmissaoIso,
          vencimento: primeVencimentoRetorno,
          filial: filialLabel,
          mensagem: msgCriado,
        })
      }

      // 5. Totalizador e resposta
      var summary = {
        total: files.length,
        criados: 0,
        duplicados: 0,
        erros: 0,
        ignorados: 0,
      }

      for (var r = 0; r < results.length; r++) {
        var res = results[r].resultado
        if (res === 'criado') summary.criados++
        else if (res === 'duplicado') summary.duplicados++
        else if (res === 'ignorado') summary.ignorados++
        else summary.erros++
      }

      return e.json(200, {
        success: true,
        lote_id: loteId,
        summary: summary,
        resultados: results,
      })
    } catch (errGeral) {
      console.error('[nfe_auto_receive] Erro inesperado na requisição:', errGeral)
      return e.json(500, {
        success: false,
        mensagem: 'Erro interno ao processar recebimento automático de NF-e.',
      })
    }
  },
  // Sem $apis.requireAuth: autorização direta via token do segredo NFE_AUTO_RECEIVE_TOKEN
)
