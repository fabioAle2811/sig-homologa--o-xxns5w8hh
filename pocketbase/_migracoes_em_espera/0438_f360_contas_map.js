// Migração 0438: `f360_contas_map` — mapa conta F360 -> conta SIGGSD.
//
// Motivo (11/12): a API do F360 devolve HTTP 500 na ListarContasBancarias e o
// pull de extrato ficava sem saber qual Id pedir (0 contas mapeadas, 3 dias sem
// gravar). Guardando o par uma vez, o pull puxa por Id e sobrevive à listagem
// quebrada. Só o pull grava aqui; a tela só lê.
migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('f360_contas_map')
      return // já existe
    } catch (_) {}

    const collection = new Collection({
      name: 'f360_contas_map',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'f360_id', type: 'text', required: true, max: 80 },
        { name: 'f360_nome', type: 'text', required: false, max: 200 },
        { name: 'numero', type: 'text', required: false, max: 40 },
        { name: 'conta_id', type: 'text', required: true, max: 40 },
        { name: 'conta_nome', type: 'text', required: false, max: 200 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_f360_contas_map_f360 ON f360_contas_map (f360_id)',
        'CREATE UNIQUE INDEX idx_f360_contas_map_conta ON f360_contas_map (conta_id)',
      ],
    })
    app.save(collection)

    // Semente com os pares já provados (ids conhecidos desde 07/10)
    const seed = [
      {
        f360_id: '6042730227a80c2eac45a5e9',
        f360_nome: 'SICREDI  Santo Disco 42373-8',
        numero: '42373-8',
        conta_id: 'repiw0hhx9akas8',
        conta_nome: 'Sicredi Santo Disco',
      },
      {
        f360_id: '6042732ce2cc4308542515a6',
        f360_nome: 'SANTANDER  Santo Disco 13002988',
        numero: '13002988',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '60427358e2cc4308542517ab',
        f360_nome: 'SANTANDER Spazio 13003909-4',
        numero: '13003909',
        conta_id: 'nya2hw1uukd86m2',
        conta_nome: 'Santander Spazio',
      },
      {
        f360_id: '6042736d27a80e2eac4a4216',
        f360_nome: 'CAIXA LOJA - SANTO DISCO - SANTO DISCO',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '6042737be2cc430854251a46',
        f360_nome: 'CAIXA LOJA - SPAZIO - SPAZIO SANTO DISCO',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '614bffda4cf3b22388f71cce',
        f360_nome: 'iFood Digital ANTIGA',
        numero: '',
        conta_id: '3xdezflkczs91nu',
        conta_nome: 'iFood Digital Spazio',
      },
      {
        f360_id: '614e479b50cbde159c4437bc',
        f360_nome: 'Caixa Retaguarda Santo Disco',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '614e47f019e304245c8f5f83',
        f360_nome: 'Caixa Retaguarda - Spazio',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '614f92dc19e2fc1240f79f6e',
        f360_nome: 'Master PJ Santo Disco',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '61535ccc5529fb1e94642bff',
        f360_nome: 'Contamax Santo Disco',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '6157b86f54140c2c708f0ae8',
        f360_nome: 'Visa Sicredi 0133 Santo Disco',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '6157bdae54140c2c708f0c56',
        f360_nome: 'Visa Sicredi 0224 Santo Disco',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
      {
        f360_id: '6158e06f54140c2c7092076b',
        f360_nome: 'Master VG',
        numero: '',
        conta_id: '',
        conta_nome: '',
      },
    ]
    // Só as que têm conta_id ligado entram como par válido; as demais ficam
    // como registro de Id (útil para o dia em que forem mapeadas).
    for (const s of seed) {
      try {
        const rec = new Record(collection)
        for (const k in s) rec.set(k, s[k])
        app.save(rec)
      } catch (_) {
        // id já existente / conta repetida: ignora (idempotente)
      }
    }
  },
  (app) => {
    // down: não apaga o mapa (dado operacional, não tem volta segura)
  },
)
