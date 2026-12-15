migrate(
  (app) => {
    // Flag de gestão no FAVORECIDO (Fábio, 09/12/2026):
    // o cadastro segue ATIVO porque ainda recebe lançamentos e edições de dados,
    // mas a pessoa que NÃO PRESTA MAIS SERVIÇO não deve poluir o Caixa Diário.
    // Mesmo recurso já usado no Plano Gerencial (plano_contas_itens.caixa_diario).
    const col = app.findCollectionByNameOrId('fornecedores')
    if (!col.fields.getByName('caixa_diario')) {
      col.fields.add(new BoolField({ name: 'caixa_diario' }))
    }
    app.save(col)

    // Seed: quem PODE aparecer entra true; quem não tem nenhum movimento nas
    // contas de pessoa (fiado, salário, VT, freelancer, prêmios) entra false.
    // Medido em 09/12/2026: 89 ativos, 36 sem movimento.
    const SEM_MOVIMENTO = {
      d41r0wkcfkh863x: 1,
      qrvh52i2p8tt3r8: 1,
      yb35cwpzqixrv8z: 1,
      '61clu1z21lnozic': 1,
      '7yommugzs76dh1p': 1,
      ea0pbmvtv30vvv6: 1,
      miljk86n07bj9a5: 1,
      '1qfl93i6gpiil0x': 1,
      keb9fq1iswqh87r: 1,
      z8qkgd62zi5yvpp: 1,
      '0we9fe7t0etuwlj': 1,
      '8u411jbzqecjnha': 1,
      e8lyvyc4lv44s68: 1,
      t9e4p8vuy9avthz: 1,
      z9cbdigpbzlp84r: 1,
      '2gg544loaze3v2b': 1,
      vv604tk79hih06w: 1,
      g2xmj7jcizqifso: 1,
      vh5pmkux7z9aa9r: 1,
      gdwu3x0xq9bpcr9: 1,
      jxxzvybqw4fkac6: 1,
      i98r1my6hul4ckb: 1,
      uvrosb1n2w9e6b2: 1,
      k9kyie107dnvzru: 1,
      p7sydltxbmz5mut: 1,
      fnpx5dad790p2x4: 1,
      m7fxmwx5pqaz7cu: 1,
      '7g4wtvzxdowiqtv': 1,
      z5xuodm42vf9v0m: 1,
      '74ladw7xqgmm79d': 1,
      csb0zw06v3xs4f7: 1,
      '97ft9jnzk3yir0m': 1,
      jk43z9kmonyq8l4: 1,
      b37xq5uz1kz2riy: 1,
      r2ogjhfdtm56q6r: 1,
      lmglk3swn7jxxjx: 1,
    }

    // Perfis que alimentam o caixa + o Genérico (pessoa de serviço do próprio caixa).
    const PERFIS = ['5e96i8evqbgjz1s', 'sb5ocl0aho8fzno', 'iv33n6l5nfa55b9']
    const filtro = PERFIS.map((p) => 'perfis ~ "' + p + '"').join(' || ')

    const registros = app.findRecordsByFilter(
      'fornecedores',
      'ativo = true && (' + filtro + ')',
      'nome',
      500,
      0,
    )

    let ligados = 0
    let desligados = 0
    for (let i = 0; i < registros.length; i++) {
      const rec = registros[i]
      const valor = !SEM_MOVIMENTO[rec.id]
      rec.set('caixa_diario', valor)
      app.save(rec)
      if (valor) ligados++
      else desligados++
    }
    console.log('[0484] caixa_diario: ' + ligados + ' ligados, ' + desligados + ' desligados')
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')
    col.fields.removeByName('caixa_diario')
    app.save(col)
  },
)
