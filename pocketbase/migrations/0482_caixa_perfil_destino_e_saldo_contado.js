migrate(
  (app) => {
    // movimentacoes_caixa: guarda o perfil do favorecido que definiu o destino
    // (freelancer -> apuracao semanal / funcionario -> competencia / generico -> validacao)
    const mov = app.findCollectionByNameOrId('movimentacoes_caixa')
    if (!mov.fields.getByName('perfil_destino')) {
      mov.fields.add(
        new SelectField({
          name: 'perfil_destino',
          values: ['freelancer', 'funcionario', 'generico'],
          maxSelect: 1,
        }),
      )
    }
    app.save(mov)

    // caixas: saldo apurado na contagem de fechamento (para a conferencia)
    const cx = app.findCollectionByNameOrId('caixas')
    if (!cx.fields.getByName('saldo_contado')) {
      cx.fields.add(new NumberField({ name: 'saldo_contado' }))
    }
    app.save(cx)
  },
  (app) => {
    const mov = app.findCollectionByNameOrId('movimentacoes_caixa')
    mov.fields.removeByName('perfil_destino')
    app.save(mov)

    const cx = app.findCollectionByNameOrId('caixas')
    cx.fields.removeByName('saldo_contado')
    app.save(cx)
  },
)
