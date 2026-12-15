/// <reference path="../pb_data/types.d.ts" />
/**
 * 0431_seed_hades_paginador_padrao
 *
 * Registra no Reino de Hades a lei do PAGINADOR PADRAO do SIGGSD.
 * Motivo (pedido do dono, 20/11/2026): a tela de De-Para tinha so
 * "Anterior" e "Proxima" — sem primeira, sem ultima e sem seletor de
 * itens por pagina — enquanto o Insumos ja tinha o paginador completo.
 * Sem a lei no Hades, a proxima tela nasce com o paginador capenga de
 * novo, porque o Skip tende a reconstruir o que ja existe.
 *
 * A peca executavel e `src/components/ui/paginador-grafite.tsx`
 * (componente PaginadorGrafite). Esta regra e a parte normativa.
 *
 * Idempotente: busca por modulo+titulo; se existe, NAO toca.
 * Down: remove exatamente o que o up criou (por modulo+titulo).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Design System',
        titulo: 'Toda tabela paginada usa o PaginadorGrafite do sistema',
        regra:
          'DADO qualquer tabela paginada do SIGGSD, QUANDO se monta a barra de paginação, ENTÃO ela usa o componente PaginadorGrafite (src/components/ui/paginador-grafite.tsx) e NUNCA botões de paginação escritos à mão na tela. A barra tem, nesta ordem: à esquerda o contador "Mostrando N de TOTAL registro(s)"; à direita o seletor "Itens por página" e os QUATRO controles de navegação — Primeira (ChevronsLeft), Anterior (ChevronLeft + rótulo), o indicador "Página X de Y" entre eles, Próxima (rótulo + ChevronRight) e Última (ChevronsRight). Paginação só com "Anterior" e "Próxima" é defeito. Controles em h-8 (32px), conforme a lei de controles em 32px.',
        status: 'Ativa',
        origem: 'v0.0.2133',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Paginador: os quatro extremos, acessíveis e à prova de duplo clique',
        regra:
          'DADO o PaginadorGrafite, QUANDO se define comportamento, ENTÃO (a) cada um dos quatro botões tem aria-label e title em português — "Primeira página", "Página anterior", "Próxima página", "Última página"; (b) na primeira página, Primeira e Anterior ficam desabilitados, e na última, Próxima e Última ficam desabilitados, para o usuário ver que não há para onde ir; (c) durante o carregamento TODOS os controles ficam desabilitados, senão o duplo clique salta duas páginas; (d) trocar o tamanho da página volta para a página 1; (e) a página informada é sempre presa ao intervalo 1..totalDePáginas, nunca 0 nem além do fim. O seletor de itens por página é opcional (prop onPerPageChange): tela que pagina no servidor e não quer recarregar pode omiti-lo.',
        status: 'Ativa',
        origem: 'v0.0.2133',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
      } catch (_) {
        existing = null
      }
      if (!existing) {
        const record = new Record(col, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    const seeds = [
      { modulo: 'Design System', titulo: 'Toda tabela paginada usa o PaginadorGrafite do sistema' },
      {
        modulo: 'Design System',
        titulo: 'Paginador: os quatro extremos, acessíveis e à prova de duplo clique',
      },
    ]
    for (const seed of seeds) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
        if (record) app.delete(record)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
