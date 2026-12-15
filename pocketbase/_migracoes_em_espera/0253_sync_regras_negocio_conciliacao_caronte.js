migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Conciliacao',
        titulo: 'Painel SISTEMA lista liquidados da conta com vendas consolidadas',
        regra:
          'DADO o carregamento da tela de Conciliação com uma conta bancária selecionada, QUANDO montar o painel SISTEMA, ENTÃO listam-se somente lançamentos liquidados com conta_liquidacao igual à conta selecionada e ativos, incluindo pernas de transferência e vendas consolidadas, limitado a 300 registros com aviso de truncamento.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Pendentes exclui lançamentos conciliados',
        regra:
          'DADO o filtro do painel SISTEMA para pendentes, QUANDO um lançamento tem conciliado true, ENTÃO ele fica fora do painel de pendentes.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Período por dia com âncora por natureza',
        regra:
          'DADO a navegação por dia da tela, QUANDO carregar os painéis, ENTÃO o SISTEMA entra pela data_liquidacao com fallback para data do lançamento e o EXTRATO pela data do movimento, com default hoje e navegação de um dia para cada lado.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Sugestão 1:1 exige valor exato e três dias',
        regra:
          'DADO a busca de sugestões 1:1, QUANDO comparar lançamento e movimento, ENTÃO a sugestão exige valor igual ao centavo e diferença de até 3 dias, mesmo tipo é preferido e o par exato vem primeiro.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Pré-seleção só de sugestões exatas',
        regra:
          'DADO o resultado de sugestões, QUANDO montar a lista, ENTÃO só o par exato com zero dias de diferença e mesmo tipo vem pré-selecionado para conciliar com um clique; pares aproximados ficam destacados para conciliação manual.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Grupos por liquidacao_id somam saldo líquido assinado',
        regra:
          'DADO um grupo de lançamentos com mesmo liquidacao_id, QUANDO calcular o pareamento, ENTÃO a soma líquida usa Credito positivo e Debito negativo, membros com ajuste_liquidacao ficam fora da soma, a âncora é a menor data_liquidacao e a tolerância é 0,01 e 3 dias; grupo de um membro segue o fluxo comum.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Agregação N para 1 limitada a seis por subset-sum',
        regra:
          'DADO a agregação N para 1, QUANDO buscar subconjuntos que fecham o valor do movimento, ENTÃO o grupo tem no máximo 6 lançamentos, tolerância de 0,01 e ao menos um membro dentro de 3 dias do movimento.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Casos 1 para N por saldo líquido com fallbacks',
        regra:
          'DADO um caso especial de um lançamento contra N movimentos, QUANDO o motor procurar pareamento, ENTÃO fecha por saldo líquido assinado; os fallbacks de um movimento por N lançamentos e de 1:1 garantem sempre um par proposto.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Conciliação N para 1 grava vínculo e data do extrato',
        regra:
          'DADO a conciliação de um grupo N para 1, QUANDO persistir, ENTÃO o movimento aponta conciliado_com ao lançamento principal explicitado ou de maior valor, todos do grupo recebem conciliado true, conciliado_mov_id e data_liquidacao igual à data do extrato.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Conciliar um membro propaga ao grupo',
        regra:
          'DADO a conciliação de um lançamento que faz parte de transferência ou grupo de liquidacao_id, QUANDO persistir, ENTÃO o par de transferência inteiro e os irmãos do grupo são conciliados junto.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Um lançamento por N movimentos exige mesma conta',
        regra:
          'DADO a conciliação de um lançamento contra múltiplos movimentos, QUANDO validar, ENTÃO só prossegue na mesma conta bancária; movimento já conciliado é recusado com 400 e vínculo em conta diferente é recusado com 409.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Desconciliação N para 1 é completa',
        regra:
          'DADO a desconciliação de um grupo N para 1, QUANDO persistir, ENTÃO o grupo só desconcilia quando não restam movimentos vinculados, todos os movimentos do grupo voltam a pendente, data_liquidacao volta à data original e alvo recebível é detectado e limpo.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Higienização de órfãos ao abrir a tela',
        regra:
          'DADO a abertura da tela de Conciliação, QUANDO montar, ENTÃO a higienização roda uma vez por montagem e bloqueia o carregamento até concluir, desconciliando apenas quem foi conciliado pela rota bancária com conta_liquidacao diferente de vazio, com fail-safe que preserva o registro em falha de query e repara vínculos quebrados no sentido inverso.',
        origem: 'v0.0.608, v3 2026-10-08',
        status: 'Ativa',
        filial: '',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Conciliação atualiza ao vivo por realtime',
        regra:
          'DADO uma mudança em lancamentos ou movimentos_extrato, QUANDO a tela de Conciliação está aberta, ENTÃO os painéis refetch ao vivo por realtime, sem polling.',
        origem: 'v0.0.608',
        status: 'Ativa',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          {
            modulo: seed.modulo,
            titulo: seed.titulo,
          },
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
          filial: seed.filial,
          origem: seed.origem,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    const titles = [
      'Painel SISTEMA lista liquidados da conta com vendas consolidadas',
      'Pendentes exclui lançamentos conciliados',
      'Período por dia com âncora por natureza',
      'Sugestão 1:1 exige valor exato e três dias',
      'Pré-seleção só de sugestões exatas',
      'Grupos por liquidacao_id somam saldo líquido assinado',
      'Agregação N para 1 limitada a seis por subset-sum',
      'Casos 1 para N por saldo líquido com fallbacks',
      'Conciliação N para 1 grava vínculo e data do extrato',
      'Conciliar um membro propaga ao grupo',
      'Um lançamento por N movimentos exige mesma conta',
      'Desconciliação N para 1 é completa',
      'Higienização de órfãos ao abrir a tela',
      'Conciliação atualiza ao vivo por realtime',
    ]

    for (const titulo of titles) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          {
            modulo: 'Conciliacao',
            titulo: titulo,
          },
        )
        if (record) {
          app.delete(record)
        }
      } catch (_) {}
    }
  },
)
