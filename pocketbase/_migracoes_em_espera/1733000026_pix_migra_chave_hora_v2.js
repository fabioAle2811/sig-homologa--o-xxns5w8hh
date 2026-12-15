// 1733000026_pix_migra_chave_hora_v2
//
// Completa a migração de 1733000025: os 39 lotes PIX cujo número de pedido tem
// hífen (R58-043, R58-004...) não casaram com o regex anterior porque ele
// capturava o np como "sem hífen". Aqui o np aceita hífen.
//
// antigo: banco-vendas-<slug>-<AAAA-MM-DD>-<np com hífen>
// novo:   banco-vendas-<slug>-<AAAA-MM-DD>-<HHMM>-<np com hífen>
//
// Idempotente. Só renomeia; se o destino já existir ativo, inativa o antigo.

migrate(
  (app) => {
    // formato NOVO: ...-AAAA-MM-DD-HHMM-<np>  (np pode ter hífen)
    const RX_NOVO = /^banco-vendas-(.+)-(\d{4}-\d{2}-\d{2})-(\d{3,4})-(.+)$/
    // formato ANTIGO: ...-AAAA-MM-DD-<np>  (np pode ter hífen, mas não pode
    // começar com 3-4 dígitos seguidos de hífen, que é a assinatura do novo)
    const RX_ANT = /^banco-vendas-(.+)-(\d{4}-\d{2}-\d{2})-(.+)$/
    const RX_HORA = /(\d{2}):(\d{2})\s*$/

    let pag = 0
    let renomeados = 0
    let inativadosDup = 0
    let semHora = 0
    let jaOk = 0

    while (true) {
      let rows = []
      try {
        rows = app.findRecordsByFilter(
          'lancamentos',
          'lote_id ~ "banco-vendas-" && ativo = true',
          'id',
          500,
          pag * 500,
        )
      } catch (err) {
        break
      }
      if (!rows || rows.length === 0) break

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        let lote = ''
        try {
          lote = String(r.getString('lote_id') || '')
        } catch (_) {
          continue
        }
        if (!lote) continue

        if (RX_NOVO.test(lote)) {
          jaOk++
          continue
        }

        const m = RX_ANT.exec(lote)
        if (!m) continue
        const slug = m[1]
        const dia = m[2]
        const np = m[3]
        if (!np) continue

        let hh = ''
        let mm = ''
        try {
          const hv = String(r.getString('hora_venda') || '')
          const mh = /^(\d{2}):(\d{2})$/.exec(hv)
          if (mh) {
            hh = mh[1]
            mm = mh[2]
          }
        } catch (_) {}
        if (!hh) {
          const desc = String(r.getString('descricao') || '')
          // a descrição pode terminar com o nome do cliente e a hora cortada
          // ("... Araújo 00") — nesse caso procura HH:MM em qualquer posição
          let md = RX_HORA.exec(desc)
          if (!md) {
            md = /(\d{2}):(\d{2})/.exec(desc)
          }
          if (md) {
            hh = md[1]
            mm = md[2]
          }
        }
        if (!hh) {
          semHora++
          continue
        }

        const loteNovo = 'banco-vendas-' + slug + '-' + dia + '-' + hh + mm + '-' + np

        let conflito = []
        try {
          conflito = app.findRecordsByFilter(
            'lancamentos',
            'lote_id = {:l} && ativo = true',
            '',
            5,
            0,
            { l: loteNovo },
          )
        } catch (_) {
          conflito = []
        }
        const temOutro = conflito.some(function (c) {
          return c.id !== r.id
        })

        if (temOutro) {
          r.set('ativo', false)
          app.save(r)
          inativadosDup++
        } else {
          r.set('lote_id', loteNovo)
          r.set('hora_venda', hh + ':' + mm)
          app.save(r)
          renomeados++
        }
      }

      if (rows.length < 500) break
      pag++
      if (pag > 40) break
    }

    console.log(
      '[1733000026] jaOk=' +
        jaOk +
        ' renomeados=' +
        renomeados +
        ' duplicatas inativadas=' +
        inativadosDup +
        ' sem hora=' +
        semHora,
    )
  },
  (app) => {
    console.log('[1733000026 down] sem reversão')
  },
)
