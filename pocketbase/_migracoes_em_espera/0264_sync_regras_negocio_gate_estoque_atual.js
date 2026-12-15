/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // -------------------------------------------------------------
    // Regra CERBERO na coleção regras_negocio
    // Idempotência obrigatória: checa existência antes de criar ou atualizar
    // -------------------------------------------------------------
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Gate de Estoque Atual de SKUs e Saldo Resultante'
    const textoRegra =
      'DADO um update ou create de sku via HTTP, QUANDO o payload altera estoque_atual, ENTÃO a operação é rejeitada com a mensagem de estoque gerenciado por movimentações ("Estoque Atual só pode ser alterado por movimentações de estoque" para update; e "Estoque inicial deve ser registrado por uma movimentação de abertura no estoque" para create quando estoque_atual > 0); nenhum papel é isento; escritas internas de hooks, endpoints e migrations continuam funcionando normalmente; e todo movimento de estoque no hook after-create registra o saldo_resultante resultante aplicado.'
    const versaoOrigem = 'v0.0.1179'
    const statusRegra = 'Ativa'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: moduloRegra,
          titulo: tituloRegra,
          tituloBusca: 'Gate de Estoque Atual',
        },
      )
    } catch (_) {
      existingRegra = null
    }

    if (existingRegra) {
      existingRegra.set('modulo', moduloRegra)
      existingRegra.set('titulo', tituloRegra)
      existingRegra.set('regra', textoRegra)
      existingRegra.set('status', statusRegra)
      existingRegra.set('origem', versaoOrigem)
      existingRegra.set('filial', '')
      app.save(existingRegra)
      console.log('[migration 0264] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
    } else {
      const novaRegra = new Record(regrasCol, {
        modulo: moduloRegra,
        titulo: tituloRegra,
        regra: textoRegra,
        status: statusRegra,
        origem: versaoOrigem,
        filial: '',
      })
      app.save(novaRegra)
      console.log('[migration 0264] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão da regra CERBERO
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Estoque" && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          titulo: 'Gate de Estoque Atual de SKUs e Saldo Resultante',
          tituloBusca: 'Gate de Estoque Atual',
        },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
