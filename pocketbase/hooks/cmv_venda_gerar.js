// pocketbase/hooks/cmv_venda_gerar.js
//
// =============================================================================
// CMV POR VENDA — GERA O LANÇAMENTO DE CUSTO A PARTIR DA VENDA
// (Fábio, 11/12/2026: "somente venda")
//
// O PROBLEMA QUE ISTO RESOLVE:
// a DRE lê `lancamentos`, nunca `vendas_itens`. O CMV vinha do débito das
// COMPRAS. Medido em nov/26 Santo Disco: DRE mostrava R$ 51.320,36 (compra),
// enquanto o custo do que foi VENDIDO pela opção C é R$ 39.043,07 (18,1%).
// Pizza é 89% desse custo. A venda existia, o custo era calculável, mas não
// havia ponte entre as duas pontas.
//
// O QUE ESTA ROTA FAZ:
//   1. Percorre `vendas_itens` do período (default: mês anterior).
//   2. Para cada linha com `cmv_status = 'ok'`, calcula o custo:
//        - pizza: para CADA sabor, fração NORMALIZADA (soma pode passar de 1)
//          × custo da ficha técnica (RECURSIVA: preparado → FT dele → insumos)
//        - linha comum: custo da FT do produto × quantidade
//   3. Agrupa o custo por (filial, competência, conta CMV do produto) e grava
//      um débito em `lancamentos` com `origem_importacao = 'cmv-venda'`.
//
// REGRAS DA CASA:
//   - A conta de destino é a conta N4 de MESMO CÓDIGO do produto, no grupo CMV.
//     Medido: 278 de 278 produtos ativos têm essa conta e ela é folha.
//   - IDEMPOTENTE: apaga os lançamentos `cmv-venda` do recorte e recria.
//     Rodar 2× não duplica.
//   - DRY-RUN por padrão. Só grava com `?exec=1`.
//   - NUNCA toca lançamento que não seja `origem_importacao = 'cmv-venda'`.
//   - Linha sem custo não entra; o relatório diz quantas ficaram de fora
//     e por quê — ausência de dado é dado, não erro.
//
// ESCOPO JSVM: toda a lógica dentro do callback.
// =============================================================================

routerAdd('POST', '/backend/v1/cmv/gerar', (e) => {
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}

    const lerFlag = function (v) {
      if (v === undefined || v === null) return false
      if (Array.isArray(v)) v = v.length ? v[0] : ''
      const s = String(v).trim().toLowerCase()
      return s === '1' || s === 'true' || s === 'sim' || s === 'yes'
    }
    const lerTexto = function (v) {
      if (v === undefined || v === null) return ''
      if (Array.isArray(v)) v = v.length ? v[0] : ''
      return String(v).trim()
    }

    const exec = lerFlag(query.exec)
    const de = lerTexto(query.de)
    const ate = lerTexto(query.ate)

    // ---------- porteiro (Cérbero) ----------
    // Esta rota APAGA e RECRIA lançamentos de CMV. Sem token, respondia 200 a
    // qualquer POST do host interno (a URL pública o nginx barra com 405, mas o
    // host interno não): qualquer coisa que alcançasse o backend podia
    // reescrever o custo do período. Mesmo token do consolidador de vendas,
    // aceito na query (?token=) ou no header x-iftoken, porque quem chama é o
    // cron pela URL interna.
    const readParam = function (map, wantKey) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === wantKey) {
          const v = map[k]
          if (v === null || v === undefined) return ''
          if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
          return String(v)
        }
      }
      return ''
    }
    const tokenRecebido = readParam(info.headers, 'x-iftoken') || readParam(query, 'token')
    let tokenEsperado = ''
    try {
      tokenEsperado = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
    } catch (_tok) {
      tokenEsperado = ''
    }
    if (!tokenEsperado || tokenRecebido !== tokenEsperado) {
      return e.json(401, { success: false, mensagem: 'Token inválido' })
    }

    // ---------- período: default = mês anterior ----------
    let inicio = de
    let fim = ate
    if (!inicio || !fim) {
      const hoje = new Date()
      const primeiroDoMes = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), 1))
      const ultimoDoMesAnterior = new Date(primeiroDoMes.getTime() - 24 * 3600 * 1000)
      const primeiroDoMesAnterior = new Date(
        Date.UTC(ultimoDoMesAnterior.getUTCFullYear(), ultimoDoMesAnterior.getUTCMonth(), 1),
      )
      if (!inicio) inicio = primeiroDoMesAnterior.toISOString().slice(0, 10)
      if (!fim) fim = ultimoDoMesAnterior.toISOString().slice(0, 10)
    }

    // ---------- normalização ----------
    const norm = function (s) {
      let x = String(s || '')
        .trim()
        .toUpperCase()
      const de_ = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'
      const para = 'AAAAAEEEEIIIIOOOOOUUUUCN'
      let out = ''
      for (let i = 0; i < x.length; i++) {
        const ch = x.charAt(i)
        const pos = de_.indexOf(ch)
        out += pos >= 0 ? para.charAt(pos) : ch
      }
      out = out.replace(/[^A-Z0-9 ]+/g, ' ')
      out = out.replace(/\s+/g, ' ')
      return out.trim()
    }

    // ---------- catálogos ----------
    //
    // DUAS ESTRUTURAS DE CMV (Fábio, 11/12/2026):
    //   PRODUTOS  (3000050) — pratos, pizzas, sobremesas: têm FT. O custo vem da
    //                         ficha técnica, RECURSIVA (preparado → FT dele → insumos).
    //   INSUMOS   (3010000) — o que é comprado e revendido: bebida, gás, embalagem.
    //                         Não tem FT; o custo é `skus.custo` × qtd (média móvel 4m).
    // Os dois motores alimentam a MESMA raiz CMV, em galhos diferentes.
    const produtos = $app.findRecordsByFilter('produtos', 'ativo = true', '', 0, 0)
    const prodPorNome = {}
    const prodPorId = {}
    for (let i = 0; i < produtos.length; i++) {
      const p = produtos[i]
      prodPorId[p.id] = p
      const k = norm(p.getString('nome'))
      if (!k) continue
      if (!prodPorNome[k]) prodPorNome[k] = []
      prodPorNome[k].push(p)
    }

    const skus = $app.findRecordsByFilter('skus', '', '', 0, 0)
    const skuPorId = {}
    const skuPorNome = {}
    for (let i = 0; i < skus.length; i++) {
      const s = skus[i]
      skuPorId[s.id] = s
      const k = norm(s.getString('item'))
      if (k && !skuPorNome[k]) skuPorNome[k] = s
    }

    const ficha = $app.findRecordsByFilter('produto_insumos', '', '', 0, 0)
    const ftPorProduto = {}
    for (let i = 0; i < ficha.length; i++) {
      const f = ficha[i]
      const pid = String(f.getString('produto_id') || '')
      if (!pid) continue
      if (!ftPorProduto[pid]) ftPorProduto[pid] = []
      ftPorProduto[pid].push(f)
    }

    // custo RECURSIVO com cache e guarda de ciclo
    const cacheCusto = {}
    const custoDoProduto = function (pid, visitados, profundidade) {
      if (cacheCusto[pid] !== undefined) return cacheCusto[pid]
      if (profundidade === undefined) profundidade = 0
      if (!visitados) visitados = {}
      if (visitados[pid] || profundidade > 6) return 0
      visitados[pid] = true

      const linhas = ftPorProduto[pid] || []
      let total = 0
      for (let i = 0; i < linhas.length; i++) {
        const l = linhas[i]
        const q = Number(l.get('quantidade') || 0)
        if (!(q > 0)) continue
        const tipo = String(l.getString('item_tipo') || 'sku')
        if (tipo === 'produto') {
          const compId = String(l.getString('produto_componente_id') || '')
          if (compId) total += q * custoDoProduto(compId, visitados, profundidade + 1)
        } else {
          const sid = String(l.getString('sku_id') || '')
          const sk = skuPorId[sid]
          if (sk) total += q * Number(sk.get('custo') || 0)
        }
      }
      delete visitados[pid]
      cacheCusto[pid] = total
      return total
    }

    // conta CMV de destino: N4 com o MESMO CÓDIGO do produto
    const plano = $app.findRecordsByFilter('plano_contas_itens', '', 'codigo', 0, 0)
    const contaPorCodigo = {}
    const filhosAtivos = {}
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const cod = String(p.getString('codigo') || '').trim()
      const ativo = p.getBool('ativo')
      if (ativo && cod) contaPorCodigo[cod] = p
      const pai = String(p.getString('conta_pai_codigo') || '').trim()
      if (ativo && pai) filhosAtivos[pai] = (filhosAtivos[pai] || 0) + 1
    }

    // ---------- parser de sabores ----------
    const PAD = /^(\d+)\s*\/\s*(\d+)\s*-\s*(.+)$/
    const parseSabores = function (texto) {
      const out = []
      if (!texto) return out
      const partes = String(texto).split('|')
      for (let i = 0; i < partes.length; i++) {
        const p = String(partes[i]).trim()
        const m = p.match(PAD)
        if (m) {
          const num = Number(m[1])
          const den = Number(m[2])
          if (den > 0 && num > 0) out.push({ num: num, den: den, nome: m[3].trim() })
        }
      }
      return out
    }

    // ---------- 1) recorte das vendas ----------
    //
    // `cmv_status = 'ok'` significa "tem produto com FT" — é o filtro do motor
    // de PRODUTOS. A 2ª estrutura (INSUMOS, comprado e revendido) NÃO tem FT e
    // por isso nunca é 'ok': fica 'sem_produto'. Filtrar só por 'ok' deixava a
    // bebida fora sem nem chegar a ser avaliada (caso Prosecco Salton).
    // Agora entra 'ok' + 'sem_produto'; o motor de SKU decide o resto.
    const filtro =
      'data >= "' +
      inicio +
      ' 00:00:00.000Z" && data <= "' +
      fim +
      ' 23:59:59.999Z" && (cmv_status = "ok" || cmv_status = "sem_produto")'
    const itens = $app.findRecordsByFilter('vendas_itens', filtro, '', 0, 0)

    // ---------- 2) agrega custo por (filial, competência, conta) ----------
    //
    // CADA SABOR NA SUA CONTA (Fábio, 11/12/2026 — "nada de ficção").
    //
    // DEFEITO CORRIGIDO: a conta de destino era decidida UMA vez por linha —
    // pelo PRIMEIRO sabor que tinha custo — e TODO o custo da linha (soma de
    // todos os sabores) era gravado nela. Consequência medida em nov/26 SD:
    // 423 linhas multi-sabor com o custo na pizza errada. Margherita aparecia
    // com R$ 1.201 quando o correto é R$ 1.905; Benedetta com R$ 2.877 quando
    // o correto é R$ 2.183. O TOTAL fechava (R$ 21.662,32 dos dois jeitos),
    // mas o CMV por sabor — que é para onde a decisão vai — estava trocado.
    //
    // AGRADA: cada sabor vira uma chave própria (filial, competência, conta).
    const buckets = {}
    let linhasComCusto = 0
    let linhasSemCusto = 0
    let custoTotal = 0
    const semCustoMotivo = {}

    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const filial = String(it.getString('filial') || '').trim()
      if (!filial) {
        linhasSemCusto++
        continue
      }
      const dataVenda = String(it.getString('data') || '').slice(0, 10)
      if (!dataVenda) {
        linhasSemCusto++
        continue
      }
      const comp = dataVenda.slice(0, 7) + '-01 00:00:00.000Z'
      const qtd = Number(it.get('quantidade') || 0) || 1

      const sabores = parseSabores(it.getString('sabores') || '')

      // Soma o custo de UM sabor na conta DELE. É o coração da correção:
      // cada sabor tem a sua conta de CMV; misturar tudo na conta do primeiro
      // sabor faz o CMV por sabor mentir (o total fecha, a pizza erra).
      const chaveBase = filial + '|' + comp + '|'
      const somarSabor = function (nomeSabor, peso, qtdLinha) {
        const cands = prodPorNome[norm(nomeSabor)] || []
        let melhor = 0
        let melhorProd = null
        for (let c = 0; c < cands.length; c++) {
          const cv = custoDoProduto(cands[c].id)
          if (cv > melhor) {
            melhor = cv
            melhorProd = cands[c]
          }
        }
        if (!(melhor > 0) || !melhorProd) return 0
        const cod = String(melhorProd.get('codigo') || '').trim()
        const conta = contaPorCodigo[cod]
        if (!conta) return 0
        const valor = peso * melhor * qtdLinha
        const chave = chaveBase + conta.id
        if (!buckets[chave]) {
          buckets[chave] = {
            filial: filial,
            competencia: comp,
            conta: conta.id,
            valor: 0,
            linhas: 0,
          }
        }
        buckets[chave].valor += valor
        buckets[chave].linhas++
        return valor
      }

      let custoLinha = 0

      if (sabores.length > 0) {
        let pesoTotal = 0
        for (let s = 0; s < sabores.length; s++) {
          pesoTotal += sabores[s].num / sabores[s].den
        }
        if (pesoTotal <= 0) pesoTotal = 1
        for (let s = 0; s < sabores.length; s++) {
          const sb = sabores[s]
          custoLinha += somarSabor(sb.nome, sb.num / sb.den / pesoTotal, qtd)
        }
      } else {
        custoLinha = somarSabor(it.getString('produto') || '', 1, qtd)
      }

      // ---------- 2ª ESTRUTURA: SKU (comprado e revendido) ----------
      //
      // Só chega aqui o que o motor de PRODUTO não resolveu. Bebida, água,
      // cerveja, vinho: não têm ficha técnica e não terão — são compradas,
      // estocadas e revendidas. O custo é o médio móvel de 4 meses que a
      // compra alimenta (`skus.custo`), e a conta de destino é a N4 de mesmo
      // código do SKU, no grupo CMV (galho INSUMOS do plano).
      //
      // Medido no caso que o Fábio apontou: o Prosecco Salton tem SKU 3004326
      // com custo R$ 34,69 e conta 3004326 no CMV — faltava só a ponte, porque
      // o motor só olhava `produtos` e o Prosecco nunca virou produto.
      if (!(custoLinha > 0) && sabores.length === 0) {
        const sk = skuPorNome[norm(it.getString('produto') || '')]
        if (sk) {
          const custoSku = Number(sk.get('custo') || 0)
          if (custoSku > 0) {
            const codSku = String(sk.getString('codigo') || '').trim()
            const contaSku = contaPorCodigo[codSku]
            if (contaSku) {
              custoLinha = custoSku * qtd
              const chaveSku = chaveBase + contaSku.id
              if (!buckets[chaveSku]) {
                buckets[chaveSku] = {
                  filial: filial,
                  competencia: comp,
                  conta: contaSku.id,
                  valor: 0,
                  linhas: 0,
                }
              }
              buckets[chaveSku].valor += custoLinha
              buckets[chaveSku].linhas++
            }
          }
        }
      }
      if (custoLinha > 0) {
        custoTotal += custoLinha
        linhasComCusto++
      } else {
        linhasSemCusto++
        const k = String(it.getString('produto') || '(sem nome)')
        semCustoMotivo[k] = (semCustoMotivo[k] || 0) + 1
      }
    }

    const listaBuckets = []
    for (const k in buckets) {
      const b = buckets[k]
      b.valor = Math.round(b.valor * 100) / 100
      if (b.valor > 0) listaBuckets.push(b)
    }
    listaBuckets.sort(function (a, b) {
      return b.valor - a.valor
    })

    const resumo = {
      periodo: { de: inicio, ate: fim },
      linhas_lidas: itens.length,
      linhas_com_custo: linhasComCusto,
      linhas_sem_custo: linhasSemCusto,
      custo_total: Math.round(custoTotal * 100) / 100,
      lancamentos_a_gravar: listaBuckets.length,
    }

    if (!exec) {
      return e.json(200, {
        success: true,
        dry_run: true,
        resumo: resumo,
        buckets: listaBuckets.slice(0, 20),
        sem_custo_top: Object.keys(semCustoMotivo)
          .map(function (k) {
            return { item: k, linhas: semCustoMotivo[k] }
          })
          .sort(function (a, b) {
            return b.linhas - a.linhas
          })
          .slice(0, 12),
        aviso: 'Nada gravado. Use ?exec=1 para gravar.',
      })
    }

    // ---------- 3) idempotência: apaga só cmv-venda do recorte ----------
    let apagados = 0
    try {
      const existentes = $app.findRecordsByFilter(
        'lancamentos',
        'origem_importacao = "cmv-venda" && data_competencia >= "' +
          inicio +
          ' 00:00:00.000Z" && data_competencia <= "' +
          fim +
          ' 23:59:59.999Z"',
        '',
        0,
        0,
      )
      for (let i = 0; i < existentes.length; i++) {
        $app.delete(existentes[i])
        apagados++
      }
    } catch (errDel) {
      console.error('[cmv_gerar] falha ao limpar:', String(errDel))
      return e.json(500, {
        success: false,
        mensagem: 'Falha ao limpar lançamentos cmv-venda anteriores.',
      })
    }

    // ---------- 4) grava ----------
    const col = $app.findCollectionByNameOrId('lancamentos')
    let criados = 0
    const erros = []
    for (let i = 0; i < listaBuckets.length; i++) {
      const b = listaBuckets[i]
      try {
        const rec = new Record(col)
        rec.set('tipo', 'Debito')
        rec.set('natureza', 'Debito')
        rec.set('data', b.competencia)
        rec.set('data_competencia', b.competencia)
        rec.set('vencimento', b.competencia)
        rec.set('valor', b.valor)
        rec.set('conta', b.conta)
        rec.set('filial', b.filial)
        rec.set('descricao', 'CMV por venda — ' + b.competencia.slice(0, 7))
        rec.set('origem_importacao', 'cmv-venda')
        rec.set('tipo_mov', 'Nao Gera XML')
        rec.set('ativo', true)
        rec.set('validado', true)
        rec.set('liquidado', false)
        rec.set('conciliado', false)
        rec.set('aguardando_aprovacao', false)
        rec.set('qtd', 0)
        rec.set('lote_id', 'cmv-venda-' + b.filial + '-' + b.competencia.slice(0, 7))
        $app.save(rec)
        criados++
      } catch (errRec) {
        erros.push({ conta: b.conta, erro: String(errRec) })
      }
    }

    return e.json(200, {
      success: true,
      dry_run: false,
      resumo: resumo,
      apagados: apagados,
      criados: criados,
      erros: erros.slice(0, 10),
    })
  } catch (err) {
    console.error('[cmv_gerar] erro geral: ' + String(err))
    return e.json(500, { success: false, mensagem: String(err) })
  }
})
