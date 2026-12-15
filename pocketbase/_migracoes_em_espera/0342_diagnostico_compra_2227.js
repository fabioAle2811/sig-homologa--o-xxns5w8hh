/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const DIAG_PREFIX = '[diagnostico_compra_2227]'
    const FIX_PREFIX = '[fix_compra_2227]'

    try {
      // ==========================================
      // PASSO 1 — DIAGNÓSTICO (sempre roda)
      // ==========================================
      const contaId = 'vptbwll0oy9u6uo'
      const lancamentoId = 'kjuqmxcnono6c1q'

      console.log(
        DIAG_PREFIX + ' Iniciando diagnóstico para conta ' + contaId + ' e compra ' + lancamentoId,
      )

      let candidatos = []
      try {
        candidatos = app.findRecordsByFilter(
          'skus',
          "plano_conta_pai = '" + contaId + "' && ativo = true",
          '',
          0,
          0,
        )
      } catch (errBuscaSkus) {
        console.log(
          DIAG_PREFIX +
            ' Erro ao buscar skus candidatos: ' +
            (errBuscaSkus && errBuscaSkus.message ? errBuscaSkus.message : errBuscaSkus),
        )
      }

      console.log(
        DIAG_PREFIX +
          ' Total de SKUs candidatos encontrados para plano_conta_pai=' +
          contaId +
          ' (ativo=true): ' +
          candidatos.length,
      )

      for (const sku of candidatos) {
        try {
          const cod = sku.getInt('codigo') || sku.get('codigo') || ''
          const nome =
            sku.getString('item') ||
            sku.getString('nome') ||
            sku.get('item') ||
            sku.get('nome') ||
            ''
          const custo = sku.getFloat('custo') || sku.get('custo') || 0

          // Resolver unidade (sigla expandida via unidades_medida ou campos diretos)
          let unidadeSigla =
            sku.getString('unidade_compra') ||
            sku.getString('unidade_contagem') ||
            sku.getString('unidade_consumo') ||
            sku.getString('unidade') ||
            ''

          if (unidadeSigla) {
            try {
              const uRec = app.findRecordById('unidades_medida', unidadeSigla)
              if (uRec) {
                const s = uRec.getString('sigla') || uRec.get('sigla') || ''
                const n = uRec.getString('nome') || uRec.get('nome') || ''
                unidadeSigla = s ? s + (n ? ' (' + n + ')' : '') : n || unidadeSigla
              }
            } catch (_) {
              // Já era sigla direta ou id não localizado
            }
          }

          console.log(
            DIAG_PREFIX +
              ' SKU candidato: id=' +
              sku.id +
              ', codigo=' +
              cod +
              ', nome="' +
              nome +
              '", unidade=' +
              (unidadeSigla || 'não informada') +
              ', custo=' +
              custo,
          )
        } catch (errItem) {
          console.log(
            DIAG_PREFIX +
              ' Erro ao processar SKU ' +
              (sku && sku.id ? sku.id : '?') +
              ': ' +
              (errItem && errItem.message ? errItem.message : errItem),
          )
        }
      }

      // Fatos confirmados da compra
      console.log(
        DIAG_PREFIX +
          ' Fatos da compra ' +
          lancamentoId +
          ': peso_total 67.516, valor_peso_kg 32.99, valor 2227.38, favorecido w3uwke837jmfkck, conta ' +
          contaId +
          ', tipo_mov Nao Gera XML, validado true',
      )

      // ==========================================================
      // PASSO 2 — VÍNCULO PARAMETRIZADO (só se ambiente fornecer)
      // ==========================================================
      let linkSkuId = ''

      // Verificar leitura de env no JSVM
      try {
        if (typeof $secrets !== 'undefined' && $secrets && typeof $secrets.get === 'function') {
          linkSkuId = $secrets.get('LINK_SKU_ID') || ''
        }
      } catch (_) {}

      if (!linkSkuId) {
        try {
          if (typeof $os !== 'undefined' && $os && typeof $os.getenv === 'function') {
            linkSkuId = $os.getenv('LINK_SKU_ID') || ''
          }
        } catch (_) {}
      }

      if (!linkSkuId) {
        try {
          if (typeof process !== 'undefined' && process && process.env) {
            linkSkuId = process.env.LINK_SKU_ID || ''
          }
        } catch (_) {}
      }

      linkSkuId = String(linkSkuId || '').trim()

      if (!linkSkuId) {
        console.log(FIX_PREFIX + ' LINK_SKU_ID ausente — nenhum vínculo aplicado')
        return
      }

      console.log(FIX_PREFIX + ' LINK_SKU_ID detectado: ' + linkSkuId)

      // Reler o lançamento
      let lancamento = null
      try {
        lancamento = app.findRecordById('lancamentos', lancamentoId)
      } catch (errLanc) {
        console.log(
          FIX_PREFIX +
            ' Erro ao buscar lançamento ' +
            lancamentoId +
            ': ' +
            (errLanc && errLanc.message ? errLanc.message : errLanc),
        )
        return
      }

      if (!lancamento) {
        console.log(FIX_PREFIX + ' Lançamento ' + lancamentoId + ' não encontrado')
        return
      }

      const currentSku = lancamento.getString('sku') || lancamento.get('sku') || ''
      if (currentSku === linkSkuId) {
        console.log(FIX_PREFIX + ' já vinculado — pulando')
        return
      }

      // Validar que o SKU informado existe e está ativo
      let skuRecord = null
      try {
        skuRecord = app.findRecordById('skus', linkSkuId)
      } catch (errSkuFind) {
        console.log(
          FIX_PREFIX +
            ' Erro ao buscar SKU ' +
            linkSkuId +
            ': ' +
            (errSkuFind && errSkuFind.message ? errSkuFind.message : errSkuFind),
        )
        return
      }

      if (!skuRecord) {
        console.log(FIX_PREFIX + ' SKU ' + linkSkuId + ' não encontrado na coleção skus')
        return
      }

      const skuAtivo = skuRecord.getBool('ativo')
      if (!skuAtivo) {
        console.log(FIX_PREFIX + ' SKU ' + linkSkuId + ' está inativo — vínculo não aplicado')
        return
      }

      // Atualizar SOMENTE sku, DEIXAR produto vazio
      try {
        lancamento.set('sku', linkSkuId)
        lancamento.set('produto', '')
        app.save(lancamento)
      } catch (errSave) {
        console.log(
          FIX_PREFIX +
            ' Erro ao salvar lançamento com SKU: ' +
            (errSave && errSave.message ? errSave.message : errSave),
        )
        return
      }

      // Tentar ler custo resultante do SKU
      let custoResultante = null
      try {
        const freshSku = app.findRecordById('skus', linkSkuId)
        if (freshSku) {
          custoResultante = freshSku.get('custo')
        }
      } catch (_) {}

      if (custoResultante !== null && custoResultante !== undefined) {
        console.log(
          FIX_PREFIX +
            ' Lançamento ' +
            lancamentoId +
            ' vinculado com sucesso ao SKU ' +
            linkSkuId +
            '. Custo atual do SKU: ' +
            custoResultante +
            ' (o recálculo definitivo de custo fica a cargo do hook existente lancamentos_custo_movel.js)',
        )
      } else {
        console.log(
          FIX_PREFIX +
            ' Lançamento ' +
            lancamentoId +
            ' vinculado com sucesso ao SKU ' +
            linkSkuId +
            '. O recálculo de custo ficará a cargo do hook existente lancamentos_custo_movel.js',
        )
      }
    } catch (globalErr) {
      console.log(
        DIAG_PREFIX +
          ' Erro inesperado na execução da migration: ' +
          (globalErr && globalErr.message ? globalErr.message : globalErr),
      )
    }
  },
  (app) => {
    // Reversão / no-op para migração diagnóstica/parametrizada
    console.log('[fix_compra_2227] Reversão executada (no-op)')
  },
)
