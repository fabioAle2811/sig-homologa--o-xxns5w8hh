// Server-side route: POST /backend/v1/f360/extrato-pull
// Caminho 1 — Conciliação bancária via API pública do F360 (Open Finance dele).
// O F360 já recebe os extratos dos bancos (Sicredi/Santander) via Pluggy e expõe
// o resultado pela API pública. Este hook puxa e grava em movimentos_extrato,
// no MESMO formato da importação OFX manual (extrato_import_batch.js):
//   - hash determinístico idêntico (conta|data|valor|tipo|descricao|doc)
//   - filtro D0 (movimento do dia corrente ignorado — dados intraday mudam)
//   - tipo por sinal: Valor >= 0 → Credito, < 0 → Debito (valor absoluto)
//
// Fluxo:
//   1. LOGIN PublicLoginAPI/DoLogin (segredo F360_API_KEY).
//   2. GET ContaBancariaPublicAPI/ListarContasBancarias → contas Conta Corrente.
//   3. Mapeia F360 → contas_pagamento do SIGGSD pelo NÚMERO da conta
//      (dígitos, match por prefixo; ambiguidade → pula e reporta).
//   4. POST ExtratoBancarioPublicAPI/ObterExtratoBancario por conta mapeada
//      (janela de 7 dias, Sintetico, paginação até QuantidadeDePaginas).
//   5. Grava com dedupe: hash (re-pull idempotente) + guarda fuzzy contra
//      movimentos manuais (OFX/CSV/XLSX) com mesmo conta+data+valor+tipo —
//      protege a transição OFX→F360 de duplicar lançamentos.
//
// Cron: 9h e 21h de Brasília (12h/22h UTC) — defasado do pull de NFs (8h/20h).
// Orçamento de tempo: 24s por execução; o que não couber fica para o próximo.
routerAdd(
  'POST',
  '/backend/v1/f360/extrato-pull',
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

    function digitsOnly(s) {
      return String(s || '').replace(/\D/g, '')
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

    // Data corrente em America/Sao_Paulo (UTC-3), igual ao extrato_import_batch
    function todaySP() {
      const sp = new Date(Date.now() - 3 * 60 * 60 * 1000)
      return (
        sp.getUTCFullYear() +
        '-' +
        String(sp.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(sp.getUTCDate()).padStart(2, '0')
      )
    }

    function normalizeDescricao(d) {
      let s = String(d || '').toUpperCase()
      if (typeof s.normalize === 'function') {
        s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      }
      return s
        .replace(/[^A-Z0-9 ]+/g, ' ') // pontuação/hífens viram espaço (OFX usa '-' e F360 espaço)
        .replace(/\s+/g, ' ')
        .trim()
    }

    function computeHash(cId, dtStr, valNum, tip, desc, doc) {
      // Concatenação determinística normalizada:
      // - conta_id: id da conta
      // - data: YYYY-MM-DD
      // - valor: Math.abs(valNum).toFixed(2) -> valor ABSOLUTO para colidir transações OFX (-186.72) e F360 (+186.72)
      // - tipo: tipo normalizado (Credito ou Debito) mantendo distinção entre entradas e saídas no mesmo dia
      // - descricao: uppercase, sem acentos, colapsando espaços múltiplos
      // - doc: documento com trim
      const valAbs = Math.abs(valNum).toFixed(2)
      const descNorm = normalizeDescricao(desc)
      const docClean = String(doc || '').trim()
      const rawString = [cId, dtStr, valAbs, tip, descNorm, docClean].join('|')
      if (typeof $security !== 'undefined' && typeof $security.sha256 === 'function') {
        return $security.sha256(rawString)
      }
      if (typeof $security !== 'undefined' && typeof $security.md5 === 'function') {
        return $security.md5(rawString)
      }
      return rawString
    }

    const report = {
      success: true,
      periodo: {},
      contas_f360_corrente: 0,
      mapeadas: [],
      sem_conta_siggsd: [],
      ambiguas: [],
      per_account: [],
      criados: 0,
      duplicados_hash: 0,
      fuzzy_ofx: 0,
      d0_ignorados: 0,
      erros: 0,
      pendentes_proximo_pull: 0,
      error: '',
    }

    try {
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
        report.success = false
        report.error = 'F360_API_KEY ausente.'
        return e.json(200, report)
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
      } catch (err) {
        report.success = false
        report.error = 'Falha ao autenticar com o F360.'
        return e.json(200, report)
      }
      if (!jwt) {
        report.success = false
        report.error = 'Login F360 sem token na resposta.'
        return e.json(200, report)
      }

      // ---- CONTAS F360 (só Conta Corrente) ----
      let contasF360 = []
      try {
        const contasRes = $http.send({
          url: 'https://financas.f360.com.br/ContaBancariaPublicAPI/ListarContasBancarias',
          method: 'GET',
          headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
          timeout: remaining(),
        })
        const cj = parseRes(contasRes)
        const raw = cj && cj.Result !== undefined ? cj.Result : cj
        if (Array.isArray(raw)) contasF360 = raw
        // O F360 devolve 500 com corpo VAZIO em ListarContasBancarias (visto
        // 11/12). Não aborta aqui: marca a falha e deixa o fallback do mapa
        // local (f360_contas_map) puxar por Id, que o F360 ainda atende.
        const stLista = Number(contasRes && contasRes.statusCode ? contasRes.statusCode : 0)
        if (!Array.isArray(raw) || stLista >= 400) {
          report.f360_lista_falhou = true
          report.f360_lista_status = stLista
          report.error =
            'F360 ListarContasBancarias falhou (HTTP ' + stLista + ', 0 contas na resposta)'
          contasF360 = []
        }
      } catch (err) {
        // idem: exceção de transporte não aborta — tenta pelo mapa local
        report.f360_lista_falhou = true
        report.error = 'Falha ao listar contas bancárias no F360: ' + String(err).substring(0, 80)
        contasF360 = []
      }
      const correntes = []
      for (let i = 0; i < contasF360.length; i++) {
        const c = contasF360[i] || {}
        if (String(c.TipoDeConta || '') === 'Conta Corrente') correntes.push(c)
      }
      report.contas_f360_corrente = correntes.length

      // RESILIÊNCIA (11/12): quando a ListarContasBancarias cai (HTTP 500), o
      // F360 ainda atende ObterExtratoBancario pelo Id da conta. Os Ids já são
      // conhecidos e ficam em f360_contas_map (id F360 -> conta SIGGSD), então
      // o pull de extrato continua de pé mesmo com a listagem quebrada.
      if (correntes.length === 0) {
        try {
          const mapa = $app.findRecordsByFilter('f360_contas_map', '', '', 200, 0)
          for (const r of mapa) {
            // só pares ligados: sem conta_id não há em que gravar
            if (!r.getString('conta_id')) continue
            correntes.push({
              Id: r.getString('f360_id'),
              Nome: r.getString('f360_nome'),
              Conta: r.getString('numero'),
              TipoDeConta: 'Conta Corrente',
              _fallbackMapa: true,
              _sigId: r.getString('conta_id'),
              _sigNome: r.getString('conta_nome'),
            })
          }
          report.contas_f360_corrente = correntes.length
          report.contas_via_mapa_local = correntes.length > 0
        } catch (_) {
          report.contas_via_mapa_local = false
        }
      }

      // ---- CONTAS SIGGSD (Conta Corrente ativas) ----
      let contasSig = []
      try {
        contasSig = $app.findRecordsByFilter(
          'contas_pagamento',
          "tipo = 'Conta Corrente' && ativo = true",
          '',
          500,
          0,
        )
      } catch (_) {
        contasSig = []
      }

      // ---- MAPEAMENTO por número de conta (prefixo de dígitos) ----
      const mapped = [] // {f360, sigId, sigNome}
      for (let f = 0; f < correntes.length; f++) {
        const c = correntes[f]
        // conta vinda do mapa local (fallback): já tem o par pronto
        if (c._fallbackMapa && c._sigId) {
          mapped.push({
            f360: c,
            sigId: c._sigId,
            sigNome: c._sigNome || c.Nome,
          })
          report.mapeadas.push({
            f360_id: String(c.Id || ''),
            f360_nome: String(c.Nome || ''),
            siggsd_id: c._sigId,
            siggsd_nome: c._sigNome || c.Nome,
            via: 'mapa_local',
          })
          continue
        }
        const numF = digitsOnly(c.Conta)
        if (!numF) {
          report.sem_conta_siggsd.push(String(c.Nome || c.Id || '?') + ' (sem número)')
          continue
        }
        const matches = []
        for (let s = 0; s < contasSig.length; s++) {
          const numS = digitsOnly(contasSig[s].getString('conta'))
          if (!numS) continue
          if (numF.indexOf(numS) === 0 || numS.indexOf(numF) === 0) {
            matches.push(contasSig[s])
          }
        }
        if (matches.length === 1) {
          mapped.push({ f360: c, sigId: matches[0].id, sigNome: matches[0].getString('nome') })
          report.mapeadas.push({
            f360_id: String(c.Id || ''),
            f360_nome: String(c.Nome || ''),
            siggsd_id: matches[0].id,
            siggsd_nome: matches[0].getString('nome'),
          })
        } else if (matches.length === 0) {
          report.sem_conta_siggsd.push(String(c.Nome || '?'))
        } else {
          report.ambiguas.push(String(c.Nome || '?') + ' → ' + matches.length + ' contas')
        }
      }

      // ---- JANELA: 7 dias ----
      const today = new Date()
      const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
      const inicio = fmtDate(sevenAgo)
      const fim = fmtDate(today)
      report.periodo = { inicio: inicio, fim: fim }
      const d0 = todaySP()

      const extratoCol = $app.findCollectionByNameOrId('movimentos_extrato')

      // ---- PULL por conta mapeada ----
      for (let m = 0; m < mapped.length; m++) {
        if (outOfTime()) {
          report.pendentes_proximo_pull = mapped.length - m
          break
        }
        const mp = mapped[m]
        const acc = {
          conta: mp.sigNome,
          paginas: 0,
          recebidos: 0,
          criados: 0,
          duplicados_hash: 0,
          fuzzy_ofx: 0,
          d0: 0,
          erros: 0,
        }
        report.per_account.push(acc)

        // hashes existentes desta conta (dedupe por hash) + CHAVE LÓGICA
        // (conta|data|valorAbs|tipo|descNorm) — à prova de mudança de fórmula
        // do hash: pega duplicado F360×F360 e OFX×F360 (descrição normalizada
        // em uppercase sem acento, igual ao hash). Bug do 07/10: fórmula do
        // hash mudou entre builds e o pull duplicou 199 movimentos.
        const existingHashes = {}
        const logicalKeys = {}
        const logicalCount = {}
        try {
          const existing = $app.findRecordsByFilter(
            'movimentos_extrato',
            'conta = {:conta}',
            '',
            10000,
            0,
            { conta: mp.sigId },
          )
          if (Array.isArray(existing)) {
            for (let h = 0; h < existing.length; h++) {
              const eh = existing[h].getString('hash')
              if (eh) existingHashes[eh] = true
              const dt = existing[h].get('data') || ''
              const ds = String(dt).substring(0, 10)
              const vl = Math.abs(Number(existing[h].get('valor') || 0))
              const tp = existing[h].getString('tipo') || ''
              const dsc = existing[h].getString('descricao') || ''
              const lkExist = ds + '|' + vl.toFixed(2) + '|' + tp + '|' + normalizeDescricao(dsc)
              logicalKeys[lkExist] = true
              logicalCount[lkExist] = (logicalCount[lkExist] || 0) + 1
            }
          }
        } catch (_) {}

        // paginação
        const seenInBatch = {}
        const seenLogicalCount = {}
        let pagina = 1
        const MAX_PAGINAS = 12
        while (pagina <= MAX_PAGINAS) {
          if (outOfTime()) {
            report.pendentes_proximo_pull = mapped.length - m + 1
            break
          }
          let result = null
          try {
            const exRes = $http.send({
              url: 'https://financas.f360.com.br/ExtratoBancarioPublicAPI/ObterExtratoBancario',
              method: 'POST',
              headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                DataInicio: inicio,
                DataFim: fim,
                Status: 'Todos',
                ModeloRelatorio: 'Sintetico',
                ExibirDetalhesConciliacao: false,
                Contas: [String(mp.f360.Id || '')],
                Pagina: pagina,
              }),
              timeout: remaining(),
            })
            const ej = parseRes(exRes)
            result = ej && ej.Result ? ej.Result : null
          } catch (err) {
            acc.erros++
            report.erros++
            break
          }
          if (!result) {
            acc.erros++
            report.erros++
            break
          }
          acc.paginas = pagina

          const rows = Array.isArray(result.Extratos) ? result.Extratos : []
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r] || {}
            const dataStr = String(row.Data || '').substring(0, 10)
            const valorSigned = Number(row.Valor)
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr) || isNaN(valorSigned)) {
              acc.erros++
              report.erros++
              continue
            }
            const tipo = valorSigned >= 0 ? 'Credito' : 'Debito'
            const valor = Math.abs(Math.round(valorSigned * 100) / 100)

            // D0: movimento do dia corrente ignorado (igual OFX)
            if (dataStr === d0) {
              acc.d0++
              report.d0_ignorados++
              continue
            }

            let desc = String(row.Historico || '')
            const comp = String(row.Complemento || '')
            if (comp) desc = desc ? desc + ' | ' + comp : comp
            const doc = String(row.Documento || '')

            const hash = computeHash(mp.sigId, dataStr, valor, tipo, desc, doc)
            const logicalKey =
              dataStr +
              '|' +
              Math.abs(valor).toFixed(2) +
              '|' +
              tipo +
              '|' +
              normalizeDescricao(desc)

            // Mesma chave lógica pode ser LEGÍTIMA: 2 PIX idênticos no mesmo
            // dia (mesmo valor+desc, minutos diferentes — caso Tania Sayuri
            // 15/10, 2× R$116,05, provado no F360). O dedupe lógico só mata
            // o EXCESSO acima do que já existe na base: conta quantas vezes
            // a chave já existe (OFX+F360) e deixa passar a diferença.
            const qtdExistentes = logicalCount[logicalKey] || 0
            const qtdBatch = seenLogicalCount[logicalKey] || 0
            // incrementa SEMPRE: cada row processado é uma ocorrência vista
            // (duplicado ou não) — senão o 2º row vê a contagem do 1º zerada
            seenLogicalCount[logicalKey] = qtdBatch + 1
            if (qtdBatch + 1 <= qtdExistentes) {
              acc.duplicados_hash++
              report.duplicados_hash++
              continue
            }

            seenInBatch[hash] = true
            try {
              const rec = new Record(extratoCol)
              rec.set('conta', mp.sigId)
              rec.set('data', dataStr + ' 00:00:00.000Z')
              rec.set('valor', valor)
              rec.set('tipo', tipo)
              rec.set('descricao', desc)
              rec.set('num_documento', doc)
              rec.set('origem', 'F360')
              rec.set('hash', hash)
              rec.set('f360_status', String(row.Status || ''))
              rec.set('import_batch_id', 'f360_extrato_' + fim)
              $app.save(rec)
              existingHashes[hash] = true
              acc.criados++
              report.criados++
            } catch (err) {
              const errStr = err && err.message ? String(err.message).toLowerCase() : ''
              if (errStr.indexOf('unique') !== -1 || errStr.indexOf('hash') !== -1) {
                acc.duplicados_hash++
                report.duplicados_hash++
              } else {
                acc.erros++
                report.erros++
              }
            }
          }

          const qtdPaginas = Number(result.QuantidadeDePaginas || 1)
          if (pagina >= qtdPaginas) break
          pagina++
        }
      }

      console.log(
        '[f360_extrato_pull] mapeadas=' +
          report.mapeadas.length +
          ' sem_par=' +
          report.sem_conta_siggsd.length +
          ' criados=' +
          report.criados +
          ' dup_hash=' +
          report.duplicados_hash +
          ' fuzzy_ofx=' +
          report.fuzzy_ofx +
          ' d0=' +
          report.d0_ignorados +
          ' erros=' +
          report.erros +
          ' pendentes=' +
          report.pendentes_proximo_pull,
      )
      return e.json(200, report)
    } catch (errGeral) {
      report.success = false
      report.error = 'Erro inesperado no pull de extrato do F360.'
      console.error('[f360_extrato_pull] Erro inesperado: ' + String(errGeral))
      return e.json(200, report)
    }
  },
  $apis.requireAuth(),
)

// ---- Cron: gatilho burro às 9h e 21h de Brasília (12h/22h UTC) ----
// Defasado do pull de NFs (8h/20h BRT) para não competir pelo orçamento.
cronAdd('f360_extrato_pull', '0 12,22 * * *', () => {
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
      console.log('[f360_extrato_pull cron] PB_SUPERUSER_TOKEN ausente — pull não executado.')
      return
    }

    const res = $http.send({
      url: baseUrl + '/backend/v1/f360/extrato-pull',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: suToken,
      },
      body: JSON.stringify({ gatilho: 'cron' }),
      timeout: 28,
    })
    console.log(
      '[f360_extrato_pull cron] HTTP ' +
        (res.statusCode || 0) +
        ' ' +
        String(res.body || '').substring(0, 400),
    )
  } catch (err) {
    console.log('[f360_extrato_pull cron] Erro: ' + String(err))
  }
})
