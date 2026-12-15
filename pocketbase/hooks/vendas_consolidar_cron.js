// Server-side cron: consolidador DRE — gatilho burro via loopback na rota
// POST /backend/v1/vendas/consolidar (vendas_consolidar.js — lógica única,
// idempotente, token VENDAS_CONSOLIDAR_TOKEN).
//
// MIGRAÇÃO ESTIGE (Fábio 18/10): o consolidador sai do cron sandbox do Ludwig
// (dependente de saldo de créditos — morreu 429 em 15–17/10) e passa a rodar
// server-side no Skip, independente de saldo.
//
// Horários (cron expr em UTC; BRT = UTC−3):
//   '0 10 * * *' = 07h BRT → consolida D-1 (logo após a captura Mogo 06h BRT)
//   '0 13 * * *' = 10h BRT → re-consolida D-1 + D-2 (taxas dos recebíveis
//     chegam no pull F360 9h30 BRT; D-2 cobre pull atrasado)
//
// A rota é idempotente (reenvio substitui o lote dre-vendas-<slug>-<dia>,
// preservando lotes com registro conciliado/liquidado/editado — pulo vira
// aviso, não erro). Cron pode rodar 2× sem dano.
//
// ===== CMV NA ESTEIRA (decisão do Fábio, 11/12/2026) =====
// O CMV por venda NÃO tem cron próprio: anda no mesmo tick deste cron. O custo
// médio já está no sistema (skus.custo, média móvel de 4 meses alimentada pela
// compra) e a quantidade vendida chega pela captura diária — depois de
// consolidar o dia, o custo do que foi vendido é consequência, não há o que
// esperar. Roda ANTES do laço de consolidação, com orçamento próprio, porque o
// laço consome os 24s e deixaria o CMV sem tempo.
//
// Observabilidade: console.log com contadores; conferir em skip_cloud_list_logs
// (source=crons). Sem relatório pro chat — cron server-side não fala com o Fábio.
//
// v0.0.1210 (19/10): FIX "ERRO HTTP 200" — o res.body do $http.send loopback
// volta como ARRAY DE CHARCODES (quirk da JSVM; mesmo padrão dos hooks
// ifood/f360 — decodeCharcodes provado). O JSON.parse(String(res.body)) falhava,
// rj ficava null e o cron acusava "ERRO HTTP 200" mesmo com a rota tendo
// consolidado. Agora: res.json → decodeCharcodes → parse; em falha REAL,
// imprime rj.erros (a rota devolve erros em ARRAY, não em rj.error).
// ============================================================================
// GATILHO HÍBRIDO da baixa de estoque por venda (decisão do Fábio 22/10/2026).
// Roda NO MESMO TICK do consolidador (10h/13h UTC = 07h/10h BRT): o
// consolidador consolida D-1 (e D-2 no 2º tick), e em seguida este bloco
// dispara o gatilho de baixa p/ a MESMA janela — as duas pontas andam juntas.
// Idempotente: só processa vendas que ainda NÃO têm mov de origem='venda'.
// ============================================================================
cronAdd('estoque_gatilho_cron', '0 10,13 * * *', () => {
  const START = Date.now()
  const BUDGET = 24000

  function remaining() {
    const r = (BUDGET - (Date.now() - START)) / 1000
    return r > 1 ? r : 1
  }

  function fmtDate(d) {
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, '0')
    const day = String(d.getUTCDate()).padStart(2, '0')
    return y + '-' + m + '-' + day
  }

  function diaMais(d, n) {
    const dt = new Date(d + 'T00:00:00Z')
    dt.setUTCDate(dt.getUTCDate() + n)
    return dt.toISOString().slice(0, 10)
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

  try {
    let baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) baseUrl = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'
    baseUrl = String(baseUrl).replace(/\/+$/, '')

    let token = ''
    try {
      token = $secrets.get('ESTOQUE_MOV_TOKEN') || ''
    } catch (_) {
      token = ''
    }
    if (!token) {
      console.log('[estoque_gatilho_cron] ESTOQUE_MOV_TOKEN ausente — não executado.')
      return
    }

    // fuso horário America/Sao_Paulo: UTC-3 — "hoje" é o dia de Brasília
    const hojeUtc = fmtDate(new Date(Date.now() - 3 * 3600 * 1000))
    const d1 = diaMais(hojeUtc, -1)
    const tick = new Date().getUTCHours()
    const janela = tick >= 13 ? { de: diaMais(d1, -1), ate: d1 } : { de: d1, ate: d1 }

    console.log(
      '[estoque_gatilho_cron] tick ' + tick + 'h UTC — janela: ' + janela.de + ' → ' + janela.ate,
    )

    const res = $http.send({
      url: baseUrl + '/backend/v1/estoque/gatilho-vendas?token=' + encodeURIComponent(token),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(janela),
      timeout: remaining(),
    })

    let rj = null
    try {
      if (res.json) rj = res.json
    } catch (_) {
      rj = null
    }
    if (!rj) {
      try {
        rj = JSON.parse(decodeCharcodes(String(res.body || '')))
      } catch (_) {
        rj = null
      }
    }

    if (rj && rj.sucesso) {
      const t = rj.totais || {}
      console.log(
        '[estoque_gatilho_cron] ok — processadas=' +
          (t.processadas || 0) +
          ' baixas=' +
          (t.baixas || 0) +
          ' semVinculo=' +
          (t.semVinculo || 0) +
          ' erros=' +
          (t.erros || 0) +
          ' restantes=' +
          (Array.isArray(rj.restantes) ? rj.restantes.join(',') : '-') +
          ' | ' +
          (Array.isArray(rj.dias)
            ? rj.dias
                .map(function (x) {
                  return (
                    x.dia +
                    ': ' +
                    (x.processadas || 0) +
                    ' proc / ' +
                    (x.baixas || 0) +
                    ' baixas / ' +
                    (x.semVinculo || 0) +
                    ' semVinc'
                  )
                })
                .join(' | ')
            : ''),
      )
    } else {
      console.log(
        '[estoque_gatilho_cron] ERRO HTTP ' +
          (res.statusCode || 0) +
          ' — ' +
          String(rj && (rj.erro || '')).slice(0, 120),
      )
    }
  } catch (errGeral) {
    console.log('[estoque_gatilho_cron] Erro geral: ' + String(errGeral))
  }
})

cronAdd('vendas_consolidar_cron', '0 10,13 * * *', () => {
  const START = Date.now()
  const BUDGET = 24000 // orçamento de 24s por execução (60s do platform)

  function remaining() {
    const r = (BUDGET - (Date.now() - START)) / 1000
    return r > 1 ? r : 1
  }

  function outOfTime() {
    return Date.now() - START > BUDGET - 4000
  }

  function fmtDate(d) {
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, '0')
    const day = String(d.getUTCDate()).padStart(2, '0')
    return y + '-' + m + '-' + day
  }

  function diaMais(d, n) {
    const dt = new Date(d + 'T00:00:00Z')
    dt.setUTCDate(dt.getUTCDate() + n)
    return dt.toISOString().slice(0, 10)
  }

  // res.body do loopback volta como array de charcodes (quirk JSVM) —
  // decodifica antes do JSON.parse (padrão provado no ifood_financial_pull).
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

  // Parse à prova de charcodes (v0.0.1210): res.json primeiro, depois
  // decodeCharcodes(res.body) — padrão parseRes do ifood_financial_pull.
  function parseRes(res) {
    let rj = null
    try {
      if (res.json) rj = res.json
    } catch (_) {
      rj = null
    }
    if (!rj) {
      try {
        rj = JSON.parse(decodeCharcodes(String(res.body || '')))
      } catch (_) {
        rj = null
      }
    }
    return rj
  }

  // "ontem" em BRT: UTC-3 — às 07h BRT (10h UTC), a data UTC atual já é o
  // mesmo dia civil de Brasília, então D-1 = UTC hoje − 1 dia.
  const hojeUtc = fmtDate(new Date(Date.now() - 3 * 3600 * 1000))
  const d1 = diaMais(hojeUtc, -1)

  try {
    let baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) baseUrl = 'https://gestao-de-insumos-f9832.shrd00.internal.goskip.dev'
    baseUrl = String(baseUrl).replace(/\/+$/, '')

    let token = ''
    try {
      token = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
    } catch (_) {
      token = ''
    }
    if (!token) {
      try {
        token = $os.getenv('VENDAS_CONSOLIDAR_TOKEN') || ''
      } catch (_) {
        token = ''
      }
    }
    if (!token) {
      console.log('[vendas_consolidar_cron] VENDAS_CONSOLIDAR_TOKEN ausente — não executado.')
      return
    }

    // Tick das 13h UTC (10h BRT) re-consolida D-1 + D-2 (taxas do pull 9h30 BRT)
    const tick = new Date().getUTCHours()
    const dias = tick >= 13 ? [diaMais(d1, -1), d1] : [d1]

    console.log('[vendas_consolidar_cron] tick ' + tick + 'h UTC — dias: ' + dias.join(', '))

    // ===== CMV NA ESTEIRA — ANTES DO LAÇO, de propósito =====
    // O laço de consolidação abaixo chega a 24s nos dias pesados (medido:
    // 24.001 ms em 09/12). Se o CMV viesse depois dele, rodaria sempre com o
    // orçamento esgotado e falharia calado — dívida nova disfarçada de entrega.
    // Aqui ele tem a primeira fatia do relógio.
    //
    // RECORTE = MÊS INTEIRO, não o dia. A rota /cmv/gerar é idempotente por
    // COMPETÊNCIA (grava sempre no dia 1º do mês) e apaga o que existe na faixa
    // pedida. Chamando de=09/ate=09 ela apagaria ZERO — nada tem data 09 — e
    // gravaria o mês inteiro outra vez, DUPLICANDO o custo. O recorte tem de
    // cobrir a competência que se quer regravar: dia 1º do mês até o dia
    // consolidado. Rodar 2× apaga os do mês e recria com o mesmo total
    // (provado em dez/26: 75 apagados / 75 criados / R$ 11.109,06).
    let cmvResumo = 'não executado'
    try {
      const primeiroDoMes = d1.slice(0, 7) + '-01'
      const resCmv = $http.send({
        url:
          baseUrl +
          '/backend/v1/cmv/gerar?exec=1&de=' +
          primeiroDoMes +
          '&ate=' +
          d1 +
          '&token=' +
          encodeURIComponent(token),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        timeout: remaining(),
      })
      const rjCmv = parseRes(resCmv)
      if (rjCmv && rjCmv.success) {
        const rr = rjCmv.resumo || {}
        cmvResumo =
          d1.slice(0, 7) +
          ': ok (custo ' +
          (rr.custo_total || 0) +
          ' / ' +
          (rjCmv.apagados || 0) +
          ' apagados / ' +
          (rjCmv.criados || 0) +
          ' criados / ' +
          (rr.linhas_sem_custo || 0) +
          ' linhas sem custo)'
      } else {
        cmvResumo = 'ERRO HTTP ' + (resCmv.statusCode || 0)
      }
    } catch (errCmv) {
      cmvResumo = 'falha ' + String(errCmv).slice(0, 100)
    }
    console.log('[vendas_consolidar_cron] cmv — ' + cmvResumo)

    let totalInseridos = 0
    let totalSubstituidos = 0
    let totalAvisos = 0
    let totalErros = 0
    const resumo = []

    for (let i = 0; i < dias.length; i++) {
      if (outOfTime()) {
        console.log(
          '[vendas_consolidar_cron] fora do orçamento de tempo — dias restantes ficam p/ o próximo tick (rota idempotente).',
        )
        break
      }
      const dia = dias[i]
      try {
        const res = $http.send({
          url: baseUrl + '/backend/v1/vendas/consolidar?token=' + encodeURIComponent(token),
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dia: dia, gatilho: 'cron-serverside' }),
          timeout: remaining(),
        })
        const rj = parseRes(res)
        if (rj && rj.success) {
          const resultados = Array.isArray(rj.resultados) ? rj.resultados : []
          let ins = 0
          let sub = 0
          let av = 0
          for (let k = 0; k < resultados.length; k++) {
            ins += Number(resultados[k].inseridos || 0)
            sub += Number(resultados[k].substituidos || 0)
            av += Number(resultados[k].avisos || 0)
          }
          totalInseridos += ins
          totalSubstituidos += sub
          totalAvisos += av
          resumo.push(dia + ': ok (' + ins + ' ins / ' + sub + ' sub / ' + av + ' avisos)')
        } else {
          totalErros++
          // A rota devolve erros em rj.erros (ARRAY) — imprimir o detalhe real
          // em vez de "HTTP 200" genérico (bug v0.0.1199).
          let det = 'HTTP ' + (res.statusCode || 0) + ' corpo não-JSON'
          if (rj) {
            if (Array.isArray(rj.erros) && rj.erros.length > 0) {
              det = String(rj.erros.join(' | ')).slice(0, 200)
            } else if (rj.error) {
              det = String(rj.error).slice(0, 120)
            } else {
              det = 'success=false sem detalhe'
            }
          }
          resumo.push(dia + ': ERRO ' + det)
        }
      } catch (errDia) {
        totalErros++
        resumo.push(dia + ': falha loopback ' + String(errDia).slice(0, 120))
      }
    }

    console.log(
      '[vendas_consolidar_cron] fim — inseridos=' +
        totalInseridos +
        ' substituidos=' +
        totalSubstituidos +
        ' avisos=' +
        totalAvisos +
        ' erros=' +
        totalErros +
        ' | ' +
        resumo.join(' | '),
    )
  } catch (errGeral) {
    console.log('[vendas_consolidar_cron] Erro geral: ' + String(errGeral))
  }
})
