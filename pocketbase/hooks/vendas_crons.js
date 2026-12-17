// CRONS SERVER-SIDE — sentinela DRE (independente do saldo do Ludwig)
// v0.0.1724 — 08/11/2026.
// NOTA: o consolidador DRE JÁ roda server-side (cron 'vendas_consolidar_cron',
// 10h/13h UTC = 07h/10h BRT — logs 07/11). NÃO duplicar aqui.
// JSVM: callbacks rodam em VM pool separado — TODA lógica inline no corpo do callback.

// Sentinela DRE — 10h30 BRT (13h30 UTC), após o consolidador das 10h
cronAdd('sentinela_dre_cron', '30 13 * * *', () => {
  const d1 = new Date()
  d1.setUTCDate(d1.getUTCDate() - 1)
  const d2 = new Date()
  d2.setUTCDate(d2.getUTCDate() - 2)
  const de = d2.toISOString().slice(0, 10)
  const ate = d1.toISOString().slice(0, 10)
  try {
    // Endereço da própria instância (segredo de sistema do Skip). Sem ele, não
    // chama ninguém: nunca cair num endereço fixo de outra instância.
    let base = ''
    try {
      base = $secrets.get('PB_INSTANCE_URL') || ''
    } catch (_b) {
      base = ''
    }
    if (!base) throw new Error('PB_INSTANCE_URL ausente: chamada à própria instância cancelada')
    base = String(base).replace(/\/+$/, '')
    const res = $http.send({
      url:
        base +
        '/backend/v1/sentinela/dre?token=' +
        encodeURIComponent($secrets.get('SENTINELA_DRE_TOKEN')),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ de: de, ate: ate }),
      timeout: '50s',
    })
    let rj = null
    try {
      rj = res.json
    } catch (err) {
      rj = null
    }
    if (!rj) {
      let s = ''
      const b = res.body
      if (Array.isArray(b)) {
        for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
      } else s = String(b || '')
      try {
        rj = JSON.parse(s)
      } catch (err2) {
        rj = null
      }
    }
    const nAlertas = rj && rj.alertas ? rj.alertas.length : -1
    if (nAlertas > 0) {
      console.log(
        '[sentinela_dre] ' +
          res.status +
          ' ' +
          de +
          '..' +
          ate +
          ' ALERTAS: ' +
          String(rj.alertas.join(' | ')).slice(0, 400),
      )
    } else {
      console.log('[sentinela_dre] ' + res.status + ' ' + de + '..' + ate + ' VERDE')
    }
  } catch (err) {
    console.error('[sentinela_dre] falhou: ' + String(err))
  }
})

// PROVA do mecanismo: cron 'vendas_crons_prova' rodou 08/11 00:14 UTC (status ok,
// logs source=crons) — tick provado após o publish. REMOVIDO após a prova.
