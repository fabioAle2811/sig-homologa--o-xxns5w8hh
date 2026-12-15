/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0304: Sincronização CERBERO — Motor de recorrência: série ativa por qualquer irmão ativo.
 *
 * Regra: "Motor de recorrência considera série ativa se qualquer irmão estiver ativo; séries com todos os irmãos inativos permanecem mudas"
 * Módulo: "Lancamentos"
 * Status: "Ativa"
 * Origem: "v0.0.1329"
 * Texto (DADO/QUANDO/ENTÃO):
 * "DADO o motor de recorrência 'Sempre' (cron diário e endpoints), QUANDO avaliar se uma série deve gerar novas parcelas até o mês corrente, ENTÃO a série é considerada ativa se QUALQUER irmão dela tiver ativo = true, independentemente do status ativo da origem, permitindo que séries com origem inativada continuem gerando parcelas normalmente (caso ECAD), enquanto séries em que TODOS os irmãos estão inativos (ativo = false) permanecem mudas como séries encerradas."
 *
 * Idempotente: atualiza se já existir regra com o mesmo título, ou insere se não existir.
 */
migrate(
  (app) => {
    const TITULO =
      'Motor de recorrência considera série ativa se qualquer irmão estiver ativo; séries com todos os irmãos inativos permanecem mudas'
    const MODULO = 'Lancamentos'
    const STATUS = 'Ativa'
    const ORIGEM = 'v0.0.1329'
    const REGRA =
      'DADO o motor de recorrência "Sempre" (cron diário e endpoints), QUANDO avaliar se uma série deve gerar novas parcelas até o mês corrente, ENTÃO a série é considerada ativa se QUALQUER irmão dela tiver ativo = true, independentemente do status ativo da origem, permitindo que séries com origem inativada continuem gerando parcelas normalmente (caso ECAD), enquanto séries em que TODOS os irmãos estão inativos (ativo = false) permanecem mudas como séries encerradas.'

    let existing = null
    try {
      existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo: TITULO,
      })
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', MODULO)
      existing.set('regra', REGRA)
      existing.set('status', STATUS)
      existing.set('origem', ORIGEM)
      app.save(existing)
      console.log(
        '[0304_regra_cerbero_recorrencia_qualquer_irmao_ativo] Regra CERBERO atualizada: "' +
          TITULO +
          '" (id: ' +
          existing.id +
          ')',
      )
    } else {
      const collection = app.findCollectionByNameOrId('regras_negocio')
      const record = new Record(collection)
      record.set('titulo', TITULO)
      record.set('modulo', MODULO)
      record.set('regra', REGRA)
      record.set('status', STATUS)
      record.set('origem', ORIGEM)
      app.save(record)
      console.log(
        '[0304_regra_cerbero_recorrencia_qualquer_irmao_ativo] Regra CERBERO criada: "' +
          TITULO +
          '" (id: ' +
          record.id +
          ')',
      )
    }
  },
  (app) => {
    try {
      const existing = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:titulo}', {
        titulo:
          'Motor de recorrência considera série ativa se qualquer irmão estiver ativo; séries com todos os irmãos inativos permanecem mudas',
      })
      if (existing) {
        app.delete(existing)
      }
    } catch (_) {}
  },
)
