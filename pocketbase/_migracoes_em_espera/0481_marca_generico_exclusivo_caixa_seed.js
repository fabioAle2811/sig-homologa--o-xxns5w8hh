migrate(
  (app) => {
    // 0480 criou o campo `exclusivo_caixa` mas nao marcou os registros
    // (o arquivo foi sobrescrito e perdeu o trecho de marcacao).
    // Esta migration faz a marcacao.
    const perfil = app.findFirstRecordByFilter('tipos_favorecido', "nome = 'Genérico'")
    if (!perfil) throw new Error('perfil Generico nao encontrado')
    perfil.set('exclusivo_caixa', true)
    app.save(perfil)

    const cadastro = app.findFirstRecordByFilter('fornecedores', "nome = 'Genérico'")
    if (!cadastro) throw new Error('cadastro Generico nao encontrado')
    cadastro.set('exclusivo_caixa', true)
    app.save(cadastro)
  },
  (app) => {
    const perfil = app.findFirstRecordByFilter('tipos_favorecido', "nome = 'Genérico'")
    if (perfil) {
      perfil.set('exclusivo_caixa', false)
      app.save(perfil)
    }
    const cadastro = app.findFirstRecordByFilter('fornecedores', "nome = 'Genérico'")
    if (cadastro) {
      cadastro.set('exclusivo_caixa', false)
      app.save(cadastro)
    }
  },
)
