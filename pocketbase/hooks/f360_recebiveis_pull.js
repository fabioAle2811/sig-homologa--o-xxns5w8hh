// Server-side route: POST /backend/v1/f360/recebiveis-pull
// Conciliação de Vendas (Nível 2) — puxa as PARCELAS DE CARTÕES do F360
// (box direito do funil) e grava na coleção recebiveis.
//
//   1. LOGIN PublicLoginAPI/DoLogin (segredo F360_API_KEY).
//   2. GET ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes
//      tipoDatas=venda, camposAdicionais=True, janela 7 dias, paginado (1000/pág).
//      OVERRIDE: body {inicio:"YYYY-MM-DD", fim:"YYYY-MM-DD"} — janela manual
//      (a janela default é calculada em UTC e pode comer o dia 01 de BRT).
//   3. Para cada parcela: resolve filial pelo CNPJ da empresa (DadosDoCartao.
//      Empresa.Inscricao), extrai NSU/cod autorização (1ª venda do array),
//      cupom PDV (DadosDoCartao.NumeroPedido).
//   4. Upsert por parcela_id_f360 (idempotente — re-pull atualiza campos
//      mutáveis: status/liquidação/taxa, mas NUNCA sobrescreve match_*).
//   5. Também puxa ParcelasDeTitulos (receita) — títulos a receber (parcelamento).
//
// Cron: 9h30 e 01h00 de Brasília (12h30/04h00 UTC) — pedido do Fábio em
// 09/10: o tick noturno às 01h pega o DIA FECHADO (21h30 pegava dia em
// andamento). Defasado do pull de NFs (8h/20h) e do extrato (9h/21h).
// Read/write só em recebiveis.
// Orçamento de tempo: 24s por execução; o que não couber fica pro próximo pull.
routerAdd(
  'POST',
  '/backend/v1/f360/recebiveis-pull',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const BUDGET = 24000

    function remaining() {
      const r = (BUDGET - (Date.now() - START)) / 1000
      return r > 1 ? r : 1
    }
    function outOfTime() {
      return Date.now() - START > BUDGET - 4000
    }

    function decodeCharcodes(s) {
      if (!s || !/^[\d,\s]+$/.test(String(s).substring(0, 40))) return s
      try {
        const parts = String(s).split(',')
        let out = ''
        for (let i = 0; i < parts.length; i++) {
          if (parts[i] !== '') out += String.fromCharCode(parseInt(parts[i], 10))
        }
        if (out.charCodeAt(0) === 0xfeff) out = out.substring(1)
        return out
      } catch (_) {
        return s
      }
    }

    function parseRes(res) {
      if (!res) return null
      try {
        if (res.json) return res.json
      } catch (_) {}
      const body = decodeCharcodes(String(res.body || ''))
      if (!body) return null
      try {
        return JSON.parse(body)
      } catch (_) {
        return null
      }
    }

    function fmtDate(d) {
      return (
        d.getFullYear() +
        '-' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getDate()).padStart(2, '0')
      )
    }

    function num(v) {
      if (v === null || v === undefined || v === '') return 0
      const n = parseFloat(String(v).replace(',', '.'))
      return isNaN(n) ? 0 : n
    }

    function dateOnly(s) {
      const m = String(s || '').match(/\d{4}-\d{2}-\d{2}/)
      return m ? m[0] : ''
    }

    // CNPJ com pontuação → dígitos; rótulo de filial
    const FILIAIS_CNPJ = {
      23875111000147: 'Santo Disco', // UnaBuona / Santo Disco Pizzaria
      26894096000172: 'Spazio',
      68073996000107: 'BSide',
    }
    function resolveFilialLabel(cnpj) {
      const d = String(cnpj || '').replace(/\D/g, '')
      return FILIAIS_CNPJ[d] || ''
    }

    function stripAccents(s) {
      const map = {
        á: 'a',
        à: 'a',
        ã: 'a',
        â: 'a',
        ä: 'a',
        é: 'e',
        è: 'e',
        ê: 'e',
        ë: 'e',
        í: 'i',
        ì: 'i',
        î: 'i',
        ï: 'i',
        ó: 'o',
        ò: 'o',
        õ: 'o',
        ô: 'o',
        ö: 'o',
        ú: 'u',
        ù: 'u',
        û: 'u',
        ü: 'u',
        ç: 'c',
        ñ: 'n',
      }
      const str = String(s || '').toLowerCase()
      let out = ''
      for (let i = 0; i < str.length; i++) {
        const ch = str[i]
        out += map[ch] !== undefined ? map[ch] : ch
      }
      return out
    }

    function normFilialText(s) {
      const noAcc = stripAccents(s)
      return noAcc.replace(/[^a-z0-9]/g, '')
    }

    // Lookup de filiais carregado uma vez por run
    const filiaisLookup = []
    try {
      const rawFiliais = $app.findRecordsByFilter('filiais', '', '', 0, 0) || []
      for (let fi = 0; fi < rawFiliais.length; fi++) {
        const fRec = rawFiliais[fi]
        const fId = String(fRec.id || '').trim()
        if (!fId) continue
        const fCnpjDigits = String(fRec.getString('cnpj') || '').replace(/\D/g, '')
        const fNome = String(fRec.getString('nome') || '').trim()
        filiaisLookup.push({
          id: fId,
          nome: fNome,
          cnpjDigits: fCnpjDigits,
          normNome: normFilialText(fNome),
        })
      }
    } catch (errFil) {
      console.log('[f360_recebiveis_pull] Falha ao carregar filiais para lookup: ' + String(errFil))
    }

    function resolveFilialId(cnpj, label) {
      const cnpjDigits = String(cnpj || '').replace(/\D/g, '')
      const exactLabel = String(label || '').trim()

      // Prioridade 1: casamento de CNPJ da empresa (só dígitos) contra o campo cnpj dos registros de filiais
      if (cnpjDigits) {
        for (let i = 0; i < filiaisLookup.length; i++) {
          if (filiaisLookup[i].cnpjDigits && filiaisLookup[i].cnpjDigits === cnpjDigits) {
            return filiaisLookup[i].id
          }
        }
      }

      // Prioridade 2: casamento do rótulo resolvido contra o campo nome
      if (exactLabel) {
        for (let j = 0; j < filiaisLookup.length; j++) {
          if (filiaisLookup[j].nome === exactLabel) {
            return filiaisLookup[j].id
          }
        }
      }

      // Prioridade 3: formas normalizadas de ambas as strings (ignorar maiúsculas/minúsculas, acentos e espaços extras)
      const normLabel = normFilialText(exactLabel)
      if (normLabel) {
        for (let l = 0; l < filiaisLookup.length; l++) {
          const targetNorm = filiaisLookup[l].normNome
          if (
            targetNorm &&
            (targetNorm === normLabel ||
              targetNorm.indexOf(normLabel) >= 0 ||
              normLabel.indexOf(targetNorm) >= 0)
          ) {
            return filiaisLookup[l].id
          }
        }
      }

      return ''
    }

    function firstVenda(dc) {
      try {
        const vs = dc && dc.Vendas
        if (vs && vs.length > 0) return vs[0] || {}
      } catch (_) {}
      return {}
    }

    function parcelaToRecord(p) {
      const dc = p.DadosDoCartao || {}
      const v0 = firstVenda(dc)
      const emp = dc.Empresa || {}
      const ap = p.ApuracaoTaxas || {}
      const cupom =
        dc.NumeroPedido || (dc.DadosDoCupomPDV ? dc.DadosDoCupomPDV.NumeroDoCupom : '') || ''
      return {
        parcela_id_f360: String(p.ParcelaId || ''),
        filial: '',
        registro: String(p.Registro || 'Parcela de Cartão'),
        tipo: String(p.Tipo || ''),
        adquirente: String(dc.Adquirente || ''),
        bandeira: String(dc.Bandeira || ''),
        modalidade: String(p.Modalidade || dc.Modalidade || ''),
        nsu: v0.NSU !== undefined && v0.NSU !== null && v0.NSU !== '' ? String(v0.NSU) : '',
        cod_autorizacao: String(v0.CodigoAutorizacao || ''),
        numero_pedido_pdv: String(cupom),
        total_parcelas: num(dc.TotalDeParcelas),
        numero_parcela: String(p.Numero || ''),
        data_venda: dateOnly(dc.DataDaVenda),
        data_apresentacao: dateOnly(dc.DataDeApresentacao),
        vencimento: dateOnly(p.Vencimento),
        liquidacao: dateOnly(p.Liquidacao),
        valor_bruto: num(p.ValorBruto),
        valor_liquido: num(p.ValorLiquido),
        taxa: num(p.Taxa),
        pct_taxa_acordo: num(ap.PercentualTaxaAcordo),
        pct_taxa_realizado: num(ap.PercentualTaxaRealizado),
        conta_f360: String(p.Conta || ''),
        empresa_cnpj: String(emp.Inscricao || ''),
        status_f360: String(p.Status || ''),
        conciliada_com_extrato: String(p.ConciliadaComExtrato || '') === 'true',
        conciliada_com_pdv: String(dc.ConciliadoComPDV || '') === 'true',
        bruto_json: p,
        lote_id: 'f360-rec-' + fmtDate(new Date(Date.now() - 3 * 3600 * 1000)),
      }
    }

    // ---- LOGIN ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (_) {
      apiKey = ''
    }
    if (!apiKey) {
      try {
        apiKey = $secrets.get('F360_API_KEY') || ''
      } catch (_) {
        apiKey = ''
      }
    }
    if (!apiKey) {
      return e.json(200, { success: false, error: 'F360_API_KEY ausente.' })
    }

    let jwt = ''
    try {
      const loginRes = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: remaining(),
      })
      const lj = parseRes(loginRes)
      jwt = String((lj && (lj.Token || lj.token)) || '')
    } catch (_) {
      jwt = ''
    }
    if (!jwt) {
      return e.json(200, {
        success: false,
        step: 'login',
        error: 'Falha ao autenticar com o F360.',
      })
    }

    // ---- JANELA: 7 dias (UTC) ou override do body ----
    const body = e.requestInfo().body || {}
    let inicio = String(body.inicio || '').trim()
    let fim = String(body.fim || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) {
      const today = new Date()
      const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
      inicio = fmtDate(sevenAgo)
      fim = fmtDate(today)
    }

    const report = {
      success: true,
      periodo: { inicio: inicio, fim: fim },
      cartoes: { recebidos: 0, criados: 0, atualizados: 0, sem_filial: 0, erros: 0, paginas: 0 },
      titulos: { recebidos: 0, criados: 0, atualizados: 0, sem_filial: 0, erros: 0, paginas: 0 },
      pendentes_proximo_pull: 0,
      error: '',
    }

    let col = null
    try {
      col = $app.findCollectionByNameOrId('recebiveis')
    } catch (err) {
      return e.json(200, {
        success: false,
        error: 'Coleção recebiveis não existe (rodar migração 0190).',
      })
    }

    function upsertParcela(p, stats) {
      const rec = parcelaToRecord(p)
      if (!rec.parcela_id_f360) {
        stats.erros++
        return
      }
      let existing = null
      try {
        const found = $app.findRecordsByFilter(
          'recebiveis',
          'parcela_id_f360 = "' + rec.parcela_id_f360.replace(/"/g, '') + '"',
          '',
          1,
          0,
        )
        if (found && found.length > 0) existing = found[0]
      } catch (_) {
        existing = null
      }

      if (!existing) {
        const label = resolveFilialLabel(rec.empresa_cnpj)
        const filialId = resolveFilialId(rec.empresa_cnpj, label)
        if (!filialId) {
          stats.sem_filial++
          console.log(
            '[f360_recebiveis_pull] Falha na resolução de filial: parcela_id="' +
              rec.parcela_id_f360 +
              '", empresa_cnpj="' +
              rec.empresa_cnpj +
              '", rotulo="' +
              label +
              '" — registro não criado.',
          )
          return
        }
        rec.filial = filialId
      }

      try {
        if (existing) {
          const existingFilial = String(existing.get('filial') || '').trim()
          if (!existingFilial) {
            const labelUpdate = resolveFilialLabel(rec.empresa_cnpj)
            const filialIdUpdate = resolveFilialId(rec.empresa_cnpj, labelUpdate)
            if (!filialIdUpdate) {
              stats.sem_filial++
              console.log(
                '[f360_recebiveis_pull] Falha na resolução de filial (update): parcela_id="' +
                  rec.parcela_id_f360 +
                  '", empresa_cnpj="' +
                  rec.empresa_cnpj +
                  '", rotulo="' +
                  labelUpdate +
                  '" — registro não atualizado.',
              )
              return
            }
            existing.set('filial', filialIdUpdate)
          }

          // update: campos mutáveis do F360; NUNCA tocar match_* e filial mantida intocada se já preenchida
          existing.set('status_f360', rec.status_f360)
          existing.set('conciliada_com_extrato', rec.conciliada_com_extrato)
          existing.set('conciliada_com_pdv', rec.conciliada_com_pdv)
          existing.set('liquidacao', rec.liquidacao)
          existing.set('vencimento', rec.vencimento)
          existing.set('taxa', rec.taxa)
          existing.set('valor_bruto', rec.valor_bruto)
          existing.set('valor_liquido', rec.valor_liquido)
          existing.set('pct_taxa_acordo', rec.pct_taxa_acordo)
          existing.set('pct_taxa_realizado', rec.pct_taxa_realizado)
          existing.set('bruto_json', rec.bruto_json)
          $app.save(existing)
          stats.atualizados++
        } else {
          const novo = new Record(col)
          for (const k in rec) {
            novo.set(k, rec[k])
          }
          $app.save(novo)
          stats.criados++
        }
      } catch (err) {
        console.log(
          '[f360_recebiveis_pull] Erro no save da parcela "' +
            rec.parcela_id_f360 +
            '": ' +
            String(err),
        )
        // fallback: retenta o save sem o bruto_json (pode estourar tamanho no banco)
        try {
          if (existing) {
            existing.set('bruto_json', null)
            $app.save(existing)
            stats.atualizados++
          } else {
            const nb = new Record(col)
            for (const k3 in rec) {
              if (k3 !== 'bruto_json') nb.set(k3, rec[k3])
            }
            $app.save(nb)
            stats.criados++
          }
        } catch (err2) {
          console.log(
            '[f360_recebiveis_pull] Erro no fallback da parcela "' +
              rec.parcela_id_f360 +
              '": ' +
              String(err2),
          )
          stats.erros++
        }
      }
    }

    // ---- PULL CARTÕES (paginado, tipo=ambos) ----
    let pagina = 1
    let totalPaginas = 1
    while (pagina <= totalPaginas) {
      if (outOfTime()) {
        report.pendentes_proximo_pull = 1
        break
      }
      let result = null
      try {
        const res = $http.send({
          url:
            'https://financas.f360.com.br/ParcelasDeCartoesPublicAPI/ListarParcelasDeCartoes' +
            '?pagina=' +
            pagina +
            '&tipo=ambos&inicio=' +
            encodeURIComponent(inicio) +
            '&fim=' +
            encodeURIComponent(fim) +
            '&tipoDatas=venda&camposAdicionais=True',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          timeout: remaining(),
        })
        const j = parseRes(res)
        result = j && j.Result ? j.Result : null
      } catch (err) {
        report.cartoes.erros++
        break
      }
      if (!result) break
      totalPaginas = result.QuantidadeDePaginas || 1
      report.cartoes.paginas = pagina
      const parcelas = result.Parcelas || []
      for (let i = 0; i < parcelas.length; i++) {
        report.cartoes.recebidos++
        upsertParcela(parcelas[i], report.cartoes)
      }
      pagina++
    }

    // ---- PULL TÍTULOS (receita, 1ª página) ----
    if (!outOfTime()) {
      try {
        const res = $http.send({
          url:
            'https://financas.f360.com.br/ParcelasDeTituloPublicAPI/ListarParcelasDeTitulos' +
            '?pagina=1&tipo=receita&inicio=' +
            encodeURIComponent(inicio) +
            '&fim=' +
            encodeURIComponent(fim) +
            '&tipoDatas=Vencimento',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          timeout: remaining(),
        })
        const j = parseRes(res)
        const result = j && j.Result ? j.Result : null
        if (result) {
          const parcelas = result.Parcelas || []
          for (let i = 0; i < parcelas.length; i++) {
            report.titulos.recebidos++
            upsertParcela(parcelas[i], report.titulos)
          }
        }
      } catch (err) {
        report.titulos.erros++
      }
    }

    console.log(
      '[f360_recebiveis_pull] cartoes=' +
        report.cartoes.recebidos +
        ' (+' +
        report.cartoes.criados +
        '/~' +
        report.cartoes.atualizados +
        ')' +
        ' titulos=' +
        report.titulos.recebidos +
        ' (+' +
        report.titulos.criados +
        '/~' +
        report.titulos.atualizados +
        ')' +
        ' sem_filial=' +
        (report.cartoes.sem_filial + report.titulos.sem_filial) +
        ' (cartoes=' +
        report.cartoes.sem_filial +
        ', titulos=' +
        report.titulos.sem_filial +
        ')' +
        ' erros=' +
        (report.cartoes.erros + report.titulos.erros),
    )
    return e.json(200, report)
  },
  $apis.requireAuth(),
)

// ---- Cron: gatilho burro às 9h30 e 01h00 de Brasília (12h30/04h00 UTC) ----
// 01h00 BRT = 04:00 UTC (mesmo dia) — pega o dia anterior FECHADO.
cronAdd('f360_recebiveis_pull', '30 4,12 * * *', () => {
  try {
    let baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
    baseUrl = String(baseUrl).replace(/\/+$/, '')

    let suToken = ''
    try {
      suToken = $secrets.get('PB_SUPERUSER_TOKEN') || ''
    } catch (_) {
      suToken = ''
    }
    if (!suToken) {
      console.log('[f360_recebiveis_pull cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }

    const res = $http.send({
      url: baseUrl + '/backend/v1/f360/recebiveis-pull',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: suToken,
      },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[f360_recebiveis_pull cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[f360_recebiveis_pull cron] Erro: ' + String(err))
  }
})
