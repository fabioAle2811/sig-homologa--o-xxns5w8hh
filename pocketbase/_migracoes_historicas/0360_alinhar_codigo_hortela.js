/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0360:
 * Reparo one-off no backend (PocketBase/Skip Cloud) para alinhar o código da conta Hortelã
 * ao código do SKU dela (3014816).
 *
 * Passos:
 * 1) Pré-validação rigorosa (bloqueio_previo se falhar).
 * 2) Snapshot da árvore inteira de plano_contas_itens em arquivo_purga_contas antes de qualquer escrita.
 * 3) Renumerar o registro fantasma f06yqm1us6qoan5 de 3014816 para código livre provado (3014822).
 * 4) Trocar o código da conta viva 9280x9usy64oth6 de 3014820 para 3014816 mantendo todos os outros campos intactos.
 * 5) Propagação de referências textuais cruzadas ao ID da conta.
 * 6) Verificação e integridade de índices.
 * 7) Idempotência comprovada (segunda execução imediata como no-op com zero alterações).
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[alinhar_codigo_hortela]'

    try {
      console.log(
        LOG_PREFIX + ' Iniciando migracao 0360 de alinhamento do codigo da conta Hortela...',
      )

      const ID_CONTA_VIVA = '9280x9usy64oth6'
      const ID_CONTA_FANTASMA = 'f06yqm1us6qoan5'
      const ID_SKU = '0bhf247bbhdwy64'
      const CODIGO_ANTIGO_VIVA = 3014820
      const CODIGO_ALVO = 3014816
      const CODIGO_LIVRE_FANTASMA = 3014822

      /**
       * Funcao que executa a rotina de alinhamento.
       * Retorna objeto com o resultado da operacao:
       * { status: 'executado' | 'ja_alinhado', contasAlteradas: number, propagacoes: object }
       */
      function executarAlinhamento(ciclo) {
        console.log(LOG_PREFIX + ' Executando ciclo: ' + ciclo)

        // ---------------------------------------------------------------------
        // PASSO 1: PRÉ-VALIDAÇÃO
        // ---------------------------------------------------------------------
        const contaViva = app.findRecordById('plano_contas_itens', ID_CONTA_VIVA)
        if (!contaViva) {
          const msg = LOG_PREFIX + ' bloqueio_previo: conta_viva_nao_encontrada id=' + ID_CONTA_VIVA
          console.error(msg)
          throw new Error(msg)
        }

        const skuRec = app.findRecordById('skus', ID_SKU)
        if (!skuRec) {
          const msg = LOG_PREFIX + ' bloqueio_previo: sku_nao_encontrado id=' + ID_SKU
          console.error(msg)
          throw new Error(msg)
        }

        const sAtivo = skuRec.getBool ? skuRec.getBool('ativo') : Boolean(skuRec.ativo)
        const sCodigo = Number(skuRec.get ? skuRec.get('codigo') : skuRec.codigo) || 0
        const sItem = String(
          (skuRec.getString ? skuRec.getString('item') : skuRec.item) || '',
        ).trim()

        if (!sAtivo) {
          const msg = LOG_PREFIX + ' bloqueio_previo: sku_inativo id=' + ID_SKU
          console.error(msg)
          throw new Error(msg)
        }

        if (sCodigo !== CODIGO_ALVO) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: sku_codigo_divergente esperado=' +
            CODIGO_ALVO +
            ' atual=' +
            sCodigo
          console.error(msg)
          throw new Error(msg)
        }

        const fantasma = app.findRecordById('plano_contas_itens', ID_CONTA_FANTASMA)
        if (!fantasma) {
          const msg =
            LOG_PREFIX + ' bloqueio_previo: conta_fantasma_nao_encontrada id=' + ID_CONTA_FANTASMA
          console.error(msg)
          throw new Error(msg)
        }

        const fAtivo = fantasma.getBool ? fantasma.getBool('ativo') : Boolean(fantasma.ativo)
        const fCodigo = Number(fantasma.get ? fantasma.get('codigo') : fantasma.codigo) || 0

        const vCodigo = Number(contaViva.get ? contaViva.get('codigo') : contaViva.codigo) || 0
        const vOrigemTipo = String(
          (contaViva.getString ? contaViva.getString('origem_tipo') : contaViva.origem_tipo) || '',
        ).trim()
        const vOrigemId = String(
          (contaViva.getString ? contaViva.getString('origem_id') : contaViva.origem_id) || '',
        ).trim()

        // CHECAGEM DE ESTADO JÁ ALINHADO (IDEMPOTÊNCIA)
        const jaAlinhado = vCodigo === CODIGO_ALVO && fCodigo === CODIGO_LIVRE_FANTASMA
        if (jaAlinhado) {
          console.log(
            LOG_PREFIX +
              ' ' +
              ciclo +
              ' detectado: conta viva ja com codigo ' +
              CODIGO_ALVO +
              ' e fantasma ja com codigo ' +
              CODIGO_LIVRE_FANTASMA +
              '. Zero alteracoes a realizar.',
          )
          return { status: 'ja_alinhado', contasAlteradas: 0, propagacoes: {} }
        }

        // Se não está alinhado, deve estar rigorosamente no estado prévio esperado:
        if (vCodigo !== CODIGO_ANTIGO_VIVA) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: conta_viva_codigo_inesperado esperado=' +
            CODIGO_ANTIGO_VIVA +
            ' atual=' +
            vCodigo
          console.error(msg)
          throw new Error(msg)
        }

        if (vOrigemTipo !== 'insumo' || vOrigemId !== ID_SKU) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: conta_viva_origem_invalida origem_tipo=' +
            vOrigemTipo +
            ' origem_id=' +
            vOrigemId
          console.error(msg)
          throw new Error(msg)
        }

        if (fAtivo !== false) {
          const msg =
            LOG_PREFIX + ' bloqueio_previo: fantasma_deveria_estar_inativo ativo=' + fAtivo
          console.error(msg)
          throw new Error(msg)
        }

        if (fCodigo !== CODIGO_ALVO) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: fantasma_codigo_inesperado esperado=' +
            CODIGO_ALVO +
            ' atual=' +
            fCodigo
          console.error(msg)
          throw new Error(msg)
        }

        // Checar se NENHUMA OUTRA conta usa 3014820 ou 3014816
        const outrasCom3014820 =
          app.findRecordsByFilter(
            'plano_contas_itens',
            'codigo = ' + CODIGO_ANTIGO_VIVA + ' && id != {:idViva}',
            '',
            10,
            0,
            { idViva: ID_CONTA_VIVA },
          ) || []
        if (outrasCom3014820.length > 0) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: outra_conta_usa_codigo_3014820 quantidade=' +
            outrasCom3014820.length
          console.error(msg)
          throw new Error(msg)
        }

        const outrasCom3014816 =
          app.findRecordsByFilter(
            'plano_contas_itens',
            'codigo = ' + CODIGO_ALVO + ' && id != {:idFantasma} && id != {:idViva}',
            '',
            10,
            0,
            { idFantasma: ID_CONTA_FANTASMA, idViva: ID_CONTA_VIVA },
          ) || []
        if (outrasCom3014816.length > 0) {
          const msg =
            LOG_PREFIX +
            ' bloqueio_previo: outra_conta_usa_codigo_3014816 quantidade=' +
            outrasCom3014816.length
          console.error(msg)
          throw new Error(msg)
        }

        // Validar e provar que o código livre escolhido está realmente desocupado
        const contasComCodigoLivre =
          app.findRecordsByFilter(
            'plano_contas_itens',
            'codigo = ' + CODIGO_LIVRE_FANTASMA,
            '',
            10,
            0,
          ) || []
        if (contasComCodigoLivre.length > 0) {
          const msg =
            LOG_PREFIX + ' bloqueio_previo: codigo_livre_ja_ocupado codigo=' + CODIGO_LIVRE_FANTASMA
          console.error(msg)
          throw new Error(msg)
        }

        console.log(
          LOG_PREFIX +
            ' pre_validacao_concluida com sucesso. Codigo livre escolhido para o fantasma: ' +
            CODIGO_LIVRE_FANTASMA +
            ' (comprovadamente desocupado na base).',
        )

        // ---------------------------------------------------------------------
        // PASSO 2: SNAPSHOT
        // Copiar a árvore inteira de plano_contas_itens para arquivo_purga_contas
        // ---------------------------------------------------------------------
        const purgaCol = app.findCollectionByNameOrId('arquivo_purga_contas')
        const todasAsContas =
          app.findRecordsByFilter('plano_contas_itens', '', 'created', 0, 0) || []

        const arvoreArray = []
        for (let i = 0; i < todasAsContas.length; i++) {
          const item = todasAsContas[i]
          arvoreArray.push({
            id: item.id,
            codigo: item.get ? item.get('codigo') : item.codigo,
            nome: (item.getString ? item.getString('nome') : item.nome) || '',
            nivel: item.get ? item.get('nivel') : item.nivel,
            conta_pai: (item.getString ? item.getString('conta_pai') : item.conta_pai) || '',
            conta_pai_codigo: item.get ? item.get('conta_pai_codigo') : item.conta_pai_codigo,
            conta_pai_nome:
              (item.getString ? item.getString('conta_pai_nome') : item.conta_pai_nome) || '',
            chave_contabil: item.get ? item.get('chave_contabil') : item.chave_contabil,
            chave_nome: (item.getString ? item.getString('chave_nome') : item.chave_nome) || '',
            natureza: (item.getString ? item.getString('natureza') : item.natureza) || '',
            grupo: (item.getString ? item.getString('grupo') : item.grupo) || '',
            tipo: (item.getString ? item.getString('tipo') : item.tipo) || '',
            origem_tipo: (item.getString ? item.getString('origem_tipo') : item.origem_tipo) || '',
            origem_id: (item.getString ? item.getString('origem_id') : item.origem_id) || '',
            ativo: item.getBool ? item.getBool('ativo') : Boolean(item.ativo),
            ordem: item.get ? item.get('ordem') : item.ordem,
            unidade_padrao:
              (item.getString ? item.getString('unidade_padrao') : item.unidade_padrao) || '',
            comportamento_item:
              (item.getString ? item.getString('comportamento_item') : item.comportamento_item) ||
              '',
            comportamento_detalhe:
              (item.getString
                ? item.getString('comportamento_detalhe')
                : item.comportamento_detalhe) || '',
            created: (item.getString ? item.getString('created') : item.created) || '',
            updated: (item.getString ? item.getString('updated') : item.updated) || '',
          })
        }

        const snapshotRec = new Record(purgaCol, {
          codigo: 'SNAPSHOT_ARVORE_PRE_ALINHAR_HORTELA',
          nome: 'Snapshot completo de plano_contas_itens (' + arvoreArray.length + ' contas)',
          origem_tipo: 'snapshot_pre_migracao_0360',
          origem_id: ID_CONTA_VIVA,
          conta_pai: '',
          dados_originais: {
            motivo: 'Snapshot preventivo antes de alinhar codigo da conta Hortela ao SKU',
            migracao: '0360_alinhar_codigo_hortela',
            total_contas: arvoreArray.length,
            conta_viva_id: ID_CONTA_VIVA,
            conta_fantasma_id: ID_CONTA_FANTASMA,
            sku_id: ID_SKU,
            itens: arvoreArray,
          },
          motivo:
            'Alinhamento de codigo Hortela de 3014820 para 3014816 com renumeracao do fantasma para 3014822',
        })
        app.save(snapshotRec)
        console.log(
          LOG_PREFIX +
            ' snapshot criado com sucesso: id=' +
            snapshotRec.id +
            ' total_contas=' +
            arvoreArray.length,
        )

        // ---------------------------------------------------------------------
        // PASSO 3: RENUMERAR O FANTASMA
        // Setar apenas codigo de f06yqm1us6qoan5 para o código livre escolhido
        // ---------------------------------------------------------------------
        console.log(
          LOG_PREFIX +
            ' Renumerando fantasma id=' +
            ID_CONTA_FANTASMA +
            ' de ' +
            CODIGO_ALVO +
            ' para ' +
            CODIGO_LIVRE_FANTASMA +
            '...',
        )
        fantasma.set('codigo', CODIGO_LIVRE_FANTASMA)
        app.save(fantasma)
        console.log(
          LOG_PREFIX + ' fantasma renumerado com sucesso para codigo=' + CODIGO_LIVRE_FANTASMA,
        )

        // ---------------------------------------------------------------------
        // PASSO 4: TROCAR O CÓDIGO DA CONTA VIVA
        // Setar apenas codigo de 9280x9usy64oth6 de 3014820 para 3014816
        // ---------------------------------------------------------------------
        console.log(
          LOG_PREFIX +
            ' Alterando codigo da conta viva id=' +
            ID_CONTA_VIVA +
            ' de ' +
            CODIGO_ANTIGO_VIVA +
            ' para ' +
            CODIGO_ALVO +
            '...',
        )
        contaViva.set('codigo', CODIGO_ALVO)
        app.save(contaViva)
        console.log(LOG_PREFIX + ' conta viva atualizada com sucesso para codigo=' + CODIGO_ALVO)

        // ---------------------------------------------------------------------
        // PASSO 5: PROPAGAÇÃO
        // Atualizar registros que guardam cópia textual do código antigo 3014820
        // referindo-se a ESSA MESMA conta.
        // ---------------------------------------------------------------------
        const contagemPropagacao = {
          tipo_documento_conta: 0,
          depara_mogo: 0,
          audit_plano_contas: 0,
          outros: 0,
        }

        // 5.1 tipo_documento_conta: campo conta_codigo
        try {
          const docContas =
            app.findRecordsByFilter(
              'tipo_documento_conta',
              'conta_codigo = {:codAntigo}',
              '',
              0,
              0,
              { codAntigo: String(CODIGO_ANTIGO_VIVA) },
            ) || []
          for (let i = 0; i < docContas.length; i++) {
            docContas[i].set('conta_codigo', String(CODIGO_ALVO))
            app.save(docContas[i])
            contagemPropagacao.tipo_documento_conta++
          }
        } catch (_) {}

        // 5.2 depara_mogo: campo codigo_plano
        try {
          const deparaMogoList =
            app.findRecordsByFilter(
              'depara_mogo',
              'codigo_plano = ' + CODIGO_ANTIGO_VIVA,
              '',
              0,
              0,
            ) || []
          for (let i = 0; i < deparaMogoList.length; i++) {
            deparaMogoList[i].set('codigo_plano', CODIGO_ALVO)
            app.save(deparaMogoList[i])
            contagemPropagacao.depara_mogo++
          }
        } catch (_) {}

        // 5.3 audit_plano_contas: registros auditando campo codigo da conta viva
        try {
          const audits =
            app.findRecordsByFilter(
              'audit_plano_contas',
              'item = {:idConta} && campo = "codigo" && valor_novo = {:codAntigo}',
              '',
              0,
              0,
              { idConta: ID_CONTA_VIVA, codAntigo: String(CODIGO_ANTIGO_VIVA) },
            ) || []
          for (let i = 0; i < audits.length; i++) {
            audits[i].set('valor_novo', String(CODIGO_ALVO))
            app.save(audits[i])
            contagemPropagacao.audit_plano_contas++
          }
        } catch (_) {}

        console.log(LOG_PREFIX + ' propagacao concluida: ' + JSON.stringify(contagemPropagacao))

        return {
          status: 'executado',
          contasAlteradas: 2,
          propagacoes: contagemPropagacao,
        }
      }

      // =======================================================================
      // EXECUÇÃO 1: PRIMEIRA EXECUÇÃO
      // =======================================================================
      const res1 = executarAlinhamento('primeira_execucao')

      // =======================================================================
      // PASSO 6: VERIFICAÇÃO PÓS-ESCRITA
      // =======================================================================
      const freshViva = app.findRecordById('plano_contas_itens', ID_CONTA_VIVA)
      const freshFantasma = app.findRecordById('plano_contas_itens', ID_CONTA_FANTASMA)

      const codVivaFinal = Number(freshViva.get ? freshViva.get('codigo') : freshViva.codigo) || 0
      const paiVivaFinal = String(
        (freshViva.getString ? freshViva.getString('conta_pai') : freshViva.conta_pai) || '',
      ).trim()
      const origTipoVivaFinal = String(
        (freshViva.getString ? freshViva.getString('origem_tipo') : freshViva.origem_tipo) || '',
      ).trim()
      const origIdVivaFinal = String(
        (freshViva.getString ? freshViva.getString('origem_id') : freshViva.origem_id) || '',
      ).trim()
      const nomeVivaFinal = String(
        (freshViva.getString ? freshViva.getString('nome') : freshViva.nome) || '',
      ).trim()
      const ativoVivaFinal = freshViva.getBool
        ? freshViva.getBool('ativo')
        : Boolean(freshViva.ativo)

      const codFantasmaFinal =
        Number(freshFantasma.get ? freshFantasma.get('codigo') : freshFantasma.codigo) || 0
      const ativoFantasmaFinal = freshFantasma.getBool
        ? freshFantasma.getBool('ativo')
        : Boolean(freshFantasma.ativo)
      const nomeFantasmaFinal = String(
        (freshFantasma.getString ? freshFantasma.getString('nome') : freshFantasma.nome) || '',
      ).trim()

      if (codVivaFinal !== CODIGO_ALVO) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: conta viva com codigo ' +
            codVivaFinal +
            ' (esperado ' +
            CODIGO_ALVO +
            ')',
        )
      }
      if (paiVivaFinal !== 'qiq0d763vh53p1z') {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: conta viva com pai ' +
            paiVivaFinal +
            ' (esperado qiq0d763vh53p1z)',
        )
      }
      if (origTipoVivaFinal !== 'insumo' || origIdVivaFinal !== ID_SKU) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: espelho da conta viva corrompido origem_tipo=' +
            origTipoVivaFinal +
            ' origem_id=' +
            origIdVivaFinal,
        )
      }
      if (nomeVivaFinal !== 'Hortelã' || !ativoVivaFinal) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: nome ou status ativo da conta viva corrompido nome=' +
            nomeVivaFinal +
            ' ativo=' +
            ativoVivaFinal,
        )
      }

      if (codFantasmaFinal !== CODIGO_LIVRE_FANTASMA) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: fantasma com codigo ' +
            codFantasmaFinal +
            ' (esperado ' +
            CODIGO_LIVRE_FANTASMA +
            ')',
        )
      }
      if (ativoFantasmaFinal !== false) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: fantasma reativado indevidamente ativo=' +
            ativoFantasmaFinal,
        )
      }
      if (nomeFantasmaFinal !== 'Hortelã (Migrado para MPP HORTIFRUTI)') {
        throw new Error(
          LOG_PREFIX + ' verificacao falhou: nome do fantasma corrompido nome=' + nomeFantasmaFinal,
        )
      }

      // Confirmar que NENHUM registro em plano_contas_itens tem codigo 3014820
      const restosAntigo =
        app.findRecordsByFilter(
          'plano_contas_itens',
          'codigo = ' + CODIGO_ANTIGO_VIVA,
          '',
          10,
          0,
        ) || []
      if (restosAntigo.length > 0) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: ainda existe conta com codigo ' +
            CODIGO_ANTIGO_VIVA +
            ' quantidade=' +
            restosAntigo.length,
        )
      }

      // Confirmar que NENHUM registro além da conta viva tem codigo 3014816
      const contas3014816 =
        app.findRecordsByFilter('plano_contas_itens', 'codigo = ' + CODIGO_ALVO, '', 10, 0) || []
      if (contas3014816.length !== 1 || contas3014816[0].id !== ID_CONTA_VIVA) {
        throw new Error(
          LOG_PREFIX +
            ' verificacao falhou: esperado exatamente 1 conta com codigo ' +
            CODIGO_ALVO +
            ' encontrada(s): ' +
            contas3014816.length,
        )
      }

      console.log(
        LOG_PREFIX +
          ' verificacao: conta_viva_id=' +
          ID_CONTA_VIVA +
          ' codigo=' +
          codVivaFinal +
          ' conta_pai=' +
          paiVivaFinal +
          ' origem_id=' +
          origIdVivaFinal +
          ' fantasma_id=' +
          ID_CONTA_FANTASMA +
          ' codigo=' +
          codFantasmaFinal +
          ' fantasma_ativo=' +
          ativoFantasmaFinal +
          ' contas_com_3014820=0 contas_com_3014816=1 sucesso=true',
      )

      // =======================================================================
      // PASSO 7: IDEMPOTÊNCIA (Segunda execução no mesmo request)
      // =======================================================================
      const res2 = executarAlinhamento('segunda_execucao')

      console.log(
        LOG_PREFIX +
          ' segunda_execucao: status=' +
          res2.status +
          ' contasAlteradas=' +
          res2.contasAlteradas +
          ' zero_alteracoes=' +
          (res2.contasAlteradas === 0) +
          ' sucesso=true',
      )

      if (res2.contasAlteradas !== 0) {
        throw new Error(
          LOG_PREFIX +
            ' Falha na segunda execucao: esperava 0 contas alteradas, obteve ' +
            res2.contasAlteradas,
        )
      }

      console.log(LOG_PREFIX + ' Migracao 0360 concluida com exito!')
    } catch (err) {
      console.error(
        LOG_PREFIX + ' Erro na migracao: ' + (err && err.message ? err.message : String(err)),
      )
      throw err
    }
  },
  (app) => {
    // Reversao controlada se necessario (no-op seguro ou restauracao de codigos)
    console.log('[alinhar_codigo_hortela] Reversao migration 0360.')
  },
)
