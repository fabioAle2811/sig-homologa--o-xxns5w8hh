migrate(
  (app) => {
    // Backfill modalidade on existing vendas lancamentos.
    // Matching: lancamento.documento = vendas.numero_pedido (+ filial and data when available)
    // Vendas lancamentos: lote_id ~ "banco-vendas-" || lote_id ~ "dre-vendas-" || lote_id ~ "ifood-"

    // We can query lancamentos that belong to vendas:
    const lancamentos = app.findRecordsByFilter(
      'lancamentos',
      'lote_id ~ "banco-vendas-" || lote_id ~ "dre-vendas-" || lote_id ~ "ifood-"',
      'created',
      50000,
      0,
    )

    for (const lanc of lancamentos) {
      const doc = String(lanc.get('documento') || '').trim()
      const filial = String(lanc.get('filial') || '').trim()
      const rawData = String(lanc.get('data') || '')
      // data can be ISO string like '2026-10-09 00:00:00.000Z' or date part
      const dataPrefix = rawData.slice(0, 10)

      let matchedModalidade = ''

      // If documento is an actual order number (not "Banco Mogo ..." or "DRE Mogo ..." or "Financeiro Portal ...")
      if (
        doc &&
        !doc.startsWith('Banco Mogo') &&
        !doc.startsWith('DRE Mogo') &&
        !doc.startsWith('Financeiro Portal')
      ) {
        let filter = 'numero_pedido = {:doc}'
        const params = { doc: doc }
        if (filial) {
          filter += ' && filial = {:filial}'
          params.filial = filial
        }
        if (dataPrefix) {
          filter += ' && data ~ {:dataPrefix}'
          params.dataPrefix = dataPrefix
        }

        const matchingVendas = app.findRecordsByFilter('vendas', filter, '-created', 1, 0, params)
        if (matchingVendas && matchingVendas.length > 0) {
          matchedModalidade = String(matchingVendas[0].get('modalidade') || '').trim()
        } else {
          // Try fallback with just numero_pedido if data or filial had subtle mismatch
          const fallbackVendas = app.findRecordsByFilter(
            'vendas',
            'numero_pedido = {:doc}',
            '-created',
            1,
            0,
            { doc: doc },
          )
          if (fallbackVendas && fallbackVendas.length > 0) {
            matchedModalidade = String(fallbackVendas[0].get('modalidade') || '').trim()
          }
        }
      }

      // Also check if DRE / Banco aggregated records mention modality in descricao: e.g. "Receita de vendas 2026-10-01 — Assinada 12,60"
      if (!matchedModalidade) {
        const desc = String(lanc.get('descricao') || '')
        if (desc.startsWith('PIX venda ')) {
          matchedModalidade = 'PIX'
        } else if (desc.includes('— Assinada')) {
          matchedModalidade = 'Assinada'
        } else if (desc.includes('— PIX')) {
          matchedModalidade = 'PIX'
        } else if (desc.includes('— Débito') || desc.includes('— Debito')) {
          matchedModalidade = 'Débito'
        } else if (desc.includes('— Crédito à Vista') || desc.includes('— Credito a Vista')) {
          matchedModalidade = 'Crédito à Vista'
        } else if (desc.includes('— Dinheiro')) {
          matchedModalidade = 'Dinheiro'
        } else if (desc.includes('— IFood Online') || desc.includes('— iFood Online')) {
          matchedModalidade = 'IFood Online'
        } else if (desc.includes('— Desconto')) {
          matchedModalidade = 'Desconto'
        }
      }

      if (matchedModalidade) {
        lanc.set('modalidade', matchedModalidade)
        app.save(lanc)
      }
    }
  },
  (app) => {
    // Revert: empty modalidade for those records
    const lancamentos = app.findRecordsByFilter(
      'lancamentos',
      'modalidade != ""',
      'created',
      50000,
      0,
    )
    for (const lanc of lancamentos) {
      lanc.set('modalidade', '')
      app.save(lanc)
    }
  },
)
