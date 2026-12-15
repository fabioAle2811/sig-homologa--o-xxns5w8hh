/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log(
      '[migration 0273] Sincronizando regra CERBERO: consolidador de vendas em modo range...',
    )

    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1214'

    const def = {
      modulo: 'Vendas',
      titulo: 'Vendas: consolidação em modo range de datas e resiliência sequencial',
      regra:
        'DADO uma requisição ao consolidador de vendas (/backend/v1/vendas/consolidar), QUANDO o body informa o par de datas (de e ate) para uma filial, ENTÃO o endpoint executa a consolidação dia a dia em ordem cronológica estritamente sequencial (com limite de até 60 dias), aplicando as proteções de reconsolidação e dry_run por dia; dias bloqueados por conciliação/edição ou com erro são reportados sem interromper o range (continue-on-error), retornando totais agregados e array detalhado por dia.',
      status: 'Ativa',
      origem: versaoOrigem,
      filial: '',
      termoBusca: 'consolidação em modo range',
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
        '[migration 0273] Regra CERBERO atualizada: ' + existing.id + ' (' + def.titulo + ')',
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
      console.log('[migration 0273] Regra CERBERO criada: ' + nova.id + ' (' + def.titulo + ')')
    }
  },
  (app) => {
    console.log(
      '[migration 0273] Revertendo migration 0273 (no-op para integridade histórica de registros).',
    )
  },
)
