/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log('[migration 0270] Sincronizando regras CERBERO e inativação de legados Assinada...')

    // 1. INATIVAÇÃO DE LEGADOS AGREGADOS ASSINADA (CHANGE 2)
    let inativadosMig = 0
    let preservadosMig = 0
    try {
      const legAssinadas = app.findRecordsByFilter(
        'lancamentos',
        'ativo = true && modalidade = "Assinada" && lote_id ~ "dre-vendas-"',
        '',
        1000,
        0,
      )
      for (let i = 0; i < legAssinadas.length; i++) {
        const recLeg = legAssinadas[i]
        const isConciliado = recLeg.get('conciliado') === true
        const isLiquidadoEditado =
          recLeg.get('liquidado') === true && recLeg.get('editado') === true

        if (isConciliado || isLiquidadoEditado) {
          preservadosMig++
          continue
        }

        recLeg.set('ativo', false)
        recLeg.set(
          'motivo_exclusao',
          'Lote agregado Assinada inativado - substituido por lancamentos granulares 1:1',
        )
        app.save(recLeg)
        inativadosMig++
      }
      console.log(
        '[migration 0270] Inativação de agregados legados Assinada: ' +
          inativadosMig +
          ' inativado(s), ' +
          preservadosMig +
          ' preservado(s) por conciliação/edição manual.',
      )
    } catch (errMigLeg) {
      console.error(
        '[migration 0270] Falha ao inativar agregados legados Assinada: ' + String(errMigLeg),
      )
    }

    // 2. REGRAS CERBERO NA COLEÇÃO regras_negocio
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1210'

    const regras = [
      {
        modulo: 'Vendas',
        titulo: 'Vendas Assinadas: exclusividade granular 1:1 e exclusão do agregado DRE',
        regra:
          'DADO uma venda com modalidade Assinada (incluindo Fiada, Fiada1 e Fiado normalizados para Assinada), QUANDO a consolidação contábil de vendas executa (/backend/v1/vendas/consolidar), ENTÃO a modalidade Assinada é excluída do agrupamento do lote agregado dre-vendas-, sendo gerada exclusivamente como lançamento individual 1:1 no lote granular assinada-vendas- com crédito na conta de receita DRE 1000010 Vendas Fiado, eliminando duplicidade e viabilizando a conciliação unitária.',
        status: 'Ativa',
        origem: versaoOrigem,
        filial: '',
        termoBusca: 'Vendas Assinadas: exclusividade granular',
      },
      {
        modulo: 'DRE',
        titulo: 'DRE: exclusão de lançamentos inativos (ativo = true obrigatório)',
        regra:
          'DADO o cálculo da DRE gerencial (/backend/v1/lancamentos/dre), QUANDO a query de lançamentos financeiros é executada contra a coleção lancamentos, ENTÃO é aplicada a cláusula ativo = true no filtro base em conjunto com o período, filial e não-rateio-master, garantindo que registros inativados (soft-deleted) sejam sumariamente excluídos de todos os somatórios, classes e nós da árvore contábil.',
        status: 'Ativa',
        origem: versaoOrigem,
        filial: '',
        termoBusca: 'exclusão de lançamentos inativos',
      },
    ]

    for (let i = 0; i < regras.length; i++) {
      const def = regras[i]
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:termoBusca})',
          {
            modulo: def.modulo,
            titulo: def.titulo,
            termoBusca: def.termoBusca,
          },
        )
      } catch (_) {
        existing = null
      }

      if (existing) {
        existing.set('modulo', def.modulo)
        existing.set('titulo', def.titulo)
        existing.set('regra', def.regra)
        existing.set('status', def.status)
        existing.set('origem', def.origem)
        existing.set('filial', def.filial)
        app.save(existing)
        console.log(
          '[migration 0270] Regra CERBERO atualizada: ' + existing.id + ' (' + def.titulo + ')',
        )
      } else {
        const nova = new Record(regrasCol, {
          modulo: def.modulo,
          titulo: def.titulo,
          regra: def.regra,
          status: def.status,
          origem: def.origem,
          filial: def.filial,
        })
        app.save(nova)
        console.log('[migration 0270] Regra CERBERO criada: ' + nova.id + ' (' + def.titulo + ')')
      }
    }
  },
  (app) => {
    console.log(
      '[migration 0270] Revertendo migration 0270 (no-op para integridade histórica de registros).',
    )
  },
)
