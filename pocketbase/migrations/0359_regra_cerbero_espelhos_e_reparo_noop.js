/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0359: Registro das regras CERBERO na coleção `regras_negocio`:
 * 1. Módulo "Migracoes": "Toda migracao em lote verifica os espelhos antes de encerrar"
 * 2. Módulo "Integridade": "Segunda execucao de reparo e no-op e nunca bloqueio"
 *
 * Ambas com status="Ativa", origem="v0.0.1616" e filial="" (aplicam ao grupo inteiro).
 *
 * Idempotência rigorosa por modulo + titulo: antes de inserir, busca registro
 * existente com mesmo modulo e titulo. Se já existir, não insere, não atualiza e
 * reporta como já presente.
 *
 * Inclui verificação automatizada e segunda execução completa no mesmo request
 * confirmando zero alterações.
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[cerbero_regras]'

    try {
      console.log(LOG_PREFIX + ' Iniciando execucao da migracao 0359...')

      const colRegras = app.findCollectionByNameOrId('regras_negocio')

      const definicoesRegras = [
        {
          modulo: 'Migracoes',
          titulo: 'Toda migracao em lote verifica os espelhos antes de encerrar',
          regra:
            'DADO uma migracao que cria ou reclassifica registros em lote no Plano de Contas, QUANDO a escrita termina, ENTAO verificar e preencher origem_tipo e origem_id de cada conta de nivel 4 criada, abortando a aplicacao parcial se qualquer conta com comportamento_item exigir item e ficar sem ponte, e registrar a contagem de contas com comportamento_item de insumo e origem_id vazio, que deve ser zero.',
          status: 'Ativa',
          origem: 'v0.0.1616',
          filial: '',
        },
        {
          modulo: 'Integridade',
          titulo: 'Segunda execucao de reparo e no-op e nunca bloqueio',
          regra:
            'DADO um endpoint de reparo cujo gate verifica se um campo esta vazio, QUANDO a reexecucao encontrar esse campo ja preenchido, ENTAO responder como no-op com sucesso e zero alteracoes, reservando o bloqueio apenas para falha real, que e registro inexistente, documento divergente ou conta diferente.',
          status: 'Ativa',
          origem: 'v0.0.1616',
          filial: '',
        },
      ]

      /**
       * Funcao auxiliar idempotente de insercao de regras
       * Retorna { insertedIds: string[], alreadyPresentIds: string[], totalCreated: number }
       */
      function sincronizarRegras(rotuloCiclo) {
        const idsInseridos = []
        const idsJaPresentes = []
        let criados = 0

        for (let i = 0; i < definicoesRegras.length; i++) {
          const def = definicoesRegras[i]

          // Busca idempotente previa por modulo e titulo (sem depender exclusivamente do indice unico)
          let registroExistente = null
          try {
            registroExistente = app.findFirstRecordByFilter(
              'regras_negocio',
              'modulo = {:m} && titulo = {:t}',
              { m: def.modulo, t: def.titulo },
            )
          } catch (_) {
            registroExistente = null
          }

          if (registroExistente) {
            console.log(
              LOG_PREFIX +
                ' ' +
                rotuloCiclo +
                ' - regra ja presente na base: id=' +
                registroExistente.id +
                ' modulo="' +
                def.modulo +
                '" titulo="' +
                def.titulo +
                '" status="' +
                registroExistente.getString('status') +
                '"',
            )
            idsJaPresentes.push({
              id: registroExistente.id,
              modulo: def.modulo,
              titulo: def.titulo,
            })
          } else {
            const novoRegistro = new Record(colRegras)
            novoRegistro.set('modulo', def.modulo)
            novoRegistro.set('titulo', def.titulo)
            novoRegistro.set('regra', def.regra)
            novoRegistro.set('status', def.status)
            novoRegistro.set('origem', def.origem)
            novoRegistro.set('filial', def.filial)

            app.save(novoRegistro)
            criados++

            console.log(
              LOG_PREFIX +
                ' ' +
                rotuloCiclo +
                ' - regra criada com sucesso: id=' +
                novoRegistro.id +
                ' modulo="' +
                def.modulo +
                '" titulo="' +
                def.titulo +
                '"',
            )
            idsInseridos.push({
              id: novoRegistro.id,
              modulo: def.modulo,
              titulo: def.titulo,
            })
          }
        }

        return { idsInseridos, idsJaPresentes, criados }
      }

      // ----------------------------------------------------
      // PRIMEIRA EXECUCAO
      // ----------------------------------------------------
      const resultado1 = sincronizarRegras('primeira_execucao')

      // Reler os registros diretamente do banco para verificacao
      const registrosLidos1 = []
      for (let i = 0; i < definicoesRegras.length; i++) {
        const def = definicoesRegras[i]
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          { m: def.modulo, t: def.titulo },
        )
        if (!rec) {
          throw new Error(
            LOG_PREFIX +
              ' Falha critica: regra nao encontrada apos insercao: modulo="' +
              def.modulo +
              '" titulo="' +
              def.titulo +
              '"',
          )
        }
        registrosLidos1.push({
          id: rec.id,
          modulo: rec.getString('modulo'),
          titulo: rec.getString('titulo'),
          status: rec.getString('status'),
          origem: rec.getString('origem'),
          filial: rec.getString('filial'),
        })
      }

      // Log exigido: prefixo [cerbero_regras] inserted contendo os ids criados, modulo e titulo de cada regra
      const logInsertedDetalhes = registrosLidos1
        .map((r) => 'id=' + r.id + ' modulo="' + r.modulo + '" titulo="' + r.titulo + '"')
        .join('; ')

      console.log(
        LOG_PREFIX +
          ' inserted: criados=' +
          resultado1.criados +
          ' regras=[' +
          logInsertedDetalhes +
          ']',
      )

      // ----------------------------------------------------
      // SEGUNDA EXECUCAO (no mesmo request/contexto)
      // ----------------------------------------------------
      const resultado2 = sincronizarRegras('segunda_execucao')

      // Log exigido: prefixo [cerbero_regras] segunda_execucao confirmando zero registros criados e as duas regras já presentes
      const logSegundaDetalhes = resultado2.idsJaPresentes
        .map((r) => 'id=' + r.id + ' modulo="' + r.modulo + '" titulo="' + r.titulo + '"')
        .join('; ')

      console.log(
        LOG_PREFIX +
          ' segunda_execucao: criados=' +
          resultado2.criados +
          ' zero_alteracoes=' +
          (resultado2.criados === 0) +
          ' ja_presentes=[' +
          logSegundaDetalhes +
          ']',
      )

      if (resultado2.criados !== 0) {
        throw new Error(
          LOG_PREFIX +
            ' Erro na segunda execucao: foram criados ' +
            resultado2.criados +
            ' registros (esperado: 0)',
        )
      }

      // Verificacao de integridade final das duas regras lidas
      for (let i = 0; i < registrosLidos1.length; i++) {
        const r = registrosLidos1[i]
        if (r.status !== 'Ativa') {
          throw new Error(LOG_PREFIX + ' Erro: status divergente na regra ' + r.id)
        }
        if (!r.origem || r.origem.indexOf('v0.0.1616') === -1) {
          throw new Error(LOG_PREFIX + ' Erro: origem deve conter v0.0.1616 na regra ' + r.id)
        }
        if (r.filial !== '') {
          throw new Error(LOG_PREFIX + ' Erro: filial deve ser vazia na regra ' + r.id)
        }
      }

      console.log(LOG_PREFIX + ' Migracao 0359 concluida com sucesso!')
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
    // Reversao segura (apenas se necessario desfazer a migracao)
    try {
      const titulosParaRemover = [
        {
          modulo: 'Migracoes',
          titulo: 'Toda migracao em lote verifica os espelhos antes de encerrar',
        },
        {
          modulo: 'Integridade',
          titulo: 'Segunda execucao de reparo e no-op e nunca bloqueio',
        },
      ]

      for (let i = 0; i < titulosParaRemover.length; i++) {
        const item = titulosParaRemover[i]
        try {
          const rec = app.findFirstRecordByFilter(
            'regras_negocio',
            'modulo = {:m} && titulo = {:t}',
            { m: item.modulo, t: item.titulo },
          )
          if (rec) {
            app.delete(rec)
            console.log('[cerbero_regras] rollback: removida regra id=' + rec.id)
          }
        } catch (_) {}
      }
    } catch (err) {
      console.log(
        '[cerbero_regras] Erro no rollback: ' + (err && err.message ? err.message : String(err)),
      )
    }
  },
)
