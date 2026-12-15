/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0374: Registro da regra CERBERO de fuso horario na colecao `regras_negocio`.
 *
 * Modulo "Integridade":
 * "Data de hoje em todo o sistema usa o fuso America/Sao_Paulo (UTC-3): todo hook,
 *  endpoint ou cron que calcular a data corrente ou janela de datas subtrai 3h antes
 *  de ler componentes UTC; nunca UTC puro; timestamps de autodate (created/updated)
 *  permanecem UTC."
 *
 * Status="Ativa", origem="v0.0.1652", filial="" (aplica ao grupo inteiro).
 *
 * Nao altera dados existentes: apenas insere a regra se ainda nao existir
 * (idempotencia por modulo + titulo). Segunda execucao e no-op.
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[cerbero_regras]'

    try {
      console.log(LOG_PREFIX + ' Iniciando execucao da migracao 0374...')

      const colRegras = app.findCollectionByNameOrId('regras_negocio')

      const def = {
        modulo: 'Integridade',
        titulo: 'Data de hoje em todo o sistema usa o fuso America/Sao_Paulo (UTC-3)',
        regra:
          'DADO um hook, endpoint ou cron que calcula a data corrente ou uma janela de datas, QUANDO ele produzir o dia de hoje, ENTAO subtrair 3h do instante atual antes de ler componentes UTC (fuso America/Sao_Paulo), nunca usar UTC puro; timestamps de autodate (created/updated) permanecem em UTC e nao sao regravados.',
        status: 'Ativa',
        origem: 'v0.0.1652',
        filial: '',
      }

      const buscar = () => {
        try {
          return app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
            m: def.modulo,
            t: def.titulo,
          })
        } catch (_) {
          return null
        }
      }

      // Primeira execucao: insere se ausente
      let existente = buscar()
      if (existente) {
        console.log(LOG_PREFIX + ' regra ja presente na base: id=' + existente.id)
      } else {
        const novo = new Record(colRegras)
        novo.set('modulo', def.modulo)
        novo.set('titulo', def.titulo)
        novo.set('regra', def.regra)
        novo.set('status', def.status)
        novo.set('origem', def.origem)
        novo.set('filial', def.filial)
        app.save(novo)
        console.log(LOG_PREFIX + ' regra criada com sucesso: id=' + novo.id)
      }

      // Verificacao: a regra precisa existir, Ativa, com origem e filial corretas
      const rec = buscar()
      if (!rec) {
        throw new Error(LOG_PREFIX + ' Falha critica: regra nao encontrada apos insercao')
      }
      if (rec.getString('status') !== 'Ativa') {
        throw new Error(LOG_PREFIX + ' Erro: status divergente na regra ' + rec.id)
      }
      if (!rec.getString('origem') || rec.getString('origem').indexOf('v0.0.1652') === -1) {
        throw new Error(LOG_PREFIX + ' Erro: origem deve conter v0.0.1652 na regra ' + rec.id)
      }
      if (rec.getString('filial') !== '') {
        throw new Error(LOG_PREFIX + ' Erro: filial deve ser vazia na regra ' + rec.id)
      }

      // Segunda execucao: deve ser no-op
      const existente2 = buscar()
      console.log(
        LOG_PREFIX +
          ' segunda_execucao: zero_alteracoes=' +
          (existente2 !== null && existente2.id === rec.id),
      )

      console.log(LOG_PREFIX + ' Migracao 0374 concluida com sucesso!')
    } catch (err) {
      console.log(
        LOG_PREFIX +
          ' Erro durante a execucao: ' +
          (err && err.message ? err.message : String(err)),
      )
      throw err
    }
  },
  (app) => {
    // Reversao: remove apenas a regra inserida por esta migracao
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Integridade',
        t: 'Data de hoje em todo o sistema usa o fuso America/Sao_Paulo (UTC-3)',
      })
      if (rec) {
        app.delete(rec)
        console.log('[cerbero_regras] rollback: removida regra id=' + rec.id)
      }
    } catch (_) {}
  },
)
