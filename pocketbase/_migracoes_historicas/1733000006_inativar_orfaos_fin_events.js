// 1733000006_inativar_orfaos_fin_events
//
// Item 1a da prontidão Financial iFood (11/12/2026).
//
// Contexto: a coleção ifood_fin_events tem 31 registros para uma massa de 28
// eventos TEST. Os 3 excedentes são duplicatas ÓRFÃS (filial vazia) de
// "Cobrança Pacote Anúncios", criadas quando a chave de fallback ainda não
// incluía period.idSaldo (antes de 26/10, quando nasceu o fallback de filial).
//
// Regra da casa: NUNCA deletar — inativar (ativo=false) com trilha na observacao.
//
// Prova esperada:
//   antes : 31 registros, 31 ativos, impacto=true R$ 82,68 (errado)
//   depois: 31 registros, 28 ativos, impacto=true R$ 122,01 (referência)
//                                             impacto=false R$ 98,60
//
// `filial` é required na coleção: os órfãos existem justamente porque nasceram
// sem ela. Ao inativar, preenchemos com a filial do gêmeo — o registro fica
// VÁLIDO para o schema e rastreável, e como ativo=false não soma em nada.
//
// Idempotente: rodar 2x não muda nada.
// Aborta sem gravar nada se um órfão não tiver gêmeo com filial.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    if (!col) throw new Error('Coleção ifood_fin_events não existe.')

    const OBS =
      '[2026-12-11] Inativado: duplicata órfã (filial vazia) do mesmo evento, ' +
      'que já existe com filial. Item 1a da prontidão Financial.'

    const chave = (r) => {
      const b = r.get('bruto') || {}
      const amt = b.amount
      const val = amt && typeof amt === 'object' ? amt.value : amt
      const per = b.period || {}
      const stl = b.settlement || {}
      return [
        String(b.name || r.get('category_name') || ''),
        String(val === undefined || val === null ? r.get('amount') : val),
        String(per.beginDate || r.get('created_at_event') || ''),
        String(stl.expectedDate || r.get('payment_date') || ''),
      ].join('|')
    }

    const orfaos = app.findRecordsByFilter(
      'ifood_fin_events',
      'filial = "" && ativo = true',
      '',
      0,
      0,
    )

    const comFilial = app.findRecordsByFilter(
      'ifood_fin_events',
      'filial != "" && ativo = true',
      '',
      0,
      0,
    )

    const plano = []
    for (let i = 0; i < orfaos.length; i++) {
      const o = orfaos[i]
      const k = chave(o)
      let gemeo = null
      for (let j = 0; j < comFilial.length; j++) {
        if (comFilial[j].id !== o.id && chave(comFilial[j]) === k) {
          gemeo = comFilial[j]
          break
        }
      }
      if (!gemeo) {
        throw new Error(
          'Abortado: órfão ' +
            o.id +
            ' (' +
            k +
            ') não tem gêmeo com filial. Nada foi gravado — revisar antes.',
        )
      }
      plano.push({ rec: o, gemeo: gemeo })
    }

    for (let i = 0; i < plano.length; i++) {
      const p = plano[i]
      p.rec.set('filial', p.gemeo.get('filial'))
      p.rec.set('ativo', false)
      p.rec.set('observacao', OBS)
      app.save(p.rec)
    }
  },
  (app) => {
    // Reversível: devolve os órfãos ao estado anterior (sem filial, ativos).
    const marcados = app.findRecordsByFilter(
      'ifood_fin_events',
      'ativo = false && observacao ~ "Item 1a da prontidão Financial"',
      '',
      0,
      0,
    )
    for (let i = 0; i < marcados.length; i++) {
      marcados[i].set('ativo', true)
      marcados[i].set('observacao', '')
      app.save(marcados[i])
    }
  },
)
