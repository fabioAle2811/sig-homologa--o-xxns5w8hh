/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const MIGRATION = '[0327_backfill_produtos_natureza_sub_natureza]'

    try {
      const normalize = (str) =>
        (str || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()

      // 1. Carregar naturezas em memória
      const naturezasMap = new Map()
      try {
        const naturezas = app.findRecordsByFilter('naturezas', '1=1', '', 0, 0)
        for (const n of naturezas) {
          naturezasMap.set(normalize(n.getString('nome')), n.id)
        }
      } catch (err) {
        console.log(
          MIGRATION + ' Erro ao carregar naturezas: ' + (err && err.message ? err.message : err),
        )
        return
      }

      // 2. Carregar sub_naturezas em memória
      const subNaturezasMap = new Map()
      try {
        const subNaturezas = app.findRecordsByFilter('sub_naturezas', '1=1', '', 0, 0)
        for (const sn of subNaturezas) {
          subNaturezasMap.set(normalize(sn.getString('nome')), sn.id)
        }
      } catch (err) {
        console.log(
          MIGRATION +
            ' Erro ao carregar sub_naturezas: ' +
            (err && err.message ? err.message : err),
        )
        return
      }

      // 3. Buscar produtos
      let produtos
      try {
        produtos = app.findRecordsByFilter('produtos', '1=1', '', 0, 0)
      } catch (err) {
        console.log(
          MIGRATION + ' Erro ao carregar produtos: ' + (err && err.message ? err.message : err),
        )
        return
      }

      let updatedCount = 0
      let skippedAlreadyFilled = 0
      let skippedMissingRef = 0

      for (const produto of produtos) {
        const existingNat = produto.getString('natureza')
        const existingSubNat = produto.getString('sub_natureza')

        // Never overwrite a produto that already has both fields filled
        if (existingNat && existingSubNat) {
          skippedAlreadyFilled++
          continue
        }

        const tipo = (produto.getString('tipo') || '').trim()
        const origem = (produto.getString('origem') || '').trim()

        let targetNatName = ''
        let targetSubNatName = ''

        // Classification rules in evaluation order:
        // 1. produto with tipo Revenda receives natureza Venda and sub_natureza Revenda
        // 2. produto with tipo Composto receives natureza Produção and sub_natureza Intermediário
        // 3. produto with tipo Producao and origem Interno receives natureza Produção and sub_natureza Acabado
        // 4. produto with tipo Producao and origem Transferencia receives natureza Produção and sub_natureza Produzido
        // 5. any produto still unmatched receives natureza Produção and sub_natureza Acabado
        if (tipo === 'Revenda') {
          targetNatName = 'Venda'
          targetSubNatName = 'Revenda'
        } else if (tipo === 'Composto') {
          targetNatName = 'Produção'
          targetSubNatName = 'Intermediário'
        } else if (tipo === 'Producao' && origem === 'Interno') {
          targetNatName = 'Produção'
          targetSubNatName = 'Acabado'
        } else if (tipo === 'Producao' && origem === 'Transferencia') {
          targetNatName = 'Produção'
          targetSubNatName = 'Produzido'
        } else {
          targetNatName = 'Produção'
          targetSubNatName = 'Acabado'
        }

        const natId = naturezasMap.get(normalize(targetNatName))
        const subNatId = subNaturezasMap.get(normalize(targetSubNatName))

        // Skip the update when the desired natureza or sub_natureza record does not exist, and log it
        if (!natId || !subNatId) {
          console.log(
            MIGRATION +
              ' Registro de referência não encontrado para produto ' +
              produto.id +
              " (nome: '" +
              produto.getString('nome') +
              "'): natureza '" +
              targetNatName +
              "'=" +
              (natId || 'MISSING') +
              ", sub_natureza '" +
              targetSubNatName +
              "'=" +
              (subNatId || 'MISSING'),
          )
          skippedMissingRef++
          continue
        }

        try {
          produto.set('natureza', natId)
          produto.set('sub_natureza', subNatId)
          app.save(produto)
          updatedCount++
        } catch (err) {
          console.log(
            MIGRATION +
              ' Erro ao salvar produto ' +
              produto.id +
              ': ' +
              (err && err.message ? err.message : err),
          )
        }
      }

      console.log(
        MIGRATION +
          ' Concluído. Atualizados: ' +
          updatedCount +
          ', Já preenchidos: ' +
          skippedAlreadyFilled +
          ', Ignorados por falta de ref: ' +
          skippedMissingRef,
      )
    } catch (globalErr) {
      console.log(
        MIGRATION +
          ' Erro inesperado: ' +
          (globalErr && globalErr.message ? globalErr.message : globalErr),
      )
    }
  },
  (app) => {
    // Revert / no-op for data backfill
  },
)
