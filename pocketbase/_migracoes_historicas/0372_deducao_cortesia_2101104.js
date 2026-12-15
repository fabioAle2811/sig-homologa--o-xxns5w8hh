/// Cortesia = Dedução da Receita (Fábio 03/11, conta 2101104 - Descontos e Cortesias).
/// A cortesia deixa de ser receita (linha de venda) e passa a ser DÉBITO na N3
/// de dedução, espelhando a régua do relatório do Mogo (cortesia fora do total).
/// Idempotente: 1 lançamento por filial+dia com cortesia, lote ded-cortesia-<slug>-<dia>.
/// Roda em dev (preview) para prova; prod aplica no publish.
migrate(
  (app) => {
    const cod2101104 = '3fxh7z42q17t5ve'
    const filiais = {
      v14tbr3kz57k5xn: 'santo-disco',
      alx0niqww620p6p: 'spazio',
    }
    let criados = 0
    // agrupa cortesias por filial+dia
    const porDia = {}
    const recs = app.findRecordsByFilter('vendas', "modalidade = 'Cortesia'", 'data', 0, 0)
    for (const v of recs) {
      const fil = String(v.get('filial') || '')
      const dia = String(v.get('data') || '').slice(0, 10)
      if (!fil || !dia) continue
      const k = fil + '|' + dia
      porDia[k] = (porDia[k] || 0) + Number(v.get('valor') || 0)
    }
    for (const k in porDia) {
      const p = k.split('|')
      const fil = p[0]
      const dia = p[1]
      const slug = filiais[fil] || fil.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const lote = 'ded-cortesia-' + slug + '-' + dia
      const antigos = app.findRecordsByFilter('lancamentos', 'lote_id = {:l}', '', 100, 0, {
        l: lote,
      })
      if (antigos.length > 0) continue
      const col = app.findCollectionByNameOrId('lancamentos')
      const rec = new Record(col)
      rec.set('ativo', true)
      rec.set('filial', fil)
      rec.set('data', dia + ' 00:00:00.000Z')
      rec.set('data_competencia', dia + ' 00:00:00.000Z')
      rec.set('vencimento', dia + ' 00:00:00.000Z')
      rec.set('conta', cod2101104)
      rec.set('valor', Math.round(porDia[k] * 100) / 100)
      rec.set('tipo', 'Debito')
      rec.set('natureza', 'Debito')
      rec.set('descricao', 'Cortesias do dia (dedução da receita — régua Mogo)')
      rec.set('documento', 'Cortesia ' + dia)
      rec.set('lote_id', lote)
      rec.set('validado', false)
      rec.set('conciliado', false)
      rec.set('liquidado', false)
      app.save(rec)
      criados++
    }
    console.log('[cortesia-deducao] lotes criados: ' + criados)
  },
  (app) => {},
)
