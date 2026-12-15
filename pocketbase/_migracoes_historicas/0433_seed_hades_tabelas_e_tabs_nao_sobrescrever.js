/// <reference path="../pb_data/types.d.ts" />
/**
 * 0433_seed_hades_tabelas_e_tabs_nao_sobrescrever
 *
 * Duas leis que nasceram de defeitos REPETIDOS nas telas do SIGGSD, medidos
 * em 20/11/2026. Não são preferência de estilo: são as duas causas que já
 * custaram tela quebrada mais de uma vez.
 *
 * LEI 1 — Tabela: a classe de fundo da TELA vence o componente.
 *   Três telas apresentaram o mesmo defeito, com o mesmo mecanismo:
 *     · Kardex          — `TableHeader className="sticky top-0 bg-background z-10"`
 *     · Movimento do Estoque — `bg-muted/40` (classe que nem existe no CSS gerado)
 *     · Faturas (itens) — `TableHeader className="... bg-background ..."`
 *   O `components/ui/table.tsx` JÁ aplica `bg-foreground` no `<thead>` e
 *   `text-background` no `<th>`. Quando a tela passa uma classe `bg-*` própria,
 *   ela vence por ordem no CSS e o thead fica Papel sobre Papel — ilegível.
 *   Sintoma enganoso: "o cabeçalho sumiu" (parece CSS quebrado, é override).
 *
 * LEI 2 — Abas: idem, o `text-*` do componente vence o da tela.
 *   A Central de Importações forçava `data-[state=active]:bg-[#6a1228]` (vinho)
 *   e `data-[state=active]:text-white`. O `ui/tabs.tsx` já aplica
 *   `data-[state=active]:text-foreground` e ESSA regra vencia — resultado:
 *   texto escuro sobre vinho, ilegível (medido: bg rgb(106,18,40), cor
 *   rgb(17,20,24)). O componente é a fonte do padrão; a tela não o sobrescreve.
 *
 * Idempotente: busca por modulo+titulo; se existe, NÃO toca.
 * Down: remove exatamente o que o up criou (por modulo+titulo).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Design System',
        titulo: 'Tela nunca sobrescreve o fundo do cabeçalho de tabela',
        regra:
          'DADO o componente Table (src/components/ui/table.tsx), QUANDO uma tela usa TableHeader, ENTÃO essa tela NÃO passa classe de fundo (`bg-*`) nem de cor de texto (`text-*`) no TableHeader: o componente já entrega thead em tinta (--foreground) e th em Papel (--background), e classes da tela vencem por ordem no CSS e produzem Papel sobre Papel — o cabeçalho some sem erro no console. DADO que a tela monta um <table> próprio (sem o componente), ENTÃO usa a classe `.grafite-head` no elemento <table>, que aplica tinta + Papel no thead com !important. DADO que a tela precisa de cabeçalho mais denso ou fixo, ENTÃO ajusta altura, padding e `sticky` — NUNCA a cor. Casos medidos em 20/11: Kardex (`bg-background` no TableHeader), Movimento do Estoque (`bg-muted/40`, classe inexistente no CSS gerado) e Itens da Fatura (`bg-background`).',
        status: 'Ativa',
        origem: 'v0.0.2159',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Tela nunca sobrescreve as cores das abas',
        regra:
          'DADO o componente Tabs (src/components/ui/tabs.tsx), QUANDO uma tela usa TabsTrigger, ENTÃO essa tela NÃO passa `data-[state=active]:bg-*` nem `data-[state=active]:text-*`: o componente já define o estado ativo (fundo `secondary`, texto `foreground`, negrito) e as variantes declaradas na tela disputam a mesma especificidade — o que vence é a ordem no CSS gerado, não a intenção do autor. Resultado medido no caso real: a Central de Importações forçava fundo vinho `#6a1228` e texto branco; a regra `text-foreground` do componente venceu o `text-white` e a aba ativa ficou com texto escuro sobre vinho, ilegível. A tela pode ajustar tamanho, espaçamento, ícone e rótulo; cor do estado ativo é do componente.',
        status: 'Ativa',
        origem: 'v0.0.2146',
        filial: '',
      },
      {
        modulo: 'Faturas',
        titulo: 'Lista de faturas não tem busca por texto — decisão do dono',
        regra:
          'DADO a tela de Faturas de Cartão, QUANDO se considera acrescentar um campo de busca por texto (cartão ou competência), ENTÃO NÃO acrescentar: a navegação é feita por FILTROS (Janela de 3 meses, Cartão, Competência, Estado) e os seletores abrem a caixa de opções para escolher, o que já resolve o caso de uso. Decisão explícita do dono em 20/11/2026: "Não creio que a busca por texto seja necessária com a caixa abrindo para selecionar. Se no futuro se tornar, revemos." Esta regra NÃO proíbe busca por texto em outras telas — vale só para Faturas, e só até que o dono reveja.',
        status: 'Ativa',
        origem: 'v0.0.2159',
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
      {
        modulo: 'Design System',
        titulo: 'Tela nunca sobrescreve o fundo do cabeçalho de tabela',
      },
      {
        modulo: 'Design System',
        titulo: 'Tela nunca sobrescreve as cores das abas',
      },
      {
        modulo: 'Faturas',
        titulo: 'Lista de faturas não tem busca por texto — decisão do dono',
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
