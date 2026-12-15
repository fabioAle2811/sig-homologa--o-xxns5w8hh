/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const PREFIX = '[fix_taxonomia_embalagem]'

    try {
      const normalize = (str) =>
        (str || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()

      // 1. Na coleção sub_naturezas: procurar registro com nome "Embalagem"
      let embalagemSubNat = null
      try {
        const subNaturezas = app.findRecordsByFilter('sub_naturezas', '1=1', '', 0, 0)
        for (const sn of subNaturezas) {
          if (normalize(sn.getString('nome')) === normalize('Embalagem')) {
            embalagemSubNat = sn
            break
          }
        }
      } catch (err) {
        console.log(
          PREFIX + ' Erro ao buscar sub_naturezas: ' + (err && err.message ? err.message : err),
        )
      }

      if (embalagemSubNat) {
        console.log(PREFIX + ' sub_natureza Embalagem: já existe (id ' + embalagemSubNat.id + ')')
      } else {
        try {
          // Resolver natureza "Insumo" para natureza_id obrigatória em sub_naturezas
          let insumoNatId = ''
          try {
            const naturezas = app.findRecordsByFilter('naturezas', '1=1', '', 0, 0)
            for (const nat of naturezas) {
              if (normalize(nat.getString('nome')) === normalize('Insumo')) {
                insumoNatId = nat.id
                break
              }
            }
          } catch (errNat) {
            console.log(
              PREFIX +
                ' Erro ao buscar naturezas: ' +
                (errNat && errNat.message ? errNat.message : errNat),
            )
          }

          const subNatCollection = app.findCollectionByNameOrId('sub_naturezas')
          embalagemSubNat = new Record(subNatCollection)
          embalagemSubNat.set('nome', 'Embalagem')
          embalagemSubNat.set('ativo', true)
          if (insumoNatId) {
            embalagemSubNat.set('natureza_id', insumoNatId)
          }

          app.save(embalagemSubNat)
          console.log(PREFIX + ' sub_natureza Embalagem: criada (id ' + embalagemSubNat.id + ')')
        } catch (errCreate) {
          console.log(
            PREFIX +
              ' Erro ao criar sub_natureza Embalagem: ' +
              (errCreate && errCreate.message ? errCreate.message : errCreate),
          )
          return
        }
      }

      const embalagemSubNatId = embalagemSubNat.id

      // 2. Na coleção skus: buscar registros com plano_conta_pai='jqvibke7tsaghm1' e sub_natureza='xngbqirheui7doj' (Acabado)
      // Para cada um, atualizar SOMENTE sub_natureza para o id do novo registro "Embalagem"
      let skusMatch = []
      try {
        skusMatch = app.findRecordsByFilter(
          'skus',
          "plano_conta_pai = 'jqvibke7tsaghm1' && sub_natureza = 'xngbqirheui7doj'",
          '',
          0,
          0,
        )
      } catch (errSkus) {
        console.log(
          PREFIX +
            ' Erro ao buscar skus: ' +
            (errSkus && errSkus.message ? errSkus.message : errSkus),
        )
      }

      const skuCodigos = []
      let skusAtualizados = 0

      for (const sku of skusMatch) {
        const cod = String(sku.getInt('codigo') || sku.get('codigo') || sku.id).trim()
        skuCodigos.push(cod)

        try {
          sku.set('sub_natureza', embalagemSubNatId)
          app.save(sku)
          skusAtualizados++
        } catch (errSaveSku) {
          console.log(
            PREFIX +
              ' Erro ao atualizar sku ' +
              sku.id +
              ' (codigo ' +
              cod +
              '): ' +
              (errSaveSku && errSaveSku.message ? errSaveSku.message : errSaveSku),
          )
        }
      }

      console.log(
        PREFIX +
          ' skus com plano_conta_pai=jqvibke7tsaghm1 e sub_natureza=Acabado: encontrados=' +
          skusMatch.length +
          ', atualizados=' +
          skusAtualizados +
          ', codigos=[' +
          skuCodigos.join(', ') +
          ']',
      )

      // 3. Na coleção produtos: buscar registros com plano_conta_pai='jqvibke7tsaghm1' e tipo='Producao'
      // Para cada um, atualizar SOMENTE tipo para 'Revenda'
      let produtosMatch = []
      try {
        produtosMatch = app.findRecordsByFilter(
          'produtos',
          "plano_conta_pai = 'jqvibke7tsaghm1' && tipo = 'Producao'",
          '',
          0,
          0,
        )
      } catch (errProds) {
        console.log(
          PREFIX +
            ' Erro ao buscar produtos: ' +
            (errProds && errProds.message ? errProds.message : errProds),
        )
      }

      const prodCodigos = []
      let produtosAtualizados = 0

      for (const prod of produtosMatch) {
        const cod = String(prod.getInt('codigo') || prod.get('codigo') || prod.id).trim()
        prodCodigos.push(cod)

        try {
          prod.set('tipo', 'Revenda')
          app.save(prod)
          produtosAtualizados++
        } catch (errSaveProd) {
          console.log(
            PREFIX +
              ' Erro ao atualizar produto ' +
              prod.id +
              ' (codigo ' +
              cod +
              '): ' +
              (errSaveProd && errSaveProd.message ? errSaveProd.message : errSaveProd),
          )
        }
      }

      console.log(
        PREFIX +
          ' produtos com plano_conta_pai=jqvibke7tsaghm1 e tipo=Producao: encontrados=' +
          produtosMatch.length +
          ', atualizados=' +
          produtosAtualizados +
          ', codigos=[' +
          prodCodigos.join(', ') +
          ']',
      )
    } catch (globalErr) {
      console.log(
        PREFIX +
          ' Erro inesperado: ' +
          (globalErr && globalErr.message ? globalErr.message : globalErr),
      )
    }
  },
  (app) => {
    // Revert / no-op para migração de dados idempotente
    console.log('[fix_taxonomia_embalagem] Reversão executada (no-op)')
  },
)
