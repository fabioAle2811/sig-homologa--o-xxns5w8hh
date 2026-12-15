/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const PREFIX = '[dedup_suprimentos_produtos]'

    try {
      const normalize = (str) =>
        (str || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()

      // Carregar todos os skus em memória
      let allSkus = []
      try {
        allSkus = app.findRecordsByFilter('skus', '1=1', '', 0, 0)
      } catch (err) {
        console.log(PREFIX + ' Erro ao carregar skus: ' + (err && err.message ? err.message : err))
        return
      }

      // Mapear skus por codigo (string normalizada)
      const skusByCodigo = new Map()
      for (const s of allSkus) {
        const cod = String(s.getInt('codigo') || s.get('codigo') || '').trim()
        if (cod) {
          skusByCodigo.set(cod, s)
        }
      }

      // Carregar todos os produtos em memória
      let allProdutos = []
      try {
        allProdutos = app.findRecordsByFilter('produtos', '1=1', '', 0, 0)
      } catch (err) {
        console.log(
          PREFIX + ' Erro ao carregar produtos: ' + (err && err.message ? err.message : err),
        )
        return
      }

      // PASSO 1 — DESDUPLICAÇÃO
      let desativados = 0
      let preservados = 0
      let semParSkus = 0

      for (const prod of allProdutos) {
        const prodAtivo = prod.getBool('ativo')
        const prodTipo = (prod.getString('tipo') || '').trim()
        const prodOrigem = (prod.getString('origem') || '').trim()
        const precoVenda = Number(prod.get('preco_venda')) || 0
        const prodCodigo = String(prod.getInt('codigo') || prod.get('codigo') || '').trim()

        // Critérios para candidato à desativação:
        // produto com ativo=true E tipo="Producao" E origem="Interno" E preco_venda <= 0.01
        const atendeCriteriosCandidato =
          prodAtivo && prodTipo === 'Producao' && prodOrigem === 'Interno' && precoVenda <= 0.01

        if (!atendeCriteriosCandidato) {
          preservados++
          continue
        }

        const skuGemeo = skusByCodigo.get(prodCodigo)

        if (!skuGemeo) {
          semParSkus++
          preservados++
          continue
        }

        const skuAtivo = skuGemeo.getBool('ativo')

        if (skuAtivo) {
          try {
            prod.set('ativo', false)
            app.save(prod)
            desativados++
          } catch (err) {
            console.log(
              PREFIX +
                ' Erro ao desativar produto ' +
                prod.id +
                ' (codigo: ' +
                prodCodigo +
                '): ' +
                (err && err.message ? err.message : err),
            )
          }
        } else {
          // SKU gêmeo inativo (ex: range 30001xx de pizzas ou outros skus inativos)
          preservados++
        }
      }

      console.log(
        PREFIX +
          ' Passo 1 (Desduplicação) concluído: ' +
          desativados +
          ' desativados, ' +
          preservados +
          ' preservados, ' +
          semParSkus +
          ' semParSkus.',
      )

      // PASSO 2 — CORREÇÃO DE TAXONOMIA DOS SKUS DE SUPRIMENTOS
      // Carregar sub_naturezas em memória e mapear por nome normalizado (como mig 0327)
      const subNaturezasMap = new Map()
      const subNaturezasById = new Map()
      try {
        const subNaturezas = app.findRecordsByFilter('sub_naturezas', '1=1', '', 0, 0)
        for (const sn of subNaturezas) {
          subNaturezasMap.set(normalize(sn.getString('nome')), sn.id)
          subNaturezasById.set(sn.id, sn.getString('nome'))
        }
      } catch (err) {
        console.log(
          PREFIX + ' Erro ao carregar sub_naturezas: ' + (err && err.message ? err.message : err),
        )
        return
      }

      const targetSubNatId = subNaturezasMap.get(normalize('Consumo interno'))

      let corrigidos = 0
      let semRegistroDestino = 0

      if (!targetSubNatId) {
        console.log(PREFIX + " Registro destino 'Consumo interno' não encontrado em sub_naturezas!")
        // Se o registro destino não resolver, pular e logar
        semRegistroDestino = 1
      } else {
        for (const s of allSkus) {
          const skuAtivo = s.getBool('ativo')
          const skuCodigo = String(s.getInt('codigo') || s.get('codigo') || '').trim()

          // Apenas skus ativos cujo codigo comece com "40"
          if (!skuAtivo || !skuCodigo.startsWith('40')) {
            continue
          }

          const currentSubNatId = s.getString('sub_natureza')
          const currentSubNatNome = subNaturezasById.get(currentSubNatId) || ''
          const currentSubNatNorm = normalize(currentSubNatNome)

          const isAcabadoOrIntermediario =
            currentSubNatNorm === normalize('Acabado') ||
            currentSubNatNorm === normalize('Intermediário')

          if (isAcabadoOrIntermediario) {
            try {
              s.set('sub_natureza', targetSubNatId)
              app.save(s)
              corrigidos++
            } catch (err) {
              console.log(
                PREFIX +
                  ' Erro ao corrigir sub_natureza do sku ' +
                  s.id +
                  ' (codigo: ' +
                  skuCodigo +
                  '): ' +
                  (err && err.message ? err.message : err),
              )
            }
          }
        }
      }

      console.log(
        PREFIX +
          ' Passo 2 (Taxonomia de Suprimentos) concluído: ' +
          corrigidos +
          ' corrigidos, ' +
          semRegistroDestino +
          ' semRegistroDestino.',
      )

      // PASSO 3 — RELATÓRIO: linha final de resumo em PT-BR
      console.log(
        PREFIX +
          ' Resumo final: desativados=' +
          desativados +
          ', preservados=' +
          preservados +
          ', semParSkus=' +
          semParSkus +
          ', corrigidos=' +
          corrigidos +
          ', semRegistroDestino=' +
          semRegistroDestino +
          '.',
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
    // Revert / no-op for data migration
  },
)
