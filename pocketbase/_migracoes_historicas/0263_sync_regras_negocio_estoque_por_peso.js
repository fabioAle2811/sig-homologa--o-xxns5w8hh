/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // -------------------------------------------------------------
    // Regra CERBERO na coleção regras_negocio
    // Idempotência obrigatória: checa existência antes de criar ou atualizar
    // -------------------------------------------------------------
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Lancamentos'
    const tituloRegra = 'Estoque por Peso: quantidade vem do Peso do lançamento'
    const textoRegra =
      'DADO um lançamento validado vinculado a sku ou produto, QUANDO o sistema gera o movimento de estoque com origem NF-e, ENTÃO a quantidade do movimento vem do peso_total do lançamento quando maior que zero, senão do qtd, senão 1; a unidade do movimento é a unidade_contagem do sku (vazia para produto); documento é sempre o id do lançamento; existe checagem única de duplicidade por documento em todos os caminhos de criação (validação, recálculo retroativo e regeneração), evitando movimentos repetidos.'
    const versaoOrigem = 'v0.0.1177'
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
      console.log('[migration 0263] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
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
      console.log('[migration 0263] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão da regra CERBERO
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Lancamentos" && titulo = {:titulo}',
        { titulo: 'Estoque por Peso: quantidade vem do Peso do lançamento' },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
