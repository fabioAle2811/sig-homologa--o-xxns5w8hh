/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const PREFIX = '[fix_subnatureza_embalagem_restante]'

    try {
      const normalize = (str) =>
        (str || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()

      const CONTA_EMBALAGEM_ID = 'jqvibke7tsaghm1'
      const EMBALAGEM_TARGET_ID = 'tdg9kkyw197141x'

      // 1. Resolver id de sub_natureza Embalagem, Intermediário e Acabado
      let embalagemSubNatId = EMBALAGEM_TARGET_ID
      const idsAntigosAlvo = [] // Intermediário ou Acabado

      try {
        const subNaturezas = app.findRecordsByFilter('sub_naturezas', '1=1', '', 0, 0)
        for (const sn of subNaturezas) {
          const nomeNorm = normalize(sn.getString('nome'))
          if (nomeNorm === normalize('Embalagem')) {
            embalagemSubNatId = sn.id
          } else if (nomeNorm === normalize('Intermediario') || nomeNorm === normalize('Acabado')) {
            idsAntigosAlvo.push(sn.id)
          }
        }
      } catch (errSubNat) {
        console.log(
          PREFIX +
            ' Erro ao buscar sub_naturezas: ' +
            (errSubNat && errSubNat.message ? errSubNat.message : errSubNat),
        )
      }

      console.log(
        PREFIX +
          ' Sub-natureza Embalagem ID resolvido: ' +
          embalagemSubNatId +
          ', IDs antigos candidatos (Intermediario/Acabado): [' +
          idsAntigosAlvo.join(', ') +
          ']',
      )

      // 2. Buscar SKUs da conta de embalagem jqvibke7tsaghm1
      let skusConta = []
      try {
        skusConta = app.findRecordsByFilter(
          'skus',
          "plano_conta_pai = '" + CONTA_EMBALAGEM_ID + "'",
          '',
          0,
          0,
        )
      } catch (errSkus) {
        console.log(
          PREFIX +
            ' Erro ao buscar skus da conta ' +
            CONTA_EMBALAGEM_ID +
            ': ' +
            (errSkus && errSkus.message ? errSkus.message : errSkus),
        )
        return
      }

      console.log(
        PREFIX +
          ' Total de SKUs encontrados na conta ' +
          CONTA_EMBALAGEM_ID +
          ': ' +
          skusConta.length,
      )

      // Filtrar SKUs cujo sub_natureza ainda é Intermediário ou Acabado (ou seja, != Embalagem)
      const skusParaReclassificar = []
      for (const sku of skusConta) {
        const subNatAtual = sku.getString('sub_natureza') || sku.get('sub_natureza') || ''
        const ehIntermediarioOuAcabado =
          idsAntigosAlvo.length > 0
            ? idsAntigosAlvo.includes(subNatAtual)
            : subNatAtual !== embalagemSubNatId

        if (ehIntermediarioOuAcabado && subNatAtual !== embalagemSubNatId) {
          skusParaReclassificar.push(sku)
        }
      }

      if (skusParaReclassificar.length === 0) {
        console.log(
          PREFIX +
            ' Nenhum SKU pendente de reclassificacao: todos os SKUs da conta ' +
            CONTA_EMBALAGEM_ID +
            ' ja possuem sub_natureza ' +
            embalagemSubNatId +
            ' (Embalagem). Operacao idempotente concluida.',
        )
        return
      }

      const codigosReclassificados = []
      let totalReclassificados = 0

      for (const sku of skusParaReclassificar) {
        const cod = String(sku.getInt('codigo') || sku.get('codigo') || sku.id).trim()
        const subNatAnterior = sku.getString('sub_natureza') || sku.get('sub_natureza') || ''

        try {
          // Alterar SOMENTE sub_natureza
          sku.set('sub_natureza', embalagemSubNatId)
          app.save(sku)

          codigosReclassificados.push(cod)
          totalReclassificados++

          console.log(
            PREFIX +
              ' SKU reclassificado com sucesso: id=' +
              sku.id +
              ', codigo=' +
              cod +
              ', nome="' +
              (sku.getString('item') || sku.get('item') || '') +
              '", sub_natureza anterior=' +
              subNatAnterior +
              ' -> nova=' +
              embalagemSubNatId,
          )
        } catch (errSave) {
          console.log(
            PREFIX +
              ' Erro ao reclassificar SKU ' +
              sku.id +
              ' (codigo ' +
              cod +
              '): ' +
              (errSave && errSave.message ? errSave.message : errSave),
          )
        }
      }

      console.log(
        PREFIX +
          ' Concluido: ' +
          totalReclassificados +
          ' SKU(s) reclassificado(s) para Embalagem (' +
          embalagemSubNatId +
          '). Codigos: [' +
          codigosReclassificados.join(', ') +
          ']',
      )
    } catch (globalErr) {
      console.log(
        PREFIX +
          ' Erro inesperado durante execucao: ' +
          (globalErr && globalErr.message ? globalErr.message : globalErr),
      )
    }
  },
  (app) => {
    // Reversao / no-op para migracao de dados idempotente
    console.log('[fix_subnatureza_embalagem_restante] Reversao executada (no-op)')
  },
)
