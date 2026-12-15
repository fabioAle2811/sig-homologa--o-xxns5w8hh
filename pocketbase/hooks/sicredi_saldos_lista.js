// Server-side route: GET /backend/v1/saldos-conta
// Lista o saldo atual de cada conta (coleção saldos_conta, alimentada pelo
// scripts/sicredi_extrato_pull.py com a API Saldo/Extrato do Sicredi).
// O F360 não expõe saldo (provado 18/10) — esta é a fonte.
// Read-only; requer autenticação.
routerAdd(
  'GET',
  '/backend/v1/saldos-conta',
  (e) => {
    const auth = e.requestInfo().auth
    if (!auth) return e.json(401, { error: 'Não autenticado' })
    try {
      const recs = $app.findRecordsByFilter('saldos_conta', '', 'conta', 200, 0)
      const out = []
      for (const r of recs) {
        let nome = ''
        try {
          nome = $app.findRecordById('contas_pagamento', r.getString('conta')).getString('nome')
        } catch (_) {}
        out.push({
          id: r.id,
          conta_id: r.getString('conta'),
          conta_nome: nome,
          saldo_atual: r.get('saldo_atual'),
          saldo_conta_corrente: r.get('saldo_conta_corrente'),
          saldo_retido: r.get('saldo_retido'),
          saldo_bloqueio_judicial: r.get('saldo_bloqueio_judicial'),
          limite_cheque_especial: r.get('limite_cheque_especial'),
          saldo_ultimo_movimento: r.get('saldo_ultimo_movimento'),
          data_ultimo_movimento: r.getString('data_ultimo_movimento'),
          saldo_anterior_periodo: r.get('saldo_anterior_periodo'),
          consultado_em: r.getString('consultado_em'),
          fonte: r.getString('fonte'),
        })
      }
      return e.json(200, { success: true, saldos: out })
    } catch (err) {
      return e.json(200, { success: false, error: String(err).substring(0, 200), saldos: [] })
    }
  },
  $apis.requireAuth(),
)
