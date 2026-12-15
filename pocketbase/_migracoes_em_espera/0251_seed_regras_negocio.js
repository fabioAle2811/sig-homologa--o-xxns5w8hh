migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Parcelas',
        titulo: 'Recorrência 30 dias é mensal-calendário',
        regra:
          'DADO um parcelamento com recorrência Mais de uma vez e intervalo 30 dias, QUANDO calcular os vencimentos, ENTÃO cada parcela avança um mês-calendário mantendo o mesmo dia, com clamp ao último dia em mês mais curto (31/01 segue 28/02 e 31/03), estilo DATAM do Excel.',
        status: 'Ativa',
        origem: 'v0.0.1076',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Editar parcela do meio reancora as seguintes',
        regra:
          'DADO que o usuário edita o vencimento de uma parcela que não é a primeira, QUANDO confirmar a edição, ENTÃO as parcelas seguintes reancoram em cadeia a partir da nova data em passos mensais, e as parcelas anteriores permanecem intactas.',
        status: 'Ativa',
        origem: 'v0.0.1076',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Hidratação de intervalo 28 a 31 dias vira 30',
        regra:
          'DADO a abertura de um lote existente em edição, QUANDO a diferença de dias entre os dois primeiros vencimentos salvos estiver entre 28 e 31 inclusive, ENTÃO o intervalo é tratado como 30 para aplicar a regra mensal-calendário.',
        status: 'Ativa',
        origem: 'v0.0.1088',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Competência da parcela vem do próprio vencimento',
        regra:
          'DADO o salvamento de um lote parcelado em criação ou edição, QUANDO gravar cada registro de parcela, ENTÃO a data_competencia gravada é a competência derivada do próprio vencimento da parcela exibida no grid; se o usuário digitou competência manualmente, vale a digitada; se o grid estiver vazio, o fallback é o vencimento da própria parcela; nunca a competência do cabeçalho.',
        status: 'Ativa',
        origem: 'v0.0.1110',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Recalcular preserva ids e permanece in-place',
        regra:
          'DADO um clique em Recalcular num lote em edição, QUANDO reconstruir as parcelas, ENTÃO o id de cada parcela existente é preservado casando por número de parcela, as marcações de edição manual são limpas, e o salvamento seguinte permanece no caminho in-place por id, nunca delete e recriação.',
        status: 'Ativa',
        origem: 'v0.0.1088',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Delete e recriação só após criação confirmada',
        regra:
          'DADO um salvamento em edição que use o caminho de delete e recriação, QUANDO executar, ENTÃO todos os novos registros são criados e confirmados ANTES de qualquer deleção dos antigos; qualquer falha de criação aborta as deleções e mostra toast em PT-BR com ação Tentar novamente.',
        status: 'Ativa',
        origem: 'v0.0.1088',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Parcelas não editadas nunca são tocadas',
        regra:
          'DADO o salvamento em edição de um lote, QUANDO montar o payload, ENTÃO parcelas não editadas pelo usuário não geram atualização nem deleção, preservando lote_id e demais campos.',
        status: 'Ativa',
        origem: 'v0.0.1075',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Informações Complementares não herda documento anterior',
        regra:
          'DADO a abertura de um lançamento novo ou a importação de um XML sem o campo de informações complementares, QUANDO o formulário for montado, ENTÃO o bloco de Informações Complementares fica vazio, nunca herdando texto de documento anterior.',
        status: 'Ativa',
        origem: 'v0.0.1073',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Vendas só aparecem com modalidade Assinada',
        regra:
          'DADO um lançamento de venda com lote_id com prefixo banco-vendas, dre-vendas ou ifood, QUANDO listar em /lancamentos, ENTÃO o registro só aparece quando modalidade for Assinada; lançamentos que não são de venda aparecem sempre, independente da modalidade.',
        status: 'Ativa',
        origem: 'v0.0.1050',
      },
      {
        modulo: 'Insumos',
        titulo: 'Busca de fornecedor é server-side com acentos',
        regra:
          'DADO a busca de fornecedor no InsumoEditor, QUANDO o usuário digitar 3 ou mais caracteres, ENTÃO a busca consulta o servidor com normalização de acentos sobre nome, cnpj e nome_norm, com debounce de 300 ms, sem limite de 50 resultados carregados previamente, e o fornecedor já selecionado permanece visível.',
        status: 'Ativa',
        origem: 'v0.0.1078',
      },
      {
        modulo: 'Parcelas',
        titulo: 'Valor da parcela tem máscara BRL em tempo real',
        regra:
          'DADO a digitação no campo Valor da Parcela do grid, QUANDO o usuário digitar, ENTÃO o campo formata moeda BRL em tempo real com separador de milhar e duas casas decimais, e o valor salvo permanece numérico via parse do texto exibido.',
        status: 'Ativa',
        origem: 'v0.0.1080',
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
          origem: seed.origem,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    // Reversão do seed se necessário
    const seeds = [
      { modulo: 'Parcelas', titulo: 'Recorrência 30 dias é mensal-calendário' },
      { modulo: 'Parcelas', titulo: 'Editar parcela do meio reancora as seguintes' },
      { modulo: 'Parcelas', titulo: 'Hidratação de intervalo 28 a 31 dias vira 30' },
      { modulo: 'Parcelas', titulo: 'Competência da parcela vem do próprio vencimento' },
      { modulo: 'Parcelas', titulo: 'Recalcular preserva ids e permanece in-place' },
      { modulo: 'Parcelas', titulo: 'Delete e recriação só após criação confirmada' },
      { modulo: 'Parcelas', titulo: 'Parcelas não editadas nunca são tocadas' },
      { modulo: 'Lancamentos', titulo: 'Informações Complementares não herda documento anterior' },
      { modulo: 'Lancamentos', titulo: 'Vendas só aparecem com modalidade Assinada' },
      { modulo: 'Insumos', titulo: 'Busca de fornecedor é server-side com acentos' },
      { modulo: 'Parcelas', titulo: 'Valor da parcela tem máscara BRL em tempo real' },
    ]

    for (const seed of seeds) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          {
            modulo: seed.modulo,
            titulo: seed.titulo,
          },
        )
        if (record) {
          app.delete(record)
        }
      } catch (_) {}
    }
  },
)
