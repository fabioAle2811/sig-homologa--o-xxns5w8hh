// 0436_semantica_peso_total_hades_e_help.js
//
// Registra a semântica REAL de Qtd/Peso no Reino de Hades e no `help` dos campos
// da coleção `lancamentos`.
//
// POR QUE (Fábio, 05/12/2026)
//   `peso_total` carrega a QUANTIDADE TOTAL na unidade da linha — não é "peso em
//   kg" — e o campo `qtd` é IGNORADO pelo estoque. O nome mente. Só nesta semana
//   essa ambiguidade produziu três defeitos em camadas diferentes:
//     · 04/12 — o service descartava `peso_por_parcela`; a grade gravava a PARTE
//       e o banco dizia "sou legado": cada reabertura dividia de novo (1 → 0,5 →
//       0,25) e o `$ Unit` dobrava;
//     · 05/12 — a leitura dividia o peso IGUALMENTE por parcela, o que só acerta
//       quando as parcelas têm o mesmo valor (26 de 66 lotes exibiam custo errado);
//     · 806 registros parcelados sem semântica declarada (estado `null`).
//
//   A causa raiz é o NOME. Enquanto `peso_total` se chamar "peso" e carregar
//   quantidade, cada camada nova vai lê-lo errado — inclusive quem escreve código
//   novo. Não dá para renomear a coluna de uma base viva de 12k linhas sem uma
//   migração destrutiva; dá para parar de mentir no que é barato:
//     · no `help` do campo (aparece em todo lugar que lê o schema);
//     · na Lei, que o Skip e os agentes consultam antes de mexer.
//
// O QUE ESTA MIGRAÇÃO FAZ
//   1. Preenche `help` em `peso_total`, `qtd`, `valor_peso_kg`, `valor_unit` e
//      `peso_por_parcela`, explicando o que cada um É e o que NÃO é.
//   2. Semeia a Lei da Grandeza no `regras_negocio` (idempotente por modulo+titulo).
//
// NÃO renomeia coluna, NÃO altera dado, NÃO muda regra de negócio — só documenta.
migrate(
  (app) => {
    // ---------- 1. help dos campos ----------
    const col = app.findCollectionByNameOrId('lancamentos')

    const helps = {
      peso_total:
        'GRANDEZA DA LINHA — QTD/PESO da tela. NAO e peso em kg: e a QUANTIDADE TOTAL na unidade da linha. Quem diz o que e: `unidade_medida` (120 Unid = 120 ovos; 5,4 Kg = 5,4 kg). Custo: valor_peso_kg = valor / peso_total. Parcelado: ver `peso_por_parcela`.',
      qtd: 'IGNORADO pelo estoque e pelo custo. O motor usa `peso_total` (dividido por num_parcelas quando peso_por_parcela != true) e nunca le `qtd`. Preencher esperando efeito em saldo NAO tem efeito. Mantido por compatibilidade.',
      valor_peso_kg:
        'Custo por unidade da GRANDEZA: valor / peso_total, gravado no save (retrato, nao recalculado). E o numero do custo medio ponderado. Com peso_por_parcela=true e valor da PARCELA / peso da PARCELA.',
      valor_unit:
        'Preco unitario informado na origem (XML/planilha). Informativo: nao entra no custo medio nem no saldo.',
      peso_por_parcela:
        'SEMANTICA do peso_total no parcelado. false = cada parcela guarda o TOTAL da linha e o estoque divide por num_parcelas. true = cada parcela guarda a SUA PARTE e o estoque NAO divide. Vazio nao existe desde a mig 0435.',
    }

    let mudou = 0
    for (const nome of Object.keys(helps)) {
      const campo = col.fields.getByName(nome)
      if (!campo) {
        console.log('[0436] campo ausente: ' + nome)
        continue
      }
      if (String(campo.help || '') !== helps[nome]) {
        campo.help = helps[nome]
        mudou++
      }
    }
    if (mudou > 0) {
      app.save(col)
    }
    console.log('[0436] campos documentados no help: ' + mudou)

    // ---------- 2. a Lei no Reino de Hades ----------
    const regras = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Lançamentos',
        titulo: 'QTD/PESO é quantidade, não peso — e qtd é ignorado',
        regra:
          'DADO qualquer lançamento do SIGGSD, QUANDO se lê a grandeza da linha, ENTÃO ' +
          '`peso_total` é a QUANTIDADE TOTAL na unidade da linha (o "QTD/PESO" da tela) ' +
          'e NÃO um peso em kg — quem diz o que a grandeza é, é `unidade_medida` (120 com ' +
          'Unid=Unid são 120 ovos; 5,4 com Unid=Kg são 5,4 kg do mesmo ovo). O campo `qtd` ' +
          'NÃO é lido pelo estoque nem pelo custo: a quantidade do movimento é ' +
          '`peso_total ÷ num_parcelas` quando `peso_por_parcela != true`, e `peso_total` ' +
          'direto quando é `true`. O custo por unidade é sempre `valor ÷ peso_total`. ' +
          'A grandeza EXISTE SEMPRE, inclusive em despesa: 1 mentoria é 1, 1 retirada de ' +
          'sócios é 1 (decisão do dono, 05/12/2026). DADO que se crie uma regra nova que ' +
          'divida, multiplique ou converta a grandeza, ENTÃO ela precisa declarar qual dos ' +
          'dois regimes está lendo e usar a MESMA régua das outras camadas — a régua é ' +
          'proporcional ao valor da parcela, nunca igual, quando as parcelas têm valores ' +
          'diferentes.',
        status: 'Ativa',
        origem: 'v0.0.2218',
        filial: '',
      },
      {
        modulo: 'Lançamentos',
        titulo: 'Campo novo que atravessa tela→banco é conferido no whitelist do service',
        regra:
          'DADO que um campo novo passa a ser gravado pela tela, ENTÃO conferir se ele ' +
          'sobrevive ao whitelist campo-a-campo de `src/services/lancamentos.ts` (create e ' +
          'update) E ao mapper de leitura: o payload é `Record<string, unknown>`, então um ' +
          'campo ausente do whitelist é descartado SEM erro de compilação e SEM erro em ' +
          'runtime. Foi assim que `peso_por_parcela` — declarado no tipo, presente no payload ' +
          'da tela e existente na coluna — morria no service: o registro gravava a PARTE e ' +
          'sem a marca, e cada reabertura dividia outra vez. Tipo TypeScript NÃO protege ' +
          'aqui.',
        status: 'Ativa',
        origem: 'v0.0.2211',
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
        const record = new Record(regras, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
        console.log('[0436] lei semeada: ' + seed.titulo)
      }
    }
  },
  (app) => {
    // limpa só o `help` que esta migração escreveu (deixa vazio, como era)
    const col = app.findCollectionByNameOrId('lancamentos')
    for (const nome of ['peso_total', 'qtd', 'valor_peso_kg', 'valor_unit', 'peso_por_parcela']) {
      const campo = col.fields.getByName(nome)
      if (campo) campo.help = ''
    }
    app.save(col)

    const regras = app.findCollectionByNameOrId('regras_negocio')
    for (const s of [
      {
        modulo: 'Lançamentos',
        titulo: 'QTD/PESO é quantidade, não peso — e qtd é ignorado',
      },
      {
        modulo: 'Lançamentos',
        titulo: 'Campo novo que atravessa tela→banco é conferido no whitelist do service',
      },
    ]) {
      try {
        const r = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: s.modulo, titulo: s.titulo },
        )
        if (r) app.delete(r)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
