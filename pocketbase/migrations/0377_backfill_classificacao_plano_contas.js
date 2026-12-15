/// <reference path="../pb_data/types.d.ts" />

// Backfill idempotente da classificação N4 a partir de comportamento_item.
// Só preenche registros cujo galho está vazio. Reexecução é no-op.
migrate(
  (app) => {
    const records = app.findRecordsByFilter(
      'plano_contas_itens',
      "galho = '' || galho = null",
      '',
      0,
      0,
    )
    const contagem = {
      insumo_estoque: 0,
      produto_venda: 0,
      produto_preparado: 0,
      sem_item: 0,
      vazio: 0,
    }

    for (const rec of records) {
      const comp = String(rec.get('comportamento_item') || '')
      let galho = 'conta_contabil'
      let destinado = false
      let participa = false
      let controla = false
      let apura = false
      let recorrencia = false

      if (comp === 'insumo_estoque') {
        galho = 'insumo'
        controla = true
        apura = true
        contagem.insumo_estoque++
      } else if (comp === 'produto_venda') {
        galho = 'produto'
        destinado = true
        controla = true
        apura = true
        contagem.produto_venda++
      } else if (comp === 'produto_preparado') {
        galho = 'produto'
        destinado = true
        participa = true
        apura = true
        contagem.produto_preparado++
      } else if (comp === 'sem_item') {
        contagem.sem_item++
      } else {
        contagem.vazio++
      }

      rec.set('galho', galho)
      rec.set('destinado_venda', destinado)
      rec.set('participa_ft', participa)
      rec.set('controla_estoque', controla)
      rec.set('apura_custo_medio', apura)
      rec.set('gera_recorrencia', recorrencia)
      app.save(rec)
    }

    console.log(
      '[0377_backfill_classificacao] migrados: insumo_estoque=' +
        contagem.insumo_estoque +
        ' produto_venda=' +
        contagem.produto_venda +
        ' produto_preparado=' +
        contagem.produto_preparado +
        ' sem_item=' +
        contagem.sem_item +
        ' vazio=' +
        contagem.vazio,
    )
  },
  (app) => {
    // Sem reversão: os valores migrados são dados de negócio.
  },
)
