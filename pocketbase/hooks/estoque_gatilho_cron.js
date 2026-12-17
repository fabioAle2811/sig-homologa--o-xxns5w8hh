// Server-side cron: gatilho híbrido da baixa de estoque por venda (Fábio 22/10).
// Roda 30 min após cada tick do consolidador (10:30/13:30 UTC = 07:30/10:30 BRT),
// chamando a rota POST /backend/v1/estoque/gatilho-vendas (idempotente por venda:
// só processa vendas sem mov origem='venda' ainda).
//
// D-1 no 1º tick; D-1+D-2 no 2º (mesma régua do consolidador — cobre pull atrasado).
// Orçamento 24s por execução; dias restantes ficam p/ o próximo tick.
// Observabilidade: [estoque_gatilho_cron] em skip_cloud_list_logs (source=crons).

//
// Revisão 15/12/2026: os ticks 10:30/13:30 com D-1/D-2 deixavam dias cheios
// para trás (orçamento acabava e o dia nunca mais era visto). Agora roda a cada
// 20 min e varre D-1..D-7 numa chamada só (rota processa do mais recente para
// o mais antigo e adia por 6 h vendas sem FT). Recuperação do atraso: até
// 22/12/2026 a janela é de 35 dias; depois volta a 7.
// Desde 15/12/2026 a rota baixa por PEDIDO DE ITENS (ver estoque_gatilho_vendas.js).
cronAdd('estoque_gatilho_cron', '7,27,47 * * * *', () => {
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

  // fuso horário America/Sao_Paulo: UTC-3 — "hoje" é o dia de Brasília
  const hojeUtc = fmtDate(new Date(Date.now() - 3 * 3600 * 1000))
  const d1 = diaMais(hojeUtc, -1)

  try {
    let baseUrl = ''
    try {
      baseUrl = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_) {
      baseUrl = ''
    }
    if (!baseUrl) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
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

    const JANELA = hojeUtc <= '2026-12-22' ? 35 : 7
    const deJanela = diaMais(d1, -(JANELA - 1))
    const janelas = [{ de: deJanela, ate: d1 }]

    const resumo = []
    let totalProcessadas = 0
    let totalBaixas = 0
    let totalSemVinculo = 0
    let totalErros = 0

    let restantes = []
    for (let i = 0; i < janelas.length; i++) {
      const jn = janelas[i]
      try {
        const res = $http.send({
          url: baseUrl + '/backend/v1/estoque/gatilho-vendas?token=' + encodeURIComponent(token),
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ de: jn.de, ate: jn.ate, orcamentoMs: 17000 }),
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
          const tot = rj.totais || {}
          totalProcessadas += Number(tot.processadas || 0)
          totalBaixas += Number(tot.baixas || 0)
          totalSemVinculo += Number(tot.semVinculo || 0)
          totalErros += Number(tot.erros || 0)
          if (Array.isArray(rj.restantes)) restantes = rj.restantes
          const diasInfo = (Array.isArray(rj.dias) ? rj.dias : []).filter(function (d) {
            return Number(d.processadas || 0) > 0 || Number(d.erros || 0) > 0
          })
          const det = diasInfo
            .map(function (d) {
              return (
                d.dia +
                ' (' +
                d.processadas +
                ' peds / ' +
                d.baixas +
                ' baixas / ' +
                d.semVinculo +
                ' s/v)'
              )
            })
            .join(', ')
          resumo.push(det || jn.de + '..' + jn.ate + ': nada pendente')
        } else {
          totalErros++
          let det = 'HTTP ' + (res.statusCode || 0)
          if (rj && rj.erro) det += ' ' + String(rj.erro).slice(0, 120)
          resumo.push(jn.de + '..' + jn.ate + ': ERRO ' + det)
        }
      } catch (errDia) {
        totalErros++
        resumo.push(jn.de + '..' + jn.ate + ': falha loopback ' + String(errDia).slice(0, 120))
      }
    }

    console.log(
      '[estoque_gatilho_cron] fim — processadas=' +
        totalProcessadas +
        ' baixas=' +
        totalBaixas +
        ' semVinculo=' +
        totalSemVinculo +
        ' erros=' +
        totalErros +
        ' | restantes=' +
        restantes.length +
        ' | ' +
        resumo.join(' | '),
    )
  } catch (errGeral) {
    console.log('[estoque_gatilho_cron] Erro geral: ' + String(errGeral))
  }
})
