// Server-side route: POST /backend/v1/depara/pendentes
//
// CAIXA DE ENTRADA DO DE-PARA (11/11/2026)
//
// PROBLEMA: a tela /de-para existente é um CRUD — você precisa SABER o que
// digitar para criar um vínculo. Mas o que falta não é digitar: é descobrir
// QUAIS itens estão chegando sem vínculo. Medição na base:
//   237 de 384 linhas de NF-e vinham sem sku; 231 itens distintos;
//   36 fornecedores; depara_itens tinha 46 registros de UM só fornecedor.
//
// Esta rota devolve o INVERSO do CRUD: agrupa os itens que chegaram nas notas
// e ainda não têm de-para, com contagem, valor e uma SUGESTÃO automática.
// A tela vira uma fila de trabalho: ver, aceitar sugestão, vincular.
//
// Body: { fornecedor?: string, limite?: number }
//
// v2.2 (12/12/2026) — A CONTA VISÍVEL.
// A tela precisa mostrar "1 CX x 15 = 15 UN" em vez de só o número 15, e pedir
// decisão quando a nota discorda do cadastro. Para isso a rota devolve a
// unidade de compra LEGÍVEL (sigla, não o id da relação), a quantidade
// declarada em cada lado e o de-para que já existe para o par.

routerAdd(
  'POST',
  '/backend/v1/depara/pendentes',
  (e) => {
    var auth = e.requestInfo().auth
    if (!auth) {
      return e.json(401, { message: 'Não autenticado.' })
    }

    var body = e.requestInfo().body || {}
    var filtroFornecedor = String(body.fornecedor || '').trim()
    var limite = Math.min(Math.max(Number(body.limite) || 500, 1), 2000)

    // ---- SIGLA DA UNIDADE ----
    // `lancamentos.unidade_medida` é uma RELAÇÃO para unidades_medida.
    // Devolver o id cru na tela ("abc123...") não diz nada a ninguém: aqui o
    // id vira sigla (CX, UN, KG).
    var unidadeSiglaPorId = {}
    function siglaUnidade(id) {
      if (!id) return ''
      if (unidadeSiglaPorId[id] !== undefined) return unidadeSiglaPorId[id]
      var sigla = ''
      try {
        var u = $app.findRecordById('unidades_medida', id)
        if (u) {
          sigla = String(u.getString('sigla') || '').trim()
          if (!sigla) sigla = String(u.getString('nome') || '').trim()
        }
      } catch (_) {
        sigla = ''
      }
      unidadeSiglaPorId[id] = sigla
      return sigla
    }

    // ---- 1. Carrega as linhas de item de NF-e que chegaram sem sku ----
    var filtro =
      "origem_importacao = 'importacao-automatica-nfe' && qtd > 0 && (sku = '' || sku = null)"
    var bind = {}
    if (filtroFornecedor) {
      filtro += ' && favorecido = {:fav}'
      bind.fav = filtroFornecedor
    }

    var linhas = []
    try {
      linhas = $app.findRecordsByFilter('lancamentos', filtro, '-data', limite, 0, bind) || []
    } catch (errL) {
      console.error('[depara_pendentes] erro ao listar linhas:', errL)
      return e.json(500, { message: 'Não foi possível listar os itens pendentes.' })
    }

    // ---- 2. Cache de nomes de fornecedor ----
    var fornCache = {}
    function nomeFornecedor(id) {
      if (!id) return '(sem fornecedor)'
      if (fornCache[id] !== undefined) return fornCache[id]
      var nome = ''
      try {
        var f = $app.findRecordById('fornecedores', id)
        nome = f ? String(f.getString('nome') || '') : ''
      } catch (_) {
        nome = ''
      }
      fornCache[id] = nome || '(fornecedor removido)'
      return fornCache[id]
    }

    // ---- 3. Agrupa por (fornecedor + código + descrição) ----
    var grupos = {}
    var ordem = []
    var totalValor = 0

    for (var i = 0; i < linhas.length; i++) {
      var r = linhas[i]
      var fornId = String(r.getString('favorecido') || '')
      var cod = String(r.getString('codigo_xml') || '').trim()
      var desc = String(r.getString('descricao_xml') || r.getString('descricao') || '').trim()
      // Chave: código quando existir (única por fornecedor); senão a descrição normalizada.
      var chave = fornId + '|' + (cod ? 'C:' + cod : 'D:' + desc.toLowerCase().replace(/\s+/g, ' '))

      if (!grupos[chave]) {
        grupos[chave] = {
          chave: chave,
          fornecedor: fornId,
          fornecedor_nome: nomeFornecedor(fornId),
          codigo_xml: cod,
          descricao_xml: desc,
          ocorrencias: 0,
          valor_total: 0,
          qtd_total: 0,
          ultima_data: '',
          unidades: {},
          lancamento_exemplo: '',
          // Declaração da nota sobre unidade e fator (migration 0495).
          // `fator_sugerido` 0 significa "a nota não declarou" — e a tela NÃO
          // inventa 1 no lugar.
          fator_sugerido: 0,
          direcao_sugerida: '',
          unidade_estoque: '',
          unidade_compra: '',
          quantidade_compra: 0,
          quantidade_tributavel: 0,
        }
        ordem.push(chave)
      }

      var g = grupos[chave]
      g.ocorrencias++
      var v = Number(r.get('valor') || 0)
      g.valor_total += v
      totalValor += v
      g.qtd_total += Number(r.get('qtd') || 0)

      var d = String(r.getString('data') || '').slice(0, 10)
      if (d > g.ultima_data) g.ultima_data = d

      // AQUI ESTAVA UM BUG: `getString('unidade_medida')` devolve o ID da
      // relação, e a tela exibia esse id como se fosse a unidade.
      var uniId = String(r.getString('unidade_medida') || '').trim()
      var uniSigla = siglaUnidade(uniId)
      if (uniSigla) g.unidades[uniSigla] = true

      // FATOR QUE A NOTA DECLAROU (migration 0495).
      // A linha guarda uTrib/qTrib desde 12/12/2026. Repassamos o que existe:
      // a linha mais recente manda e um valor ausente nunca apaga o anterior.
      var fatorLinha = Number(r.get('fator_nota') || 0)
      if (fatorLinha > 0) {
        g.fator_sugerido = fatorLinha
        g.direcao_sugerida =
          String(r.getString('direcao_nota') || '') === 'dividir' ? 'dividir' : 'multiplicar'
      }

      var unTribLinha = String(r.getString('unidade_tributavel') || '').trim()
      if (unTribLinha) g.unidade_estoque = unTribLinha

      // A CONTA PRECISA DOS DOIS LADOS.
      // `qtd` é sempre 1 no lançamento (decisão do Fábio, 14/11/2026: a
      // grandeza fica em peso_total). Então a quantidade de COMPRA vem de
      // peso_total e a TRIBUTÁVEL do campo novo. Sem isso não há como
      // escrever "1 CX x 15 = 15 UN".
      var qtdCompra = Number(r.get('peso_total') || 0)
      if (qtdCompra <= 0) qtdCompra = Number(r.get('qtd') || 0)
      if (qtdCompra > 0) g.quantidade_compra = qtdCompra
      if (g.quantidade_tributavel <= 0) {
        g.quantidade_tributavel = Number(r.get('quantidade_tributavel') || 0)
      }

      if (!g.unidade_compra && uniSigla) g.unidade_compra = uniSigla

      if (!g.lancamento_exemplo) g.lancamento_exemplo = r.id
    }

    // ---- 4. ÍNDICES DO HISTÓRICO JÁ APROVADO (as 3 camadas seguras) ----

    function normalizar(t) {
      return String(t || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    var STOP = {
      de: 1,
      da: 1,
      do: 1,
      com: 1,
      sem: 1,
      e: 1,
      kg: 1,
      g: 1,
      lt: 1,
      l: 1,
      un: 1,
      pct: 1,
      cx: 1,
      pcte: 1,
      pacote: 1,
      fardo: 1,
      tipo: 1,
      ref: 1,
      fina: 1,
    }

    function palavras(t) {
      var arr = normalizar(t).split(' ')
      var out = []
      for (var p = 0; p < arr.length; p++) {
        var w = arr[p]
        if (!w || w.length < 3) continue
        if (STOP[w]) continue
        out.push(w)
      }
      return out
    }

    // POR QUE ISTO SUBSTITUI O CASAMENTO ANTIGO:
    // o hook comparava string inteira e palavras soltas. Medido em 10/12/2026:
    // 329 de 441 itens chegavam SEM sugestão, e o casamento por palavra dava
    // erro grosseiro ("BACON SUINO..." -> SKU "Esponja", score 1,00).
    //
    // A 4ª camada (codigo_xml == skus.codigo) foi DESCARTADA pelo dono com
    // razão aritmética: `codigo_xml` é a chave de acesso da NF-e, 44 algarismos;
    // o código do item no Plano Gerencial tem 7. Nunca coincide por definição.
    //
    // CAMADAS QUE FICAM — todas provadas pelo próprio histórico, sem adivinhar:
    //   1) fornecedor + codigo_xml já resolvido em depara_itens ativo  -> certo
    //   2) fornecedor + codigo_xml já vinculado em lançamento anterior -> certo
    //   3) fornecedor + descrição normalizada idêntica já resolvida     -> forte

    // Nome E unidade de consumo do SKU.
    //
    // A unidade do SKU é a rede de segurança do de-para antigo: os registros
    // criados antes da migration 0493 não têm `unidade_estoque`, e sem isso a
    // conta do cadastro sai como "1 CX × 12 = 12 ?" — a "Unid não identificada"
    // que aparecia na tela. O SKU sempre soube a unidade de consumo dele.
    var skuNomePorId = {}
    var skuUnidadeConsumoPorId = {}
    try {
      var todosSkus = $app.findRecordsByFilter('skus', '', 'item', 2000, 0)
      for (var ts = 0; ts < todosSkus.length; ts++) {
        var skuIdTmp = todosSkus[ts].id
        skuNomePorId[skuIdTmp] = String(todosSkus[ts].getString('item') || '')
        var uCons = String(todosSkus[ts].getString('unidade_consumo') || '').trim()
        if (!uCons) uCons = String(todosSkus[ts].getString('unidade_contagem') || '').trim()
        if (!uCons) uCons = String(todosSkus[ts].getString('unidade_compra') || '').trim()
        skuUnidadeConsumoPorId[skuIdTmp] = uCons
      }
    } catch (_) {}

    var depPorFornCod = {}
    var depPorFornDesc = {}
    // O de-para JÁ EXISTENTE para o par fornecedor + código. A tela usa isso
    // para mostrar a conta do cadastro e comparar com a da nota (v2.2).
    var depDetalhePorFornCod = {}
    try {
      var deps = $app.findRecordsByFilter('depara_itens', 'ativo = true', '', 3000, 0)
      for (var di = 0; di < deps.length; di++) {
        var dForn = String(deps[di].getString('fornecedor') || '')
        var dSku = String(deps[di].getString('sku') || '')
        if (!dForn || !dSku) continue
        var dCod = String(deps[di].getString('codigo_xml') || '').trim()
        var dDesc = normalizar(deps[di].getString('descricao_xml') || '')
        if (dCod) depPorFornCod[dForn + '|' + dCod] = dSku
        if (dDesc) depPorFornDesc[dForn + '|' + dDesc] = dSku
        if (dCod) {
          var depUnidEstoque = String(deps[di].getString('unidade_estoque') || '').trim()
          // De-para anterior à 0493 não tem unidade de estoque gravada.
          // Usa a unidade de consumo do SKU — que é o destino real da
          // conversão — em vez de deixar a conta sair com "?".
          var depUnidadeInferida = ''
          if (!depUnidEstoque) {
            depUnidadeInferida = skuUnidadeConsumoPorId[dSku] || ''
            depUnidEstoque = depUnidadeInferida
          }
          depDetalhePorFornCod[dForn + '|' + dCod] = {
            id: deps[di].id,
            fator: Number(deps[di].get('fator_conversao') || 0),
            direcao: String(deps[di].getString('direcao') || 'multiplicar'),
            unidade_xml: String(deps[di].getString('unidade_xml') || ''),
            unidade_estoque: depUnidEstoque,
            unidade_inferida: depUnidadeInferida,
            fator_origem: String(deps[di].getString('fator_origem') || ''),
          }
        }
      }
    } catch (errDep) {
      console.error('[depara_pendentes] erro ao indexar depara_itens:', errDep)
    }

    // histórico: linhas de NF-e que JÁ receberam sku por qualquer caminho
    var histPorFornCod = {}
    var histPorFornDesc = {}
    try {
      var hist = $app.findRecordsByFilter(
        'lancamentos',
        "origem_importacao = 'importacao-automatica-nfe' && sku != ''",
        '',
        6000,
        0,
      )
      for (var hi = 0; hi < hist.length; hi++) {
        var hForn = String(hist[hi].getString('favorecido') || '')
        var hSku = String(hist[hi].getString('sku') || '')
        if (!hForn || !hSku) continue
        var hCod = String(hist[hi].getString('codigo_xml') || '').trim()
        var hDesc = normalizar(
          hist[hi].getString('descricao_xml') || hist[hi].getString('descricao') || '',
        )
        var kCod = hForn + '|' + hCod
        var kDesc = hForn + '|' + hDesc
        if (hCod) {
          if (!histPorFornCod[kCod]) histPorFornCod[kCod] = { sku: hSku, n: 0 }
          histPorFornCod[kCod].n++
        }
        if (hDesc) {
          if (!histPorFornDesc[kDesc]) histPorFornDesc[kDesc] = { sku: hSku, n: 0 }
          histPorFornDesc[kDesc].n++
        }
      }
    } catch (errHist) {
      console.error('[depara_pendentes] erro ao indexar histórico:', errHist)
    }

    var itensGrupo = []
    for (var o = 0; o < ordem.length; o++) {
      var gg = grupos[ordem[o]]
      var sugestao = null
      var sugestaoConfianca = ''

      var descNorm = normalizar(gg.descricao_xml)

      // CAMADA 1 — mesmo fornecedor + mesmo código, já resolvido em de-para ativo.
      if (!sugestao && gg.codigo_xml) {
        var k1 = gg.fornecedor + '|' + gg.codigo_xml
        if (depPorFornCod[k1]) {
          sugestao = {
            id: depPorFornCod[k1],
            item: skuNomePorId[depPorFornCod[k1]] || '',
            codigo: '',
          }
          sugestaoConfianca = 'depara_codigo'
        }
      }

      // CAMADA 2 — mesmo fornecedor + mesmo código, já vinculado em lançamento anterior.
      // Só sugere quando o histórico aponta UM único SKU para esse código; se já
      // recebeu SKUs diferentes, o fornecedor mudou o item e adivinhar seria erro.
      if (!sugestao && gg.codigo_xml) {
        var k2 = gg.fornecedor + '|' + gg.codigo_xml
        var h2 = histPorFornCod[k2]
        if (h2) {
          var conflito2 = histPorFornDesc[gg.fornecedor + '|' + descNorm]
          if (!conflito2 || conflito2.sku === h2.sku) {
            sugestao = { id: h2.sku, item: skuNomePorId[h2.sku] || '', codigo: '' }
            sugestaoConfianca = 'historico_codigo'
          }
        }
      }

      // CAMADA 3 — mesma descrição normalizada, já resolvida (de-para ou histórico).
      if (!sugestao && descNorm) {
        var k3 = gg.fornecedor + '|' + descNorm
        if (depPorFornDesc[k3]) {
          sugestao = {
            id: depPorFornDesc[k3],
            item: skuNomePorId[depPorFornDesc[k3]] || '',
            codigo: '',
          }
          sugestaoConfianca = 'depara_descricao'
        } else if (histPorFornDesc[k3]) {
          sugestao = {
            id: histPorFornDesc[k3].sku,
            item: skuNomePorId[histPorFornDesc[k3].sku] || '',
            codigo: '',
          }
          sugestaoConfianca = 'historico_descricao'
        }
      }

      // SEM sugestão é resultado legítimo: melhor silêncio que chute.
      // (a tela marca e você vincula à mão — é o que já faz hoje)

      var unidades = []
      for (var u in gg.unidades) unidades.push(u)

      // O de-para que já existe para o par, para a tela comparar com a nota.
      var depExistente = null
      if (gg.codigo_xml) {
        depExistente = depDetalhePorFornCod[gg.fornecedor + '|' + gg.codigo_xml] || null
      }

      itensGrupo.push({
        chave: gg.chave,
        fornecedor: gg.fornecedor,
        fornecedor_nome: gg.fornecedor_nome,
        codigo_xml: gg.codigo_xml,
        descricao_xml: gg.descricao_xml,
        ocorrencias: gg.ocorrencias,
        valor_total: Math.round(gg.valor_total * 100) / 100,
        qtd_total: Math.round(gg.qtd_total * 1000) / 1000,
        ultima_data: gg.ultima_data,
        unidades: unidades,
        lancamento_exemplo: gg.lancamento_exemplo,
        sugestao_sku_id: sugestao ? sugestao.id : '',
        sugestao_sku_nome: sugestao ? sugestao.item : '',
        sugestao_confianca: sugestaoConfianca,
        // O que a NOTA declarou (migration 0495). A tela usa isto para gravar
        // o fator certo no vínculo. 0 = a nota não declarou, e aí a tela NÃO
        // manda fator nenhum — nunca inventa 1.
        fator_sugerido: gg.fator_sugerido || 0,
        direcao_sugerida: gg.direcao_sugerida || '',
        unidade_estoque: gg.unidade_estoque || '',
        unidade_compra: gg.unidade_compra || '',
        quantidade_compra: Math.round(gg.quantidade_compra * 10000) / 10000,
        quantidade_tributavel: Math.round(gg.quantidade_tributavel * 10000) / 10000,
        // De-para já cadastrado para este par (null quando não há).
        depara_existente: depExistente,
      })
    }

    // Mais caros e mais frequentes primeiro: é a fila de trabalho.
    itensGrupo.sort(function (x, y) {
      if (y.valor_total !== x.valor_total) return y.valor_total - x.valor_total
      return y.ocorrencias - x.ocorrencias
    })

    var resumoForn = {}
    for (var q = 0; q < itensGrupo.length; q++) {
      var it = itensGrupo[q]
      if (!resumoForn[it.fornecedor]) {
        resumoForn[it.fornecedor] = {
          fornecedor: it.fornecedor,
          nome: it.fornecedor_nome,
          itens: 0,
          valor: 0,
        }
      }
      resumoForn[it.fornecedor].itens++
      resumoForn[it.fornecedor].valor += it.valor_total
    }
    var fornecedores = []
    for (var k in resumoForn) {
      resumoForn[k].valor = Math.round(resumoForn[k].valor * 100) / 100
      fornecedores.push(resumoForn[k])
    }
    fornecedores.sort(function (x, y) {
      return y.valor - x.valor
    })

    return e.json(200, {
      success: true,
      total_linhas: linhas.length,
      total_itens_distintos: itensGrupo.length,
      valor_total: Math.round(totalValor * 100) / 100,
      itens: itensGrupo,
      fornecedores: fornecedores,
    })
  },
  $apis.requireAuth(),
)
