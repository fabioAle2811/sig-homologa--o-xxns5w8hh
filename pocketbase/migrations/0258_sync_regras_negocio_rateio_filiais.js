migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Lancamentos',
        titulo: 'Rateio entre filiais — criação',
        regra:
          'DADO a criação de lançamento com o toggle "Ratear entre filiais" ligado, QUANDO o usuário acionar o botão único de salvar do modal, ENTÃO cria o mestre + parcelas via POST /backend/v1/lancamentos/rateio em transação única; mestre e parcelas recebem todos os campos do fluxo tradicional (favorecido, tipo_pgto, vencimento, data_competencia, qtd, peso_total, valor_unit, valor_peso_kg, unidade_medida, documento, tipo_mov "Nao Gera XML"), natureza validada nas 4 grafias (Débito/Debito/Crédito/Credito, persistida sem acento) e filial obrigatórias (mestre usa a filial da primeira parcela como placeholder); soma dos percentuais deve ser exatamente 100; mínimo de 2 parcelas; residual na última parcela.',
        status: 'Ativa',
        origem: 'v0.0.1143',
        filial: '',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Rateio entre filiais — edição',
        regra:
          'DADO a edição de qualquer registro existente ou de uma parcela de rateio, QUANDO o formulário for aberto em modo de edição, ENTÃO o bloco de rateio (toggle e percentuais) só existe em modo de criação; em edição de qualquer registro existente o RateioBloco não é renderizado e o salvamento segue o fluxo tradicional; não é possível criar rateio aninhado a partir de uma parcela existente.',
        status: 'Ativa',
        origem: 'v0.0.1143',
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
    const titles = ['Rateio entre filiais — criação', 'Rateio entre filiais — edição']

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
