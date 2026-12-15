// 1733000025_pix_migra_chave_hora
//
// Migra o `lote_id` dos lançamentos PIX (`banco-vendas-*`) do formato ANTIGO
// sem hora para o formato NOVO com hora, e preenche `hora_venda`.
//
// POR QUE (Fábio, 13/12/2026): o consolidador passou a fazer UPSERT com a chave
//   dia + filial + numero_pedido + hora + modalidade
// mas os registros que já existiam foram criados com o lote SEM hora
//   banco-vendas-<slug>-<dia>-<np>
// Quando o UPSERT procurou pela chave nova, não achou os antigos e criou outros —
// duplicando o dia. Esta migração alinha o histórico ao formato novo, uma vez.
//
// FORMATO
//   antigo: banco-vendas-<slug>-<AAAA-MM-DD>-<np>
//   novo:   banco-vendas-<slug>-<AAAA-MM-DD>-<HHMM>-<np>
//
// A hora sai da própria descrição do lançamento, que termina em ' HH:MM'
// (medido: 1.246 dos 1.248 têm a hora na descrição).
//
// SEGURANÇA
//  - Idempotente: lote já no formato novo é ignorado.
//  - Só toca `lote_id` e `hora_venda`; id, conciliação, valores e datas intactos.
//  - Se o lote novo já existir (duplicata criada pela rodada de hoje), inativa o
//    antigo em vez de renomear — nunca deixa dois ativos com a mesma chave.
//  - Aborta o item (não o lote inteiro) quando não conseguir extrair a hora.

migrate(
  (app) => {
    const RX_NOVO = /^banco-vendas-(.+)-(\d{4}-\d{2}-\d{2})-(\d{3,4})-(.+)$/
    const RX_ANT = /^banco-vendas-(.+)-(\d{4}-\d{2}-\d{2})-([^-]+)$/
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
          'lote_id ~ "banco-vendas-"',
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

        // já está no formato novo — não toca
        if (RX_NOVO.test(lote)) {
          jaOk++
          continue
        }

        const m = RX_ANT.exec(lote)
        if (!m) continue // formato desconhecido: deixa como está
        const slug = m[1]
        const dia = m[2]
        const np = m[3]

        // hora: primeiro do campo (se já tiver), senão da descrição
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
          const md = RX_HORA.exec(String(r.getString('descricao') || ''))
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

        // o lote novo já existe? então este é duplicata da rodada de hoje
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
      '[1733000025] jaOk=' +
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
    // down: não reverte — a chave antiga não identifica a venda de forma única.
    console.log('[1733000025 down] sem reversão (chave antiga não é única)')
  },
)
