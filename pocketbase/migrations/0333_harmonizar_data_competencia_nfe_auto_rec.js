/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // Harmonização da data_competencia dos registros legados de NF-e do auto-import.
    // Regra canônica 0289: data_competencia = data de emissão do XML (campo data do registro).
    // População-alvo: lote_id ~ 'auto_rec_' || origem_importacao = 'importacao-automatica-nfe',
    // com data_competencia não vazia, data_competencia != data, e editado = false.

    let totalLidos = 0
    let totalAtualizados = 0
    let totalPulados = 0
    let totalErros = 0

    try {
      const records = app.findRecordsByFilter(
        'lancamentos',
        '(lote_id ~ "auto_rec_" || origem_importacao = "importacao-automatica-nfe") && data_competencia != "" && data_competencia != null',
        '',
        500,
        0,
      )

      totalLidos = records ? records.length : 0

      for (let i = 0; i < totalLidos; i++) {
        const rec = records[i]
        const id = rec.id

        // STEP 2: Exclusão se editado = true (edição manual é autoritativa - regra 0289)
        const editado = rec.getBool('editado')
        if (editado) {
          totalPulados++
          console.log('[0333_harmonizar_data_competencia] Ignorado (editado=true): id=' + id)
          continue
        }

        const dataEmissao = rec.getString('data')
        const dataCompetenciaAtual = rec.getString('data_competencia')

        // Se dataEmissao estiver vazia por qualquer motivo, pular
        if (!dataEmissao) {
          totalPulados++
          console.log('[0333_harmonizar_data_competencia] Ignorado (data vazia): id=' + id)
          continue
        }

        // STEP 4: Idempotência - pular se já igual
        if (dataCompetenciaAtual === dataEmissao) {
          totalPulados++
          continue
        }

        // Snapshot de segurança para links de conciliação / liquidação (STEP 6)
        const conciliadoAntes = rec.getBool('conciliado')
        const conciliadoMovAntes = rec.getString('conciliado_mov_id')
        const liquidadoAntes = rec.getBool('liquidado')
        const dataLiqAntes = rec.getString('data_liquidacao')

        // STEP 3: Atualizar apenas data_competencia com o valor exato de data
        rec.set('data_competencia', dataEmissao)

        try {
          app.save(rec)

          // Verificação pós-save de integridade dos links de conciliação
          if (
            rec.getBool('conciliado') !== conciliadoAntes ||
            rec.getString('conciliado_mov_id') !== conciliadoMovAntes ||
            rec.getBool('liquidado') !== liquidadoAntes ||
            rec.getString('data_liquidacao') !== dataLiqAntes
          ) {
            throw new Error('Integridade de conciliação/liquidação violada para id=' + id)
          }

          totalAtualizados++
          console.log(
            '[0333_harmonizar_data_competencia] Atualizado id=' +
              id +
              ' comp_antiga=' +
              dataCompetenciaAtual +
              ' comp_nova=' +
              dataEmissao,
          )
        } catch (errSave) {
          totalErros++
          console.log('[0333_harmonizar_data_competencia] Erro ao salvar id=' + id + ': ' + errSave)
          throw errSave
        }
      }

      console.log(
        '[0333_harmonizar_data_competencia] Concluído: lidos=' +
          totalLidos +
          ', atualizados=' +
          totalAtualizados +
          ', pulados=' +
          totalPulados +
          ', erros=' +
          totalErros,
      )
    } catch (err) {
      console.log('[0333_harmonizar_data_competencia] Erro geral na migration: ' + err)
      throw err
    }
  },
  (app) => {
    // Rollback para as competências anteriores dos 5 registros conhecidos
    const rollbackMap = {
      be80zwg6u0r7bg8: '2026-10-12 00:00:00.000Z',
      uof1qpt0bo0qtva: '2026-10-19 00:00:00.000Z',
      o58pa37xydsav87: '2026-10-26 00:00:00.000Z',
      va6t8l3zc3thhy2: '2026-10-15 00:00:00.000Z',
      o3vlwj5by515nak: '2026-10-30 00:00:00.000Z',
    }

    try {
      const collection = app.findCollectionByNameOrId('lancamentos')
      const keys = Object.keys(rollbackMap)
      for (let i = 0; i < keys.length; i++) {
        const id = keys[i]
        try {
          const record = app.findRecordById(collection, id)
          record.set('data_competencia', rollbackMap[id])
          app.save(record)
        } catch (e) {
          console.log('[0333 rollback] id=' + id + ' erro: ' + e)
        }
      }
    } catch (e) {
      // rollback no-op
    }
  },
)
