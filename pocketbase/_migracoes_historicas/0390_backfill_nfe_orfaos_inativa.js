/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0390: Backfill de rascunhos-pai órfãos de NF-e (fila de conferência).
 *
 * Seleciona lancamentos com:
 *  - origem_importacao = 'importacao-automatica-nfe'
 *  - ativo = true
 *  - aguardando_aprovacao = true
 *  - validado diferente de true
 *  - is_rateio_master diferente de true
 * e que possuam pelo menos um OUTRO registro ATIVO com o mesmo vínculo de NF
 * (chave_acesso; fallback documento quando a chave estiver vazia) com
 * validado = true. Para cada um, set ativo=false. NUNCA deleta.
 *
 * Idempotente: segunda execução é no-op (regra CERBERO mig 0359 — registros
 * já inativados saem do próprio filtro de elegíveis).
 *
 * Regra CERBERO "toda migracao em lote verifica os espelhos antes de encerrar":
 * esta migração não cria nem reclassifica contas do Plano de Contas (não toca
 * em plano_contas_itens), então a verificação de pontes origem_tipo/origem_id
 * é executada como checagem de integridade e deve reportar zero pendências.
 */

migrate(
  (app) => {
    const LOG = '[backfill_nfe_orfaos]'

    try {
      console.log(LOG + ' Iniciando backfill de rascunhos-pai orfãos de NF-e...')

      // ---------------------------------------------------------------
      // Coleta de elegíveis: rascunhos de importação automática ainda
      // ativos e pendentes, sem is_rateio_master.
      // ---------------------------------------------------------------
      const elegiveis = app.findRecordsByFilter(
        'lancamentos',
        "origem_importacao = 'importacao-automatica-nfe' && ativo = true && aguardando_aprovacao = true && validado != true && is_rateio_master != true",
        'created',
        0,
        0,
      )
      console.log(LOG + ' Candidatos (ativos, pendentes, nao-master): ' + elegiveis.length)

      let inativados = 0
      const idsInativados = []
      const nfsAfetadas = []

      for (let i = 0; i < elegiveis.length; i++) {
        const candidato = elegiveis[i]
        const candId = String(candidato.id || '')
        if (!candId) {
          continue
        }

        // Vínculo de NF (preferindo chave_acesso; fallback documento).
        let chaveAcesso = ''
        let documento = ''
        try {
          chaveAcesso = String(candidato.getString('chave_acesso') || '').trim()
        } catch (_) {
          chaveAcesso = ''
        }
        try {
          documento = String(candidato.getString('documento') || '').trim()
        } catch (_) {
          documento = ''
        }

        const campoVinculo = chaveAcesso !== '' ? 'chave_acesso' : 'documento'
        const valorVinculo = chaveAcesso !== '' ? chaveAcesso : documento
        if (valorVinculo === '') {
          continue
        }

        // Outros registros ativos da mesma NF com validado = true?
        let validadasDaNf = []
        try {
          validadasDaNf = app.findRecordsByFilter(
            'lancamentos',
            campoVinculo +
              ' = {:v} && ativo = true && validado = true && id != {:id} && origem_importacao = {:o}',
            '',
            1,
            0,
            { v: valorVinculo, id: candId, o: 'importacao-automatica-nfe' },
          )
        } catch (_) {
          validadasDaNf = []
        }
        if (!validadasDaNf || validadasDaNf.length === 0) {
          continue
        }

        // Elegível confirmado: inativa (nunca deleta).
        try {
          candidato.set('ativo', false)
          app.save(candidato)
          inativados++
          idsInativados.push(candId)
          const nf = documento !== '' ? documento : valorVinculo
          if (nfsAfetadas.indexOf(nf) === -1) {
            nfsAfetadas.push(nf)
          }
          console.log(
            LOG +
              ' inativado: lancamento_id=' +
              candId +
              ' nf=' +
              nf +
              ' (ativo=false, nada deletado)',
          )
        } catch (errSave) {
          console.log(LOG + ' erro ao inativar lancamento_id=' + candId + ': ' + String(errSave))
        }
      }

      console.log(
        LOG +
          ' RESUMO primeira_execucao: inativados=' +
          inativados +
          ' ids=[' +
          idsInativados.join(',') +
          '] nfs=[' +
          nfsAfetadas.join(',') +
          ']',
      )

      // ---------------------------------------------------------------
      // Verificação de espelhos do Plano de Contas (regra CERBERO mig
      // 0359): a migração não cria/reclassifica contas, então toda conta
      // de nível 4 com comportamento_item exigindo item deve ter ponte
      // (origem_tipo + origem_id) preenchida.
      // ---------------------------------------------------------------
      let contasItemSemPonte = 0
      try {
        const n4 = app.findRecordsByFilter('plano_contas_itens', 'nivel = 4', '', 0, 0)
        for (let k = 0; k < n4.length; k++) {
          const c = n4[k]
          let comportamento = ''
          let origemTipo = ''
          let origemId = ''
          try {
            comportamento = String(c.getString('comportamento_item') || '').trim()
          } catch (_) {
            comportamento = ''
          }
          try {
            origemTipo = String(c.getString('origem_tipo') || '').trim()
          } catch (_) {
            origemTipo = ''
          }
          try {
            origemId = String(c.getString('origem_id') || '').trim()
          } catch (_) {
            origemId = ''
          }
          if (comportamento === 'insumo' && origemTipo === '' && origemId === '') {
            contasItemSemPonte++
          }
        }
      } catch (errEspelhos) {
        console.log(LOG + ' aviso_verificacao_espelhos: ' + String(errEspelhos))
      }
      console.log(LOG + ' verificacao_espelhos: contas_item_sem_ponte=' + contasItemSemPonte)

      // ---------------------------------------------------------------
      // SEGUNDA EXECUÇÃO: deve ser no-op (regra CERBERO mig 0359).
      // ---------------------------------------------------------------
      const elegiveis2 = app.findRecordsByFilter(
        'lancamentos',
        "origem_importacao = 'importacao-automatica-nfe' && ativo = true && aguardando_aprovacao = true && validado != true && is_rateio_master != true",
        'created',
        0,
        0,
      )
      let inativados2 = 0
      for (let m = 0; m < elegiveis2.length; m++) {
        const cand2 = elegiveis2[m]
        const cand2Id = String(cand2.id || '')
        if (!cand2Id) {
          continue
        }
        let chave2 = ''
        let doc2 = ''
        try {
          chave2 = String(cand2.getString('chave_acesso') || '').trim()
        } catch (_) {
          chave2 = ''
        }
        try {
          doc2 = String(cand2.getString('documento') || '').trim()
        } catch (_) {
          doc2 = ''
        }
        const campo2 = chave2 !== '' ? 'chave_acesso' : 'documento'
        const valor2 = chave2 !== '' ? chave2 : doc2
        if (valor2 === '') {
          continue
        }
        let validadas2 = []
        try {
          validadas2 = app.findRecordsByFilter(
            'lancamentos',
            campo2 +
              ' = {:v} && ativo = true && validado = true && id != {:id} && origem_importacao = {:o}',
            '',
            1,
            0,
            { v: valor2, id: cand2Id, o: 'importacao-automatica-nfe' },
          )
        } catch (_) {
          validadas2 = []
        }
        if (!validadas2 || validadas2.length === 0) {
          continue
        }
        try {
          cand2.set('ativo', false)
          app.save(cand2)
          inativados2++
          console.log(LOG + ' segunda_execucao inativou id=' + cand2Id + ' (inesperado)')
        } catch (_) {}
      }
      console.log(
        LOG +
          ' RESUMO segunda_execucao: inativados=' +
          inativados2 +
          ' no_op=' +
          (inativados2 === 0),
      )
      if (inativados2 !== 0) {
        throw new Error(LOG + ' segunda execucao não foi no-op: inativados=' + inativados2)
      }

      console.log(LOG + ' Backfill concluído. Nada foi deletado.')
    } catch (err) {
      console.log(
        LOG + ' Erro durante a execucao: ' + (err && err.message ? err.message : String(err)),
      )
      throw err
    }
  },
  (app) => {
    console.log('[backfill_nfe_orfaos] Reversão migration 0390 (reativação não automática).')
  },
)
