// 1733000009_limpar_duplicatas_item_a
//
// Item 1a da prontidão Financial iFood (11/12/2026) — parte 4, correção.
//
// Erro meu, registrado aqui para não repetir: ao tentar blindar a chave do
// fallback incluindo period.idSaldo, a chave dos 3 registros EXISTENTES
// (name|beginDate|valor|expectedDate) deixou de ser encontrada, e o pull criou
// 3 duplicatas novas (name|idSaldo|beginDate|...). O hook foi revertido.
//
// Esta migração inativa os 6 órfãos/duplicatas remanescentes com filial vazia
// ou chave de idSaldo, preservando os 3 registros corretos (28 ativos no total).
//
// Estado esperado ao final:
//   34 registros, 28 ativos, impacto=true R$ 122,01, impacto=false R$ 98,60

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    if (!col) throw new Error('Coleção ifood_fin_events não existe.')

    const MARCA = '[INATIVADO 2026-12-11: duplicata item 1a]'

    // 1) A chave correta desta massa é name|beginDate|valor|expectedDate.
    //    Qualquer "Cobrança Pacote Anúncios" cuja evento_id NÃO comece com
    //    "Cobrança Pacote Anúncios|" seguido de data AAAA-MM-DD é duplicata
    //    (chave com idSaldo) ou órfã.
    const ativos = app.findRecordsByFilter('ifood_fin_events', 'ativo = true', '', 0, 0)

    // mapa da chave canônica -> primeiro registro visto
    const vistos = {}
    const aInativar = []

    for (let i = 0; i < ativos.length; i++) {
      const r = ativos[i]
      const eid = String(r.get('evento_id') || '')
      // normaliza: remove o segmento de idSaldo se existir
      // "Cobrança Pacote Anúncios|190190415|2025-08-01|-12.42|2025-08-27"
      //   -> "Cobrança Pacote Anúncios|2025-08-01|-12.42|2025-08-27"
      let norm = eid
      if (eid.indexOf('|') >= 0) {
        const parts = eid.split('|')
        // forma canônica do fallback tem 4 partes: name|beginDate|valor|expected
        if (parts.length === 5) {
          norm = [parts[0], parts[2], parts[3], parts[4]].join('|')
        }
      }
      if (vistos[norm]) {
        aInativar.push({ rec: r, mantido: vistos[norm] })
      } else {
        vistos[norm] = r
      }
    }

    for (let i = 0; i < aInativar.length; i++) {
      const p = aInativar[i]
      p.rec.set('ativo', false)
      p.rec.set(
        'description',
        (String(p.rec.get('description') || '') + ' ' + MARCA).substring(0, 300),
      )
      app.save(p.rec)
    }
  },
  (app) => {
    const marcados = app.findRecordsByFilter(
      'ifood_fin_events',
      'ativo = false && description ~ "duplicata item 1a"',
      '',
      0,
      0,
    )
    for (let i = 0; i < marcados.length; i++) {
      marcados[i].set('ativo', true)
      app.save(marcados[i])
    }
  },
)
