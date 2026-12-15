migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('tipo_documento_conta')

    const seeds = [
      {
        tipoDocumento: 'fgts',
        conta_codigo: '4100004',
        conta_nome: 'FGTS',
        descricao: 'Guia de recolhimento FGTS / FGTS Digital',
      },
      {
        tipoDocumento: 'telefonia',
        conta_codigo: '4300002',
        conta_nome: 'Telefone Fixo e Celular',
        descricao: 'Fatura de telefonia fixa ou celular',
      },
      {
        tipoDocumento: 'internet',
        conta_codigo: '4300003',
        conta_nome: 'Internet',
        descricao: 'Fatura de servicos de internet e conectividade',
      },
      {
        tipoDocumento: 'energia',
        conta_codigo: '4200004',
        conta_nome: 'Energia',
        descricao: 'Conta de energia eletrica / concessionaria de luz',
      },
      {
        tipoDocumento: 'agua',
        conta_codigo: '',
        conta_nome: '',
        descricao: 'Conta de agua e saneamento',
      },
      {
        tipoDocumento: 'outro',
        conta_codigo: '',
        conta_nome: '',
        descricao: 'Outras despesas gerais',
      },
    ]

    for (let i = 0; i < seeds.length; i++) {
      const item = seeds[i]
      try {
        app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', item.tipoDocumento)
        // ja existe, pular
      } catch (_) {
        const record = new Record(col)
        record.set('tipoDocumento', item.tipoDocumento)
        record.set('conta_codigo', item.conta_codigo)
        record.set('conta_nome', item.conta_nome)
        record.set('descricao', item.descricao)
        app.save(record)
      }
    }
  },
  (app) => {
    const seeds = ['fgts', 'telefonia', 'internet', 'energia', 'agua', 'outro']
    for (let i = 0; i < seeds.length; i++) {
      try {
        const record = app.findFirstRecordByData('tipo_documento_conta', 'tipoDocumento', seeds[i])
        app.delete(record)
      } catch (_) {}
    }
  },
)
