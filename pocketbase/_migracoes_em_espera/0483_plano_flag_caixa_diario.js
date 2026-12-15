migrate(
  (app) => {
    // 1. Flag de gestão: quais contas do Plano Gerencial aparecem no Caixa Diário.
    //    Fica no cadastro da própria conta, onde a administração já faz a gestão
    //    dos demais toggles (habilita_lancamentos, apura_custo_medio, ...).
    const plano = app.findCollectionByNameOrId('plano_contas_itens')
    if (!plano.fields.getByName('caixa_diario')) {
      plano.fields.add(new BoolField({ name: 'caixa_diario' }))
    }
    app.save(plano)

    // 2. Marca as 16 contas de despesa de loja que o caixa já usava.
    //    Idempotente: só escreve nas que estão sem a flag.
    const CODIGOS = [
      4030461, 4030472, 4030463, 4030455, 4030456, 4030459, 4030462, 4030467, 4030474, 4030712,
      4031105, 4031101, 4031102, 4031106, 4031117, 4030310,
    ]
    for (const codigo of CODIGOS) {
      try {
        const conta = app.findFirstRecordByFilter(
          'plano_contas_itens',
          'ativo = true && codigo = {:codigo}',
          { codigo },
        )
        conta.set('caixa_diario', true)
        app.save(conta)
      } catch (err) {
        // Conta inexistente nao interrompe a migracao.
        console.warn('[0483] conta nao encontrada: ' + codigo + ' — ' + err)
      }
    }
  },
  (app) => {
    const plano = app.findCollectionByNameOrId('plano_contas_itens')
    plano.fields.removeByName('caixa_diario')
    app.save(plano)
  },
)
