/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log(
      '[migration 0274] Sincronizando regra CERBERO: procedimento operacional de re-consolidação (janela única + dia bloqueado)...',
    )

    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1215'

    const def = {
      modulo: 'Vendas',
      titulo:
        'Vendas: procedimento operacional de re-consolidação de range (janela única e dia bloqueado)',
      regra:
        'DADO que uma re-consolidação de range histórico é efetivada (/backend/v1/vendas/consolidar sem dry_run, com de/ate), QUANDO mais de uma filial é re-consolidada, ENTÃO as chamadas são executadas em sequência imediata (janela única, filial por filial, sem intervalo entre elas) porque a primeira execução inativa TODOS os agregados de receita legados globalmente e entre uma filial e outra a DRE ficaria momentaneamente sem receita; QUANDO um dia vier bloqueado na resposta (lote com lançamento conciliado ou liquidado), ENTÃO o procedimento é: desconciliar os vínculos do dia, consolidar o dia único (body.dia), e reconciliar os vínculos — nunca forçar a re-consolidação por cima do que está conciliado; dias com erro são tratados um a um pela mensagem em PT-BR antes de re-executar.',
      status: 'Ativa',
      origem: versaoOrigem,
      filial: '',
      termoBusca: 'procedimento operacional de re-consolidação',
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
        '[migration 0274] Regra CERBERO atualizada: ' + existing.id + ' (' + def.titulo + ')',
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
      console.log('[migration 0274] Regra CERBERO criada: ' + nova.id + ' (' + def.titulo + ')')
    }
  },
  (app) => {
    console.log(
      '[migration 0274] Revertendo migration 0274 (no-op para integridade histórica de registros).',
    )
  },
)
