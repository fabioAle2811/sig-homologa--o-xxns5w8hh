/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0281: Inserção de regra de negócio CERBERO descontinuando
 * o seletor de multi-favorecido na criação do lançamento em lote.
 *
 * Módulo: Lancamentos
 * Título: Multi-favorecido em lote descontinuado na criacao
 * Status: Ativa
 * Origem: v0.0.1236
 * Regra: DADO uma criação de lançamento em lote, QUANDO o usuário abre o modal, ENTÃO o seletor de modo múltiplos favorecidos não é mais oferecido e todo novo lote nasce com favorecido único do cabeçalho, e lotes multi-favorecido já existentes permanecem editáveis pelo fluxo de edição automática.
 *
 * Idempotente: rodar duas vezes não duplica a regra.
 */

migrate(
  (app) => {
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const tituloRegra = 'Multi-favorecido em lote descontinuado na criacao'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: tituloRegra,
      })
    } catch (_) {}

    if (!regraExistente) {
      regraExistente = new Record(colRegras)
      regraExistente.set('modulo', 'Lancamentos')
      regraExistente.set('titulo', tituloRegra)
      regraExistente.set('status', 'Ativa')
      regraExistente.set('filial', '')
    }
    regraExistente.set('origem', 'v0.0.1236')
    regraExistente.set(
      'regra',
      'DADO uma criação de lançamento em lote, QUANDO o usuário abre o modal, ENTÃO o seletor de modo múltiplos favorecidos não é mais oferecido e todo novo lote nasce com favorecido único do cabeçalho, e lotes multi-favorecido já existentes permanecem editáveis pelo fluxo de edição automática.',
    )
    app.save(regraExistente)
    console.log(
      '[0281_regra_cerbero_multifav_descontinuado] Regra CERBERO sincronizada: "' +
        tituloRegra +
        '" (origem: v0.0.1236).',
    )
  },
  (app) => {
    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Multi-favorecido em lote descontinuado na criacao',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
