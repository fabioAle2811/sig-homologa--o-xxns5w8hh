// Server-side route: POST /backend/v1/vendas/ingest
// Porta de entrada da camada operacional de vendas (coleção "vendas").
// Fonte: captura dos relatórios do Mogo (rel 58 Faturamento Detalhado +
// rel 4 Resumo Pedidos Delivery) feita no sandbox do Ludwig.
//
// Auth por serviço: header X-IfToken (ou ?token=) deve bater com o segredo
// VENDAS_INGEST_TOKEN. Header lido case-insensitive e à prova de lista
// (Go canonicaliza chaves; mesmo padrão do ifood_ingest.js).
//
// Body:
// {
//   filial: "Santo Disco",          // obrigatório: Santo Disco | Spazio | BSide
//   data: "2026-10-04",             // obrigatório (data do lote/pagamentos)
//   vendas: [                       // obrigatório, 1..2000 itens
//     { numero_pedido: "060923", id_ped: "62855",
//       canal: "Delivery", canal_detalhe: "iFood", origem_pedido: 4,
//       modalidade: "IFood Online", tipo_operacao: "Venda",
//       valor: 169.49, desconto: 0, desconto_origem: "Estabelecimento",
//       desconto_ifood: 8.81, desconto_loja: 4.99,
//       cliente: "ANDRÉ CANDIDO", bandeira: "", funcionario: "", turno: "Geral",
//       caixa: "Principal", display_id_ifood: "754", id_ifood: "b99d450e-...",
//       observacao: "par balcão: ..." }
//   ]
// }
//
// Idempotência: lote_id = "vendas-<filial-slug>-<data>". Reenviar o mesmo lote
// substitui os registros anteriores (delete + insert; sem runInTransaction —
// quebra no goja, padrão do projeto).
//
// PRESERVAÇÃO BIDIRECIONAL (10/10): re-ingest NÃO destrói enriquecimento nem
// anotações. Índice primário np+modalidade; índice secundário modalidade+valor
// (todos os antigos, sintéticos e reais). Regras:
//  - novo SINTÉTICO + antigo REAL (mesma mod+valor, único) → adota np/id_ped;
//  - novo REAL + antigo SINTÉTICO (mesma mod+valor, único) → herda
//    display_id/id_ifood/obs/ativo (o display restaurado por xlsx sobrevive);
//  - antigo REAL ≠ novo REAL → NÃO herda (conflito de np; não contaminar).
// observacao: payload novo vence; sem payload → preserva a antiga.
//
// Modos extras: get_lote:true (leitura/conferência), delete_lote:true (limpeza).
routerAdd(
  'POST',
  '/backend/v1/vendas/ingest',
  (e) => {
    // ---- auth de serviço ----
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
      expected = $secrets.get('VENDAS_INGEST_TOKEN') || ''
    } catch (err) {
      expected = ''
    }
    if (!expected) {
      try {
        expected = $os.getenv('VENDAS_INGEST_TOKEN') || ''
      } catch (err2) {
        expected = ''
      }
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    // ---- parse do body ----
    const body = e.requestInfo().body || {}
    // Guard anti-piso: contadores dos descartes de split local sobre refinamento XLSX
    let descartesSplitLocal = 0
    const descartesSplitLog = []
    const preservaFonte = {}
    const filial = String(body.filial || '').trim()
    let dataStr = String(body.data || '').trim()
    const itens = Array.isArray(body.vendas) ? body.vendas : []

    const filiaisValidas = ['Santo Disco', 'Spazio', 'BSide']
    if (filiaisValidas.indexOf(filial) === -1) {
      return e.json(400, { error: 'filial inválida' })
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      return e.json(400, { error: 'data deve ser YYYY-MM-DD' })
    }

    // v2 (2026-10-24): filial virou RELATION (mig 0312) — resolver nome → id.
    let filialId = ''
    try {
      const filiaisRecs = $app.findRecordsByFilter('filiais', '', '', 0, 0)
      const norm = (s) =>
        String(s || '')
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim()
      for (let f = 0; f < filiaisRecs.length; f++) {
        const fr = filiaisRecs[f]
        if (
          norm(fr.get('nome')) === norm(filial) ||
          norm(fr.get('nome_fantasia')) === norm(filial)
        ) {
          filialId = fr.id
          break
        }
      }
    } catch (errF) {
      filialId = ''
    }
    // fallback por substring (mesma régua da mig 0312)
    if (!filialId) {
      try {
        const nFil = String(filial)
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
        const filiaisRecs2 = $app.findRecordsByFilter('filiais', '', '', 0, 0)
        for (let f2 = 0; f2 < filiaisRecs2.length; f2++) {
          const n2 = String(filiaisRecs2[f2].get('nome') || '')
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
          if (n2.indexOf(nFil) !== -1 || nFil.indexOf(n2) !== -1) {
            filialId = filiaisRecs2[f2].id
            break
          }
        }
      } catch (errF2) {
        filialId = ''
      }
    }
    if (!filialId) {
      return e.json(500, { error: 'filial não resolvida para relation', filial: filial })
    }

    const slug = filial.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const loteId = 'vendas-' + slug + '-' + dataStr

    // ---- modo leitura de lote (conferência) ----
    if (body.get_lote === true) {
      try {
        const recs = $app.findRecordsByFilter('vendas', 'lote_id = {:lote}', 'data', 3000, 0, {
          lote: loteId,
        })
        let soma = 0
        let descontos = 0
        const porCanal = {}
        for (let j = 0; j < recs.length; j++) {
          const v = Number(recs[j].get('valor') || 0)
          soma += v
          descontos += Number(recs[j].get('desconto') || 0)
          const c = String(recs[j].get('canal') || '')
          porCanal[c] = (porCanal[c] || 0) + v
        }
        return e.json(200, {
          success: true,
          lote_id: loteId,
          total: recs.length,
          soma_valor: Math.round(soma * 100) / 100,
          soma_descontos: Math.round(descontos * 100) / 100,
          por_canal: porCanal,
        })
      } catch (err) {
        return e.json(500, { error: 'falha ao ler lote', detalhe: String(err) })
      }
    }

    // ---- modo exclusão de lote (limpeza/reprocesso manual) ----
    if (body.delete_lote === true) {
      let removidos = 0
      try {
        const antigos = $app.findRecordsByFilter('vendas', 'lote_id = {:lote}', '', 3000, 0, {
          lote: loteId,
        })
        for (let j = 0; j < antigos.length; j++) {
          $app.delete(antigos[j])
          removidos++
        }
      } catch (err) {
        return e.json(500, { error: 'falha ao remover lote', detalhe: String(err) })
      }
      return e.json(200, { success: true, lote_id: loteId, removidos: removidos })
    }

    if (itens.length === 0 || itens.length > 2000) {
      return e.json(400, { error: 'vendas deve ter entre 1 e 2000 itens' })
    }

    // ---- valida itens antes de tocar no banco ----
    const canaisValidos = ['Mesa', 'Balcão', 'Delivery', 'Comanda']
    const descontoOrigensValidas = ['IFood', 'Estabelecimento']
    const erros = []
    const preparados = []
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i] || {}
      const canal = String(it.canal || '').trim()
      const tipoOperacao = String(it.tipo_operacao || 'Venda').trim() || 'Venda'
      const descontoOrigem = String(it.desconto_origem || '').trim()
      const valor = Number(it.valor)
      const desconto =
        it.desconto === undefined || it.desconto === null || it.desconto === ''
          ? 0
          : Number(it.desconto)
      const descontoIfood =
        it.desconto_ifood === undefined || it.desconto_ifood === null || it.desconto_ifood === ''
          ? 0
          : Number(it.desconto_ifood)
      const descontoLoja =
        it.desconto_loja === undefined || it.desconto_loja === null || it.desconto_loja === ''
          ? 0
          : Number(it.desconto_loja)

      if (canaisValidos.indexOf(canal) === -1)
        erros.push('item ' + i + ': canal inválido (' + canal + ')')
      if (tipoOperacao !== 'Venda' && tipoOperacao !== 'Outras Receitas')
        erros.push('item ' + i + ': tipo_operacao deve ser Venda ou Outras Receitas')
      if (descontoOrigem && descontoOrigensValidas.indexOf(descontoOrigem) === -1)
        erros.push('item ' + i + ': desconto_origem deve ser IFood ou Estabelecimento')
      if (!(valor >= 0)) erros.push('item ' + i + ': valor deve ser >= 0')
      if (!(desconto >= 0)) erros.push('item ' + i + ': desconto deve ser >= 0')
      if (!(descontoIfood >= 0)) erros.push('item ' + i + ': desconto_ifood deve ser >= 0')
      if (!(descontoLoja >= 0)) erros.push('item ' + i + ': desconto_loja deve ser >= 0')
      if (
        desconto > 0 &&
        descontoIfood + descontoLoja > 0 &&
        Math.abs(descontoIfood + descontoLoja - desconto) > 0.02
      )
        erros.push(
          'item ' +
            i +
            ': desconto_ifood + desconto_loja deve bater com desconto (±0,02) quando ambos informados',
        )
      const hora = String(it.hora || '').trim()
      if (hora && !/^\d{2}:\d{2}$/.test(hora)) erros.push('item ' + i + ': hora deve ser HH:MM')

      preparados.push({
        numero_pedido: String(it.numero_pedido || '').trim(),
        id_ped: String(it.id_ped || '').trim(),
        canal: canal,
        canal_detalhe: String(it.canal_detalhe || '').trim(),
        origem_pedido:
          it.origem_pedido === undefined || it.origem_pedido === null || it.origem_pedido === ''
            ? 0
            : Number(it.origem_pedido),
        modalidade: String(it.modalidade || '').trim(),
        tipo_operacao: tipoOperacao,
        valor: valor,
        desconto: desconto,
        desconto_ifood: descontoIfood,
        desconto_loja: descontoLoja,
        desconto_split_fonte: String(it.desconto_split_fonte || '').trim(),
        desconto_origem: descontoOrigem,
        cliente: String(it.cliente || '').trim(),
        bandeira: String(it.bandeira || '').trim(),
        funcionario: String(it.funcionario || '').trim(),
        turno: String(it.turno || '').trim(),
        caixa: String(it.caixa || '').trim(),
        display_id_ifood: String(it.display_id_ifood || '').trim(),
        id_ifood: String(it.id_ifood || '').trim(),
        hora: hora,
        observacao: String(it.observacao || '').trim(),
      })
    }
    if (erros.length > 0) {
      return e.json(400, { error: 'validação falhou', erros: erros })
    }

    // ---- gravação: substitui o lote ----
    let substituidos = 0
    let inseridos = 0
    const diffNovas = []
    const diffAlteradas = []
    let diffIguaisCount = 0
    let diffNovasTotal = 0
    let diffAlteradasTotal = 0

    try {
      const col = $app.findCollectionByNameOrId('vendas')
      const antigos = $app.findRecordsByFilter('vendas', 'lote_id = {:lote}', '', 3000, 0, {
        lote: loteId,
      })
      const preserva = {}
      const preservaMV = {}
      const antigosMap = {}
      function ehSintetico(np) {
        return !np || np.indexOf('R58-') === 0
      }
      for (let j = 0; j < antigos.length; j++) {
        const a = antigos[j]
        const npA = String(a.get('numero_pedido') || '')
        const modA = String(a.get('modalidade') || '')
        const keyA = npA + '|' + modA
        const entry = {
          np: npA,
          sintetico: ehSintetico(npA),
          id_ped: a.get('id_ped') || '',
          observacao: a.get('observacao') || '',
          ativo: a.get('ativo'),
          motivo_exclusao: a.get('motivo_exclusao') || '',
          display_id_ifood: a.get('display_id_ifood') || '',
          id_ifood: a.get('id_ifood') || '',
          desconto_ifood: Number(a.get('desconto_ifood') || 0),
          desconto_loja: Number(a.get('desconto_loja') || 0),
        }
        preserva[keyA] = entry
        preservaFonte[keyA] = String(a.get('desconto_split_fonte') || '')
        const kMV = modA + '|' + Number(a.get('valor') || 0)
        if (!preservaMV[kMV]) preservaMV[kMV] = []
        preservaMV[kMV].push(entry)

        // Snapshot dos campos rastreados do registro antigo para o diff
        antigosMap[keyA] = {
          valor: Number(a.get('valor') || 0),
          modalidade: modA,
          cliente: String(a.get('cliente') || ''),
          bandeira: String(a.get('bandeira') || ''),
          origem: Number(a.get('origem_pedido') || 0),
          ativo: a.get('ativo') !== false,
        }

        $app.delete(a)
        substituidos++
      }
      const claimed = {}
      for (let k = 0; k < preparados.length; k++) {
        const p = preparados[k]
        let ant = preserva[p.numero_pedido + '|' + p.modalidade]
        if (!ant) {
          const lista = preservaMV[p.modalidade + '|' + Number(p.valor || 0)] || []
          if (lista.length === 1) {
            ant = lista[0]
            lista.length = 0 // CONSOME o candidato: 2ª linha idêntica não adota o mesmo np (colisão de índice único)
          }
        }
        if (ant) {
          if (ehSintetico(p.numero_pedido) && !ant.sintetico) {
            p.numero_pedido = ant.np
            p.id_ped = ant.id_ped || p.id_ped
          }
          const herda = ant.sintetico || ant.np === p.numero_pedido
          if (herda) {
            if (!p.display_id_ifood && ant.display_id_ifood)
              p.display_id_ifood = ant.display_id_ifood
            if (!p.id_ifood && ant.id_ifood) p.id_ifood = ant.id_ifood
            // GUARD ANTI-PISO (plano split nov/26, E1-continuação 07/11): re-captura
            // NUNCA reverte um refinamento do XLSX. A FONTE do split antigo decide:
            // fonte 'xlsx' (refinador descdiv) → refinamento vence (split E fonte
            // preservados, descarte do local anotado); fonte 'local'/vazia → o payload
            // novo vence INTEIRO (a derivação local é a régua padrão e pode ser
            // corrigida pela própria captura — sem preencher campo vazio do antigo,
            // que contaminaria o local com split antigo).
            const antTemSplit =
              Number(ant.desconto_ifood || 0) > 0 || Number(ant.desconto_loja || 0) > 0
            const antFonteXlsx =
              String(preservaFonte[p.numero_pedido + '|' + p.modalidade] || '') === 'xlsx'
            if (antTemSplit && antFonteXlsx) {
              const localIfood = p.desconto_ifood
              const localLoja = p.desconto_loja
              p.desconto_ifood = ant.desconto_ifood
              p.desconto_loja = ant.desconto_loja
              p.desconto_split_fonte = 'xlsx'
              if (localIfood !== p.desconto_ifood || localLoja !== p.desconto_loja) {
                descartesSplitLocal++
                if (descartesSplitLocal <= 10) {
                  descartesSplitLog.push(
                    p.numero_pedido +
                      '|' +
                      p.modalidade +
                      ' mantém refinamento XLSX (' +
                      ant.desconto_ifood +
                      '/' +
                      ant.desconto_loja +
                      ') em vez do local (' +
                      localIfood +
                      '/' +
                      localLoja +
                      ')',
                  )
                }
              }
            }
            if (!p.observacao && ant.observacao) p.observacaoPreservada = ant.observacao
            if (ant.ativo === false) {
              p.ativoPreservado = false
              p.motivoPreservado = ant.motivo_exclusao
            }
          }
        }
        if (p.numero_pedido) {
          const chaveUnica = p.numero_pedido + '|' + p.modalidade
          if (claimed[chaveUnica]) {
            p.numero_pedido = 'R58-' + k // desambigua: 2ª linha idêntica do MESMO payload não pode adotar/adotada np já usado
          }
          claimed[chaveUnica] = true
        }

        // Determina ativo efetivo da venda gravada
        const ativoFinal = p.ativoPreservado === false ? false : true

        // DIFF por venda: chaveada por numero_pedido + modalidade
        const chaveDiff = p.numero_pedido + '|' + p.modalidade
        const oldRec = antigosMap[chaveDiff]
        if (!oldRec) {
          diffNovasTotal++
          if (diffNovas.length < 50) {
            diffNovas.push({
              key: chaveDiff,
              campos_alterados: ['valor', 'modalidade', 'cliente', 'bandeira', 'origem', 'ativo'],
              de: null,
              para: {
                valor: p.valor,
                modalidade: p.modalidade,
                cliente: p.cliente,
                bandeira: p.bandeira,
                origem: p.origem_pedido,
                ativo: ativoFinal,
              },
            })
          }
        } else {
          // Campos rastreados: valor, modalidade, cliente, bandeira, origem (origem_pedido) e ativo
          const camposAlterados = []
          const deVal = {}
          const paraVal = {}

          if (Number(oldRec.valor || 0) !== Number(p.valor || 0)) {
            camposAlterados.push('valor')
            deVal.valor = oldRec.valor
            paraVal.valor = p.valor
          }
          if (String(oldRec.modalidade || '') !== String(p.modalidade || '')) {
            camposAlterados.push('modalidade')
            deVal.modalidade = oldRec.modalidade
            paraVal.modalidade = p.modalidade
          }
          if (String(oldRec.cliente || '') !== String(p.cliente || '')) {
            camposAlterados.push('cliente')
            deVal.cliente = oldRec.cliente
            paraVal.cliente = p.cliente
          }
          if (String(oldRec.bandeira || '') !== String(p.bandeira || '')) {
            camposAlterados.push('bandeira')
            deVal.bandeira = oldRec.bandeira
            paraVal.bandeira = p.bandeira
          }
          if (Number(oldRec.origem || 0) !== Number(p.origem_pedido || 0)) {
            camposAlterados.push('origem')
            deVal.origem = oldRec.origem
            paraVal.origem = p.origem_pedido
          }
          if (Boolean(oldRec.ativo) !== Boolean(ativoFinal)) {
            camposAlterados.push('ativo')
            deVal.ativo = oldRec.ativo
            paraVal.ativo = ativoFinal
          }

          if (camposAlterados.length > 0) {
            diffAlteradasTotal++
            if (diffAlteradas.length < 50) {
              diffAlteradas.push({
                key: chaveDiff,
                campos_alterados: camposAlterados,
                de: deVal,
                para: paraVal,
              })
            }
          } else {
            diffIguaisCount++
          }
        }

        const rec = new Record(col)
        rec.set('ativo', true)
        rec.set('filial', filialId)
        rec.set('data', dataStr)
        rec.set('numero_pedido', p.numero_pedido)
        rec.set('id_ped', p.id_ped)
        rec.set('canal', p.canal)
        rec.set('canal_detalhe', p.canal_detalhe)
        rec.set('origem_pedido', p.origem_pedido)
        rec.set('modalidade', p.modalidade)
        rec.set('tipo_operacao', p.tipo_operacao)
        rec.set('valor', p.valor)
        rec.set('desconto', p.desconto)
        rec.set('desconto_ifood', p.desconto_ifood || 0)
        rec.set('desconto_loja', p.desconto_loja || 0)
        rec.set('desconto_split_fonte', p.desconto_split_fonte || 'local')
        if (p.desconto_origem) rec.set('desconto_origem', p.desconto_origem)
        rec.set('cliente', p.cliente)
        rec.set('bandeira', p.bandeira)
        rec.set('funcionario', p.funcionario)
        rec.set('turno', p.turno)
        rec.set('caixa', p.caixa)
        rec.set('display_id_ifood', p.display_id_ifood)
        rec.set('id_ifood', p.id_ifood)
        if (p.hora) rec.set('hora', p.hora)
        rec.set('lote_id', loteId)
        rec.set('validado', false)
        const obsFinal = p.observacao || p.observacaoPreservada || ''
        if (obsFinal) rec.set('observacao', obsFinal)
        if (p.ativoPreservado === false) {
          rec.set('ativo', false)
          if (p.motivoPreservado) rec.set('motivo_exclusao', p.motivoPreservado)
        }
        $app.save(rec)
        inseridos++
      }
    } catch (err) {
      return e.json(500, { error: 'falha ao gravar lote', detalhe: String(err) })
    }

    // ---- logging em PT-BR (à prova de falhas) ----
    try {
      console.log(
        '[Vendas Ingest] Lote ' +
          loteId +
          ' processado com sucesso. Data: ' +
          dataStr +
          ', Filial: ' +
          filial +
          ' | Contagens diff: ' +
          diffNovasTotal +
          ' novas, ' +
          diffAlteradasTotal +
          ' alteradas, ' +
          diffIguaisCount +
          ' iguais (inseridos: ' +
          inseridos +
          ', substituidos: ' +
          substituidos +
          ')',
      )
      const limiteLogAlteradas = Math.min(diffAlteradas.length, 20)
      for (let m = 0; m < limiteLogAlteradas; m++) {
        const itemAlt = diffAlteradas[m]
        const detalheCampos = []
        for (let c = 0; c < itemAlt.campos_alterados.length; c++) {
          const cNome = itemAlt.campos_alterados[c]
          const deStr =
            itemAlt.de && itemAlt.de[cNome] !== undefined
              ? JSON.stringify(itemAlt.de[cNome])
              : 'indefinido'
          const paraStr =
            itemAlt.para && itemAlt.para[cNome] !== undefined
              ? JSON.stringify(itemAlt.para[cNome])
              : 'indefinido'
          detalheCampos.push(cNome + ': ' + deStr + ' -> ' + paraStr)
        }
        console.log(
          '[Vendas Ingest] Alterada [' +
            (m + 1) +
            '/' +
            diffAlteradasTotal +
            '] chave=' +
            itemAlt.key +
            ' | ' +
            detalheCampos.join(', '),
        )
      }
    } catch (logErr) {
      // Falha de log intencionalmente ignorada para nunca afetar o resultado da ingestão
    }

    return e.json(200, {
      success: true,
      lote_id: loteId,
      filial: filial,
      data: dataStr,
      inseridos: inseridos,
      substituidos: substituidos,
      diff: {
        novas: diffNovasTotal,
        alteradas: diffAlteradasTotal,
        iguais: diffIguaisCount,
        itens_novas: diffNovas,
        itens_alteradas: diffAlteradas,
        truncado_novas: diffNovasTotal > 50,
        truncado_alteradas: diffAlteradasTotal > 50,
      },
      guard_anti_piso: {
        descartes_split_local: descartesSplitLocal,
        log: descartesSplitLog,
      },
    })
  },
  // Sem $apis.requireAuth: autenticação é feita pelo header X-IfToken ou ?token=.
)
