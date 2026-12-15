/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration: Registro da regra da flag "encerrada_em" (Parar/Retomar série)
 * na colecao `regras_negocio` — Reino de Hades.
 *
 * Contexto: a feature Parar/Retomar série de recorrência (campo encerrada_em,
 * mig de schema aplicada em v0.0.1702) entrou no ar em 08/11 SEM a regra
 * registrada no Hades — pendência de blindagem apontada na revisão do
 * roadmap v1.6. Esta mig semeia a regra faltante.
 *
 * Modulo "Lancamentos":
 * "Parar recorrência grava encerrada_em e mantém o histórico no DRE"
 *
 * Status="Ativa", origem="v0.0.1702", filial="" (aplica ao grupo inteiro).
 *
 * Nao altera dados existentes: apenas insere a regra se ainda nao existir
 * (idempotencia por modulo + titulo). Segunda execucao e no-op.
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[hades_encerrada_em]'

    try {
      console.log(LOG_PREFIX + ' Iniciando execucao da migracao...')

      const colRegras = app.findCollectionByNameOrId('regras_negocio')

      const def = {
        modulo: 'Lancamentos',
        titulo: 'Parar recorrência grava encerrada_em e mantém o histórico no DRE',
        regra:
          'DADO uma série de recorrência "Sempre" em lançamentos, QUANDO o usuário encerra a série pela tela ("Parar recorrência"), ENTÃO todos os registros da série recebem a flag encerrada_em (data ISO, espelhada em cada ocorrência) mantendo ativo=true — o histórico permanece no DRE e o motor (cron 03h) não gera novas ocorrências para a série; QUANDO o usuário retoma a série ("Retomar série"), ENTÃO a flag é limpa em toda a série e a geração volta; séries encerradas antes da flag (todos os irmãos ativo=false) permanecem mudas e voltam pelo reativar-serie.',
        status: 'Ativa',
        origem: 'v0.0.1702',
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
      if (!rec.getString('origem') || rec.getString('origem').indexOf('v0.0.1702') === -1) {
        throw new Error(LOG_PREFIX + ' Erro: origem deve conter v0.0.1702 na regra ' + rec.id)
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

      console.log(LOG_PREFIX + ' Migracao concluida com sucesso!')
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
        m: 'Lancamentos',
        t: 'Parar recorrência grava encerrada_em e mantém o histórico no DRE',
      })
      if (rec) {
        app.delete(rec)
        console.log('[hades_encerrada_em] rollback: removida regra id=' + rec.id)
      }
    } catch (_) {}
  },
)
