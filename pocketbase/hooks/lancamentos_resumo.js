// Server-side route: POST /backend/v1/lancamentos/resumo
//
// Substitui a soma CLIENT-SIDE do resumo dos cards (Créditos / Débitos / Saldo)
// da tela de Lançamentos. O que havia antes: `listLancamentosPaginated` somava em
// lotes de 500 com `await` DENTRO de um while — até 20 requests HTTP SEQUENCIAIS.
// Medido em 12/11/2026 com o filtro padrão da tela (competência 13/09/26→11/01/27,
// 9.580 registros): 20 requests, 10.657 ms. Como o browser tem 6 conexões por host,
// esse resumo monopolizava o pool e os comboboxes (Favorecido/Item/Conta) ficavam
// presos em "Carregando...".
//
// Agora: a leitura acontece AQUI, no servidor, em páginas de 1000 — chamada nativa
// em memória, sem round-trip HTTP. O browser recebe só os três números.
//
// ⚠️ PARIDADE OBRIGATÓRIA: as cláusulas abaixo espelham
// `buildLancamentoFilterString` (src/services/lancamentos.ts), inclusive a SINTAXE
// de filtro do PocketBase (`||`, `&&`, `= null`) — NÃO é SQL.
//
// Auth: exige usuário logado (o resumo é dado financeiro).

routerAdd('POST', '/backend/v1/lancamentos/resumo', (e) => {
  try {
    var info = e.requestInfo()
    var auth = info && info.auth ? info.auth : e.auth
    if (!auth) {
      return e.json(401, { message: 'Não autorizado. Faça login para continuar.' })
    }

    var body = info.body || {}
    var f = body.filtros || {}
    var params = {}
    var clauses = []
    var n = 0

    function p(v) {
      n++
      var key = 'p' + n
      params[key] = v
      return '{:' + key + '}'
    }
    function s(v) {
      return String(v === null || v === undefined ? '' : v).trim()
    }
    function has(v) {
      return s(v) !== ''
    }
    function bound(raw, edge) {
      var t = s(raw)
      if (!t) return ''
      if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
        return edge === 'start' ? t + ' 00:00:00' : t + ' 23:59:59.999Z'
      }
      return t
    }

    // --- período por competência, com queda para `data` quando vazio
    if (has(f.data_de)) {
      var de = bound(f.data_de, 'start')
      if (de) {
        var pde = p(de)
        clauses.push(
          '(data_competencia >= ' +
            pde +
            ' || ((data_competencia = "" || data_competencia = null) && data >= ' +
            pde +
            '))',
        )
      }
    }
    if (has(f.data_ate)) {
      var ate = bound(f.data_ate, 'end')
      if (ate) {
        var pate = p(ate)
        clauses.push(
          '(data_competencia <= ' +
            pate +
            ' || ((data_competencia = "" || data_competencia = null) && data <= ' +
            pate +
            '))',
        )
      }
    }
    if (has(f.vencimento_de)) {
      var vd = bound(f.vencimento_de, 'start')
      if (vd) clauses.push('vencimento >= ' + p(vd))
    }
    if (has(f.vencimento_ate)) {
      var va = bound(f.vencimento_ate, 'end')
      if (va) clauses.push('vencimento <= ' + p(va))
    }

    if (has(f.data_liquidacao_de)) {
      var dlDe = bound(f.data_liquidacao_de, 'start')
      if (dlDe) {
        var pdlDe = p(dlDe)
        clauses.push(
          '(data_liquidacao >= ' +
            pdlDe +
            ' || ((data_liquidacao = "" || data_liquidacao = null) && data >= ' +
            pdlDe +
            '))',
        )
      }
    } else if (has(f.data_pgto_de)) {
      var dpgDe = bound(f.data_pgto_de, 'start')
      if (dpgDe) clauses.push('data_liquidacao >= ' + p(dpgDe))
    }
    if (has(f.data_liquidacao_ate)) {
      var dlAte = bound(f.data_liquidacao_ate, 'end')
      if (dlAte) {
        var pdlAte = p(dlAte)
        clauses.push(
          '(data_liquidacao <= ' +
            pdlAte +
            ' || ((data_liquidacao = "" || data_liquidacao = null) && data <= ' +
            pdlAte +
            '))',
        )
      }
    } else if (has(f.data_pgto_ate)) {
      var dpgAte = bound(f.data_pgto_ate, 'end')
      if (dpgAte) clauses.push('data_liquidacao <= ' + p(dpgAte))
    }

    // --- dimensões
    var itemId = has(f.item) ? s(f.item) : s(f.conta)
    if (itemId) clauses.push('conta = ' + p(itemId))

    if (s(f.recorrente) === 'Sim') clauses.push('recorrencia = "Sempre"')
    else if (s(f.recorrente) === 'Nao') clauses.push('recorrencia != "Sempre"')

    if (s(f.parcelado) === 'Sim') clauses.push('num_parcelas > 1')
    else if (s(f.parcelado) === 'Nao')
      clauses.push('(num_parcelas <= 1 || num_parcelas = null || num_parcelas = 0)')

    if (s(f.rateio) === 'Rateio') clauses.push('(origem_rateio != "" && origem_rateio != null)')
    else if (s(f.rateio) === 'Nao rateio')
      clauses.push(
        '((origem_rateio = "" || origem_rateio = null) && (is_rateio_master != true || is_rateio_master = null))',
      )

    if (has(f.filial)) clauses.push('filial = ' + p(s(f.filial)))
    if (has(f.tipo)) clauses.push('tipo = ' + p(s(f.tipo)))
    if (typeof f.conciliado === 'boolean')
      clauses.push('conciliado = ' + (f.conciliado ? 'true' : 'false'))

    if (typeof f.liquidado === 'boolean')
      clauses.push(f.liquidado ? 'liquidado = true' : '(liquidado = false || liquidado = null)')
    else if (s(f.liquidado) === 'Liquidados') clauses.push('liquidado = true')
    else if (s(f.liquidado) === 'Pendentes') clauses.push('(liquidado = false || liquidado = null)')

    if (has(f.conta_liquidacao)) clauses.push('conta_liquidacao = ' + p(s(f.conta_liquidacao)))

    if (s(f.validado) === 'Validados') clauses.push('validado = true')
    else if (s(f.validado) === 'Pendentes') clauses.push('(validado = false || validado = null)')

    if (f.aguardando_aprovacao === true || s(f.aguardando_aprovacao) === 'Aguardando')
      clauses.push('aguardando_aprovacao = true')
    else if (f.aguardando_aprovacao === false || s(f.aguardando_aprovacao) === 'Aprovados')
      clauses.push('(aguardando_aprovacao = false || aguardando_aprovacao = null)')

    if (has(f.origem_importacao)) clauses.push('origem_importacao = ' + p(s(f.origem_importacao)))

    var fav = has(f.favorecido)
      ? s(f.favorecido)
      : has(f.fornecedor)
        ? s(f.fornecedor)
        : s(f.fornecedor_id)
    if (fav) clauses.push('favorecido = ' + p(fav))

    if (has(f.conta_pagamento)) clauses.push('conta_pagamento = ' + p(s(f.conta_pagamento)))
    if (has(f.tipo_mov)) clauses.push('tipo_mov = ' + p(s(f.tipo_mov)))
    if (has(f.transf_mogo) && s(f.transf_mogo) !== 'Todos')
      clauses.push('transf_mogo = ' + p(s(f.transf_mogo)))

    if (f.somente_inativos === true) clauses.push('ativo = false')
    else if (f.somente_ativos === true) clauses.push('(ativo = true || ativo = null)')

    if (has(f.busca)) {
      var pb = p(s(f.busca))
      clauses.push('(descricao ~ ' + pb + ' || documento ~ ' + pb + ')')
    }

    if (f.incluir_transferencias !== true)
      clauses.push("(transferencia_id = '' || transferencia_id = null)")

    // rateio master nunca soma (o front também descarta no JS)
    clauses.push('(is_rateio_master != true || is_rateio_master = null)')

    // camadas de venda fora do diário (mesmas exceções do front)
    var todasVendas = f.incluir_todas_vendas === true
    if (f.somente_dre_vendas === true) {
      clauses.push(
        '(lote_id ~ "dre-vendas-" || lote_id ~ "ifood-" || lote_id ~ "vendas-granular-" || lote_id ~ "banco-vendas-")',
      )
      clauses.push('ativo = true')
    } else {
      if (!todasVendas) {
        clauses.push(
          '(lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-")',
        )
      }
      if (f.incluir_dre_vendas !== true && !todasVendas) {
        clauses.push(
          '((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
        )
      }
      // Exclusão das taxas de serviço Mogo (v0.0.1958, paridade com o front):
      // documento "Mogo taxa …" (lote_id "taxa-servico-…") só aparece na guia
      // DRE de vendas — os cards Créditos/Débitos/Saldo da grade principal não
      // somam. CRITÉRIO: prefixo exato "Mogo taxa" no documento (ver
      // FILTRO_EXCLUSAO_TAXA_MOGO em src/lib/regras-fila.ts). Guia DRE
      // (somente_dre_vendas = true) continua INCLUINDO as taxas.
      clauses.push(
        '(documento !~ "Mogo taxa" && (lote_id !~ "taxa-servico-" || lote_id = "" || lote_id = null))',
      )
    }

    var wherePart = clauses.length > 0 ? clauses.join(' && ') : ''

    // ⚠️ SEM SQL CRU: `$app.db().newQuery(sql).bind({...})` falha neste runtime
    // ("Invalid variable type: must be a pointer", 12/11). A leitura é feita aqui
    // no SERVIDOR — chamada nativa em memória, SEM round-trip HTTP pelo browser.
    var creditos = 0
    var debitos = 0
    var xmlEstoque = 0
    var totalValidados = 0
    var totalRegistros = 0

    var pageResumo = 1
    var porPagina = 1000
    var continuar = true

    while (continuar) {
      var lote = $app.findRecordsByFilter(
        'lancamentos',
        wherePart,
        'id',
        porPagina,
        (pageResumo - 1) * porPagina,
        params,
      )

      if (!lote || lote.length === 0) break

      for (var i = 0; i < lote.length; i++) {
        var r = lote[i]
        // O filtro já exclui master de rateio, mas mantém a guarda do front
        if (r.get('is_rateio_master') === true) continue

        totalRegistros++
        if (r.get('validado') === true) totalValidados++

        var v = Number(r.get('valor') || 0)
        if (isNaN(v)) continue

        var natRaw = s(r.getString('natureza'))
        var natNorm = natRaw
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        var effectiveNat =
          natNorm === 'credito'
            ? 'Credito'
            : natNorm === 'debito'
              ? 'Debito'
              : s(r.getString('tipo')) === 'Credito'
                ? 'Credito'
                : 'Debito'

        if (effectiveNat === 'Credito') creditos += v
        else debitos += v

        if (s(r.getString('tipo_mov')) === 'Gera XML') xmlEstoque += v
      }

      if (lote.length < porPagina) break
      pageResumo++
      if (pageResumo > 40) break
    }

    // Arredonda para centavos: float acumulado em JS pode vazar 1e-10
    function c(x) {
      return Math.round(x * 100) / 100
    }

    return e.json(200, {
      sucesso: true,
      summary: {
        totalCreditos: c(creditos),
        totalDebitos: c(debitos),
        saldo: c(creditos - debitos),
        totalXmlEstoque: c(xmlEstoque),
        totalValidados: totalValidados,
        totalRegistros: totalRegistros,
        totalRegistrosNoFiltro: totalRegistros,
        truncado: false,
      },
      paginas_lidas: pageResumo,
    })
  } catch (err) {
    console.error('[lancamentos/resumo] erro:', err)
    return e.json(500, { message: 'Erro ao calcular o resumo dos lançamentos.' })
  }
})
