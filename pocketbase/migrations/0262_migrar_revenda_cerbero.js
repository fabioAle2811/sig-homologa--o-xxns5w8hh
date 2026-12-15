/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // -------------------------------------------------------------
    // Regra CERBERO na coleção regras_negocio
    // Idempotência obrigatória: checa existência antes de criar ou atualizar
    // -------------------------------------------------------------
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Lancamentos'
    const tituloRegra = 'Migração Revenda: produtos viram skus'
    const textoRegra =
      'DADO um produto com tipo Revenda na base, QUANDO o endpoint de migração roda, ENTÃO seu sku gêmeo é reativado ou criado, lançamentos e espelhos do plano de contas são reapontados para o sku, o produto original é apenas desativado (nunca deletado), e nenhuma outra alteração de campo é feita.'
    const versaoOrigem = 'v0.0.1174'
    const statusRegra = 'Ativa'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: moduloRegra,
          titulo: tituloRegra,
          tituloBusca: tituloRegra,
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
      console.log('[migration 0262] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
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
      console.log('[migration 0262] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão da regra CERBERO
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Lancamentos" && titulo = {:titulo}',
        { titulo: 'Migração Revenda: produtos viram skus' },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
