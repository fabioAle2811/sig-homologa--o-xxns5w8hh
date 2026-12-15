migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Lancamentos',
        titulo: 'Portão de validação no motor de custo médio móvel e entradas de estoque',
        regra:
          'DADO o cálculo de custo médio móvel ponderado (para SKUs e Produtos) e a geração de movimentações de estoque de compras (origem nfe), QUANDO avaliados nos hooks da coleção lancamentos (after-create, after-update, after-delete) ou no endpoint POST /backend/v1/skus/recalcular-custo-movel, ENTÃO apenas lançamentos com validado = true são considerados nas queries da janela de 4 meses e no fallback mais recente; movimentações de estoque com origem nfe só são criadas quando o lançamento estiver validado (validado = true); transição false -> true cria o movimento de estoque caso não exista e transição true -> false deleta o movimento correspondente pelo id do lançamento.',
        status: 'Ativa',
        origem: 'v0.0.1158',
        filial: '',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Vinculação automática de compras a itens via conta espelho N4',
        regra:
          'DADO um lançamento validado (validado = true) sem relação sku ou produto definida, QUANDO processado no hook after-create/after-update de lancamentos ou no endpoint de recálculo retroativo, ENTÃO o sistema lê o registro da conta em plano_contas_itens; se origem_tipo for insumo e origem_id preenchido, define a relação sku; se origem_tipo for produto e origem_id preenchido, define a relação produto; contas com origem_tipo manual ou vazio não realizam vínculo; relações preexistentes nunca são sobrescritas; execução possui guarda contra reentrada de hooks.',
        status: 'Ativa',
        origem: 'v0.0.1158',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
          {
            modulo: seed.modulo,
            titulo: seed.titulo,
            tituloBusca: seed.titulo,
          },
        )
      } catch (_) {
        existing = null
      }

      if (existing) {
        existing.set('modulo', seed.modulo)
        existing.set('titulo', seed.titulo)
        existing.set('regra', seed.regra)
        existing.set('status', seed.status)
        existing.set('origem', seed.origem)
        existing.set('filial', seed.filial)
        app.save(existing)
      } else {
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
    const titles = [
      'Portão de validação no motor de custo médio móvel e entradas de estoque',
      'Vinculação automática de compras a itens via conta espelho N4',
    ]

    for (const titulo of titles) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = "Lancamentos" && titulo = {:titulo}',
          { titulo },
        )
        if (record) {
          app.delete(record)
        }
      } catch (_) {}
    }
  },
)
