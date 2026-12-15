/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log('[migration 0272] Sincronizando regra CERBERO: receita 100% granular 1:1...')

    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1211'

    const def = {
      modulo: 'Vendas',
      titulo: 'Vendas: receita 100% granular 1:1 e exclusão do agregado DRE',
      regra:
        'DADO que o consolidador roda para um dia/filial (/backend/v1/vendas/consolidar), QUANDO qualquer venda é consolidada (qualquer modalidade), ENTÃO ela gera exatamente um lançamento individual 1:1 nas pernas PIX (lote banco-vendas-), Assinada (lote assinada-vendas-) ou genérica (lote vendas-granular-<slug-filial>-<modalidade>-<dia>), na conta_receita da modalidade (via modalidades_pgto) e documento com o numero_pedido; a perna agregada dre-vendas- não cria mais qualquer lançamento de receita (gerando apenas taxas em Débito); agregados de receita legados são inativados com preservação de registros conciliados ou liquidados com edição manual.',
      status: 'Ativa',
      origem: versaoOrigem,
      filial: '',
      termoBusca: 'receita 100% granular',
    }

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
        '[migration 0272] Regra CERBERO atualizada: ' + existing.id + ' (' + def.titulo + ')',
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
      console.log('[migration 0272] Regra CERBERO criada: ' + nova.id + ' (' + def.titulo + ')')
    }
  },
  (app) => {
    console.log(
      '[migration 0272] Revertendo migration 0272 (no-op para integridade histórica de registros).',
    )
  },
)
