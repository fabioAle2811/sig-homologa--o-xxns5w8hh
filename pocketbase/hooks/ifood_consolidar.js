// Server-side route: POST /backend/v1/ifood/consolidar
//
// CONSOLIDADOR DA RÉGUA iFOOD POR PEDIDO  ->  lançamentos no DRE.
//
// Fonte: `ifood_pedidos` (receita bruta) + `ifood_conc` (todos os eventos de
// taxa/desconto/serviço/ajuste, já com `conta_codigo` resolvido no import).
//
// ALVO PROVADO (out/26, Δ0,00 nas 3 lojas — work/regua_ifood_5/auditoria_3lojas.py):
//   SD 43678    bruto 135.530,00 → líquido 111.449,43
//   SP 94024    bruto  53.606,00 → líquido  44.277,82
//   SA 296680   bruto  28.495,00 → líquido  23.850,46
//
// CASCATA por dia/filial:
//   Receita bruta (itens + entrega) .................. 1000012  CRÉDITO
//   (−) cada conta do CONC com saldo negativo ........ conforme conta_codigo  DÉBITO
//   (+) cada conta do CONC com saldo positivo ........ conforme conta_codigo  CRÉDITO
//   Linhas com conta_codigo vazio (Entrada Financeira) NÃO geram lançamento.
//   Contas SUBSIDIO_IFOOD / RETENCAO_CLIENTE NÃO são contas: ficam fora do DRE.
//
// CANCELAMENTO TOTAL: as linhas de `Cancelamento Total` que voltam via
// `Entrada Financeira` (+777,20 na SD) e os estornos de Cobrança/Retenção/
// Subsídio do MESMO pedido NÃO são lançados na cascata — o pedido cancelado
// já não está nos CONCLUIDO, pertence ao lado caixa. PROVADO: incluir joga o
// líquido R$ 777,20 abaixo do print do iFood.
//
// DRY-RUN É O PADRÃO. Nada é gravado sem `gravar: true` explícito.
// Idempotência: lote `ifood-regua-<slug>-<dia>`; antes de gravar, inativa os
// lançamentos ATIVOS do lote (nunca deleta) e nunca toca em conciliado/liquidado.
//
// Auth: IFOOD_PEDIDOS_TOKEN via ?token= OU usuário autenticado.
// Body: { competencia: "2026-10", filial?: "Santo Disco", gravar?: false }

routerAdd('POST', '/backend/v1/ifood/consolidar', (e) => {
  function readVal(map, wantKey) {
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

  const token =
    readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')
  let expected = ''
  try {
    expected = $secrets.get('IFOOD_PEDIDOS_TOKEN') || ''
  } catch (_) {
    expected = ''
  }
  if (!e.requestInfo().auth && (!expected || token !== expected)) {
    return e.json(401, { error: 'Token inválido' })
  }

  const body = e.requestInfo().body || {}
  const competencia = String(body.competencia || '').trim()
  const filialFiltro = String(body.filial || '').trim()
  const gravar = body.gravar === true
  if (!/^\d{4}-\d{2}$/.test(competencia)) {
    return e.json(400, { error: 'competencia obrigatória no formato AAAA-MM' })
  }

  const LOG = '[ifood_consolidar]'
  const ano = Number(competencia.substring(0, 4))
  const mes = Number(competencia.substring(5, 7))
  const iniStr = competencia + '-01 00:00:00.000Z'
  const proxMes = mes === 12 ? ano + 1 : ano
  const proxMesN = mes === 12 ? 1 : mes + 1
  const fimStr = String(proxMes) + '-' + ('0' + proxMesN).slice(-2) + '-01 00:00:00.000Z'
  // último dia da competência — data dos eventos sem pedido (mensalidade, anúncios)
  const ultimoDia = new Date(Date.UTC(proxMes, proxMesN - 1, 0)).getUTCDate()
  const dataFimComp = competencia + '-' + ('0' + ultimoDia).slice(-2) + ' 00:00:00.000Z'

  function r2(v) {
    return Math.round(Number(v || 0) * 100) / 100
  }
  function num(v) {
    const n = Number(v || 0)
    return isNaN(n) ? 0 : n
  }

  // contas que NÃO são contas do plano (rótulos da regra)
  const ROTULOS = { SUBSIDIO_IFOOD: 1, RETENCAO_CLIENTE: 1 }

  // DE-PARA das contas legadas do canal iFood -> conta vigente no plano.
  // 2101117 "Anuncios iFood" (N3, sob 2101010 iFood) foi DESATIVADA em 07/11
  // (mig 0381); o destino e 4900024 (N4 sob 4900018 Midia Paga Digital ->
  // 4900001 MARKETING) — mesma familia do de-para do ifood_ingest.js.
  //
  // POR QUE IMPORTA (medido 11/11): sem o de-para os anuncios caiam no galho
  // 2101010 iFood -> (-) DEDUCOES DA RECEITA e eram subtraidos do resultado.
  // Em MARKETING sao INVESTIMENTO (7.00.00.00), lido fora do resultado
  // operacional. Mesmo valor, galho certo.
  const DEPARA_CONTA = { 2101117: '4900024' }
  function aplicaDepara(cod) {
    const alvo = DEPARA_CONTA[String(cod)]
    return alvo ? alvo : String(cod)
  }

  // nome legível da conta -> descrição do lançamento no diário
  const NOME_CONTA = {
    1000012: 'Receita Bruta iFood',
    2101110: 'Comissão iFood',
    2101113: 'Pagamento Online iFood',
    2101114: 'Comissão Retirada iFood',
    2101115: 'Mensalidade iFood',
    2101116: 'Promoções e Descontos Loja iFood',
    2101117: 'Anúncios iFood',
    4900024: 'Anúncios iFood',
    2101118: 'Sob Demanda iFood',
  }

  try {
    // ---------- filiais ----------
    const filiais = $app.findRecordsByFilter('filiais', '', 'nome', 100, 0)
    const alvo = []
    for (let i = 0; i < filiais.length; i++) {
      const f = filiais[i]
      const nome = String(f.get('nome') || '')
      if (filialFiltro && nome !== filialFiltro) continue
      let cnpj = ''
      try {
        cnpj = String(f.getString('cnpj') || '').replace(/\D/g, '')
      } catch (_) {
        cnpj = ''
      }
      let slug = ''
      try {
        slug = String(f.getString('slug') || '')
      } catch (_) {
        slug = ''
      }
      if (!slug) slug = nome.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      alvo.push({ id: f.id, nome: nome, cnpj: cnpj, slug: slug })
    }

    // ---------- plano de contas ----------
    const plano = $app.findRecordsByFilter('plano_contas_itens', '', '', 0, 0)
    const contaIdPorCodigo = {}
    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      const cod = String(p.get('codigo') || '')
      if (cod) contaIdPorCodigo[cod] = p.id
    }

    const resultados = []

    for (let fi = 0; fi < alvo.length; fi++) {
      const F = alvo[fi]

      // ---------- 1) RECEITA BRUTA por dia (ifood_pedidos) ----------
      // PROVADO 09/11 (print SD set/26): o pedido com CANCELAMENTO PARCIAL
      // continua sendo receita faturada — o estorno vem como Entrada
      // Financeira negativa no CONC e é deduzido na cascata. Excluí-lo aqui
      // tirava R$ 125,50 de receita e deixava o líquido R$ 112,02 abaixo.
      const pedidos = $app.findRecordsByFilter(
        'ifood_pedidos',
        'data_pedido >= {:de} && data_pedido < {:ate} && filial = {:f} && (status_final = {:s} || status_final = {:sp})',
        'data_pedido',
        0,
        0,
        { de: iniStr, ate: fimStr, f: F.id, s: 'CONCLUIDO', sp: 'CANCELAMENTO PARCIAL' },
      )
      const brutoPorDia = {}
      let brutoTotal = 0
      let nPedidos = 0
      for (let i = 0; i < pedidos.length; i++) {
        const p = pedidos[i]
        let d = ''
        try {
          d = String(p.get('data_pedido') || '').substring(0, 10)
        } catch (_) {
          d = ''
        }
        if (!d) continue
        const v = r2(num(p.get('valor_itens')) + num(p.get('valor_entrega')))
        brutoPorDia[d] = r2((brutoPorDia[d] || 0) + v)
        brutoTotal = r2(brutoTotal + v)
        nPedidos++
      }

      // ---------- 2) EVENTOS DO CONC por dia/filial ----------
      const conc = $app.findRecordsByFilter(
        'ifood_conc',
        'competencia = {:c} && filial = {:f}',
        'data_pedido',
        0,
        0,
        { c: competencia, f: F.id },
      )

      // agrupa por pedido para tratar cancelamento total
      const porPedido = {}
      for (let i = 0; i < conc.length; i++) {
        const c = conc[i]
        let g = ''
        try {
          g = String(c.getString('pedido_guid') || '')
        } catch (_) {
          g = ''
        }
        const chave = g || '_sem_pedido_' + i
        if (!porPedido[chave]) porPedido[chave] = []
        porPedido[chave].push(c)
      }

      const contasPorDia = {} // dia -> { codigo: valor_assinado }
      let eventosLancados = 0
      let eventosIgnorados = 0

      for (const chave in porPedido) {
        const linhas = porPedido[chave]

        for (let i = 0; i < linhas.length; i++) {
          const c = linhas[i]
          let codConta = ''
          let dia = ''
          let valor = 0
          let desc = ''
          let tipo = ''
          try {
            codConta = aplicaDepara(c.getString('conta_codigo') || '')
            desc = String(c.getString('descricao_lancamento') || '')
            tipo = String(c.getString('tipo_lancamento') || '')
            valor = num(c.get('valor'))
            const dp = String(c.get('data_pedido') || '')
            dia = dp ? dp.substring(0, 10) : ''
          } catch (_) {
            continue
          }
          // ------------------------------------------------------------
          // ENTRADA FINANCEIRA = lado caixa. Duas excecoes PROVADAS:
          //   1) Cancelamento PARCIAL (-54,00 na SD): o pedido continua
          //      CONCLUIDO no relatorio de pedidos, entao o estorno e
          //      DEDUCAO REAL -> 1000012. Se ignorar, o liquido fica +54.
          //   2) RESGATE/RESSARCIMENTO preso a pedido cancelado: a
          //      Entrada Financeira do estorno e a do resgate se anulam
          //      (+118,42 e -118,42; +125,44 e -125,44) e SOMEM. Descartar
          //      o pedido inteiro perderia o Ressarcimento (+221,10) e o
          //      Reembolso subsidio (+60,00). Por isso o pedido cancelado
          //      entra: os pares se cancelam sozinhos e o ressarcimento fica.
          // ------------------------------------------------------------
          let fatoGer = ''
          try {
            fatoGer = String(c.getString('fato_gerador') || '')
          } catch (_) {
            fatoGer = ''
          }
          const isEntradaFin = tipo === 'Entrada Financeira'
          if (isEntradaFin) {
            if (fatoGer !== 'Cancelamento Parcial') {
              eventosIgnorados++
              continue
            }
            if (!codConta) codConta = '1000012'
          }
          if (!codConta || ROTULOS[codConta]) {
            eventosIgnorados++
            continue
          }
          if (r2(valor) === 0) {
            eventosIgnorados++
            continue
          }
          // evento sem pedido (mensalidade/anúncios/reembolso) -> último dia da competência
          if (!dia) dia = String(dataFimComp).substring(0, 10)

          if (!contasPorDia[dia]) contasPorDia[dia] = {}
          const m = contasPorDia[dia]
          m[codConta] = r2((m[codConta] || 0) + valor)
          if (codConta === '1000012') {
            m['_1000012_reemb'] = r2((m['_1000012_reemb'] || 0) + valor)
          }
          eventosLancados++
        }
      }

      // ---------- 3) monta a cascata final por dia ----------
      const diasSet = {}
      for (const d in brutoPorDia) diasSet[d] = true
      for (const d in contasPorDia) diasSet[d] = true
      const dias = Object.keys(diasSet).sort()

      const diasOut = []
      let liqTotal = 0
      let recTotal = 0
      let debTotal = 0
      const porContaTotal = {}

      for (let di = 0; di < dias.length; di++) {
        const dia = dias[di]
        const bruto = r2(brutoPorDia[dia] || 0)
        const contas = contasPorDia[dia] || {}
        let liqDia = bruto
        const linhasDia = []
        if (bruto > 0) {
          linhasDia.push({
            conta: '1000012',
            tipo: 'Credito',
            valor: bruto,
            origem: 'ifood_pedidos',
          })
          recTotal = r2(recTotal + bruto)
          porContaTotal['1000012'] = r2((porContaTotal['1000012'] || 0) + bruto)
        }
        const codigos = Object.keys(contas).sort()
        for (let k = 0; k < codigos.length; k++) {
          const cod = codigos[k]
          if (cod.charAt(0) === '_') continue // campo auxiliar, nao e conta
          const v = r2(contas[cod])
          if (v === 0) continue
          // 1000012 num dia com receita E reembolso sai em DUAS linhas, para o
          // diario nao confundir receita de pedido com reembolso/ressarcimento.
          // Os dois sao credito e o liquido do dia nao muda.
          if (cod === '1000012') {
            const soReemb = r2(contas['_1000012_reemb'] || 0)
            const soRec = r2(v - soReemb)
            if (soRec !== 0) {
              linhasDia.push({
                conta: cod,
                tipo: soRec > 0 ? 'Credito' : 'Debito',
                valor: soRec > 0 ? soRec : -soRec,
                origem: 'ifood_pedidos',
              })
            }
            if (soReemb !== 0) {
              linhasDia.push({
                conta: cod,
                tipo: soReemb > 0 ? 'Credito' : 'Debito',
                valor: soReemb > 0 ? soReemb : -soReemb,
                origem: 'ifood_conc',
              })
            }
            liqDia = r2(liqDia + v)
            if (v > 0) recTotal = r2(recTotal + v)
            else debTotal = r2(debTotal + -v)
            porContaTotal[cod] = r2((porContaTotal[cod] || 0) + v)
            continue
          }
          const tipoL = v > 0 ? 'Credito' : 'Debito'
          linhasDia.push({
            conta: cod,
            tipo: tipoL,
            valor: v > 0 ? v : -v,
            origem: 'ifood_conc',
          })
          liqDia = r2(liqDia + v)
          if (v > 0) recTotal = r2(recTotal + v)
          else debTotal = r2(debTotal + -v)
          porContaTotal[cod] = r2((porContaTotal[cod] || 0) + v)
        }
        liqTotal = r2(liqTotal + liqDia)
        diasOut.push({ dia: dia, bruto: bruto, liquido: liqDia, linhas: linhasDia })
      }

      // ---------- 4) gravação (só se gravar === true) ----------
      let gravados = 0
      let inativados = 0
      let bloqueio = ''
      if (gravar) {
        const colLanc = $app.findCollectionByNameOrId('lancamentos')
        const cidReceita = contaIdPorCodigo['1000012']
        if (!cidReceita) bloqueio = 'conta 1000012 não encontrada no plano'
        if (!bloqueio) {
          for (let di = 0; di < diasOut.length; di++) {
            const D = diasOut[di]
            const lote = 'ifood-regua-' + F.slug + '-' + D.dia
            // guard: nunca tocar lançamento conciliado/liquidado do lote
            let existentes = []
            try {
              existentes = $app.findRecordsByFilter('lancamentos', 'lote_id = {:l}', '', 0, 0, {
                l: lote,
              })
            } catch (_) {
              existentes = []
            }
            // TRAVA POR REGISTRO, não pelo lote (Fábio, 13/12/2026).
            //
            // A versão anterior pulava o LOTE MENSAL INTEIRO se UM registro
            // estivesse conciliado/liquidado. Com o UPSERT isso ficou pior que
            // o bug: o lote pulado caía no ramo de criação e o consolidador
            // criava outra camada de 6 linhas por rodada (medido no 04/11:
            // 6 → 12 → 18 → 24 → 30 registros).
            //
            // A trava continua valendo, só que no registro: quem tem
            // conciliação/liquidação NUNCA é tocado — nem atualizado. Os
            // demais são atualizados normalmente.
            // origemDoRec — a ORIGEM gravada no registro. A descrição termina em
            // ' (ifood_pedidos)' ou ' (ifood_conc)'. Sem ler isso, toda linha de
            // DÉBITO caía em 'ifood_pedidos' e nunca casava com a linha nova
            // (que vem com L.origem='ifood_conc') — o UPSERT criava outra a cada
            // rodada (medido: 04/11 ia de 6 para 30 registros).
            const origemDoRec = function (r) {
              const d = String(r.get('descricao') || '')
              if (d.indexOf('(ifood_pedidos)') >= 0) return 'ifood_pedidos'
              if (d.indexOf('(ifood_conc)') >= 0) return 'ifood_conc'
              if (d.indexOf('Reembolsos') === 0) return 'ifood_conc'
              return 'ifood_pedidos'
            }
            const estaProtegido = function (r) {
              return (
                r.get('conciliado') === true ||
                r.get('liquidado') === true ||
                r.get('editado') === true
              )
            }
            // UPSERT POR (conta, tipo) — Fábio, 13/12/2026.
            //
            // A versão anterior INATIVAVA tudo do lote e criava de novo. Cada
            // re-consolidação deixava uma camada de inativos (medido: 328 no
            // lote ifood-regua de nov/26 criados em 10/12, e o lote 04/11 com
            // 3 camadas — 02:43, 02:49 — do mesmo valor). É o mesmo defeito
            // que o consolidador de vendas tinha.
            //
            // Um lote ifood-regua-<filial>-<dia> tem UM lançamento por (conta,
            // tipo): a receita de pedidos, os reembolsos e cada dedução de taxa.
            // Então a chave é (conta, tipo) DENTRO do lote — e o registro que
            // já existe é ATUALIZADO no mesmo id, preservando conciliação.
            const porChave = {}
            for (let x = 0; x < existentes.length; x++) {
              const r = existentes[x]
              let c = ''
              try {
                c = String(r.getString('conta') || '')
              } catch (_) {
                c = ''
              }
              // CHAVE = (conta, tipo, ORIGEM). A conta 1000012 recebe DUAS
              // linhas: 'Receita Bruta iFood (pedidos)' e 'Reembolsos e
              // Ressarcimentos' (origem ifood_conc). Com a chave só em
              // (conta,tipo) as duas colidiam e uma sobrescrevia a outra —
              // medido em 04/11: a receita de R$ 1.013 ficou inativa e o lote
              // com 5 ativos em vez de 6.
              const ch = c + '|' + String(r.get('tipo') || '') + '|' + origemDoRec(r)
              // NUNCA reivindica registro protegido: fica fora do UPSERT
              if (estaProtegido(r)) continue
              // entre duplicatas legadas, fica com a ATIVA (a mais nova)
              if (!porChave[ch] || r.get('ativo') === true) porChave[ch] = r
            }
            const usadosChave = {}
            // cria as linhas do dia
            for (let li = 0; li < D.linhas.length; li++) {
              const L = D.linhas[li]
              const cid = contaIdPorCodigo[L.conta]
              if (!cid) {
                bloqueio = bloqueio ? bloqueio : 'conta ' + L.conta + ' não encontrada no plano'
                continue
              }
              const chave = cid + '|' + L.tipo + '|' + (L.origem || 'ifood_pedidos')
              let rec = porChave[chave]
              if (rec) {
                usadosChave[chave] = true
              } else {
                rec = new Record(colLanc)
              }
              rec.set('ativo', true)
              rec.set('filial', F.id)
              rec.set('data', D.dia + ' 00:00:00.000Z')
              rec.set('data_competencia', D.dia + ' 00:00:00.000Z')
              rec.set('vencimento', D.dia + ' 00:00:00.000Z')
              rec.set('conta', cid)
              rec.set('valor', L.valor)
              rec.set('tipo', L.tipo)
              rec.set('natureza', L.tipo)
              // descricao legivel e distinta por origem: receita de pedidos,
              // reembolso/ressarcimento e deducao de taxa nao se confundem
              let nomeLinha = NOME_CONTA[L.conta] || 'iFood ' + L.conta
              if (L.conta === '1000012' && L.origem === 'ifood_pedidos') {
                nomeLinha = 'Receita Bruta iFood (pedidos)'
              } else if (L.conta === '1000012') {
                nomeLinha = 'Reembolsos e Ressarcimentos iFood'
              }
              rec.set('descricao', nomeLinha + ' — ' + D.dia + ' (' + L.origem + ')')
              rec.set('documento', 'iFood ' + competencia)
              rec.set('lote_id', lote)
              rec.set('origem_importacao', 'ifood-regua')
              rec.set('validado', false)
              rec.set('conciliado', false)
              rec.set('liquidado', false)
              $app.save(rec)
              gravados++
            }
            // LIMPEZA: o que sobrou no lote sem par nesta rodada saiu da fonte.
            // Inativa (nunca apaga — o canal iFood é auditado) e só o que não
            // tem conciliação/liquidação/edição.
            for (let x = 0; x < existentes.length; x++) {
              const r = existentes[x]
              let c = ''
              try {
                c = String(r.getString('conta') || '')
              } catch (_) {
                c = ''
              }
              const ch = c + '|' + String(r.get('tipo') || '') + '|' + origemDoRec(r)
              if (usadosChave[ch] && porChave[ch] && porChave[ch].id === r.id) continue
              if (r.get('ativo') !== true) continue
              if (
                r.get('conciliado') === true ||
                r.get('liquidado') === true ||
                r.get('editado') === true
              ) {
                continue
              }
              r.set('ativo', false)
              r.set('observacao', 'saiu da fonte na re-consolidação iFood')
              $app.save(r)
              inativados++
            }
          }
        }
      }

      resultados.push({
        filial: F.nome,
        filial_id: F.id,
        pedidos: nPedidos,
        bruto: brutoTotal,
        liquido: liqTotal,
        receita_lancada: recTotal,
        deducoes_lancadas: debTotal,
        por_conta: porContaTotal,
        eventos_conc_lancados: eventosLancados,
        eventos_conc_ignorados: eventosIgnorados,
        dias: diasOut.length,
        detalhe_dias: diasOut,
        gravados: gravados,
        inativados: inativados,
        bloqueio: bloqueio,
      })
    }

    const totBruto = resultados.reduce((a, x) => a + x.bruto, 0)
    const totLiq = resultados.reduce((a, x) => a + x.liquido, 0)
    console.log(
      LOG +
        ' ' +
        competencia +
        ' modo=' +
        (gravar ? 'GRAVACAO' : 'dry-run') +
        ' bruto=' +
        r2(totBruto) +
        ' liquido=' +
        r2(totLiq),
    )

    return e.json(200, {
      success: true,
      competencia: competencia,
      modo: gravar ? 'gravacao' : 'dry_run',
      filiais: resultados,
      total_bruto: r2(totBruto),
      total_liquido: r2(totLiq),
    })
  } catch (err) {
    const msg = err && err.message ? err.message : String(err)
    console.log(LOG + ' ERRO: ' + msg)
    return e.json(500, { error: msg })
  }
})
