// Migração 0438: coleção `produto_precos` — HISTÓRICO de preço de venda.
//
// POR QUE ELA EXISTE
//   Hoje `produtos.venda_canais` guarda SÓ o preço de hoje. Não existe nada que
//   responda "quanto custava esta pizza em março de 2023" — e a série histórica
//   que o Fábio mantém há anos está num Excel, fora do sistema.
//
//   A regra é EVENTO, não campo: mudar o preço NUNCA sobrescreve. Fecha a
//   vigência anterior (`vigencia_fim`) e abre uma nova linha. É o mesmo padrão
//   da RecipeVersion do blueprint do Kairu, aplicado ao preço — e é exatamente
//   o que a planilha dele já faz há anos à mão.
//
// POR QUE POR CANAL
//   A Alcachofra tem R$ 116 em quatro canais e R$ 128 no iFood. Se o histórico
//   fosse só por produto, um reajuste no delivery contaminaria a série do salão.
//   `canal_id` vazio = preço padrão (quando o produto não tem preço por canal).
//
// QUEM ESCREVE
//   - o modal "Alterar preço" (via rota server-side, para gravar o par
//     fechar-anterior + abrir-nova numa transação)
//   - o importador da planilha histórica (origem = IMPORTACAO_EXCEL)
//
// QUEM LÊ
//   - a aba "Histórico de Preços" dentro do cadastro do produto e na grade
//
// NUNCA deleta: revogar um preço é fechar a vigência com motivo, não apagar.
migrate((app) => {
  try {
    app.findCollectionByNameOrId('produto_precos')
    return // já existe: idempotente
  } catch (_) {
    // não existe — cria
  }

  const collection = new Collection({
    name: 'produto_precos',
    type: 'base',
    // Aberta só para autenticado: é dado de negócio, não público.
    listRule: "@request.auth.id != ''",
    viewRule: "@request.auth.id != ''",
    // Escrita passa por rota/hook (fechar vigência + abrir nova é transação).
    // Regra direta fica fechada para não permitir "editar o preço" sem deixar rastro.
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        name: 'produto_id',
        type: 'relation',
        required: true,
        maxSelect: 1,
        collectionId: 'pbc_1135311916',
        cascadeDelete: false,
      },
      {
        // vazio = preço padrão do produto (sem canal específico)
        name: 'canal_id',
        type: 'text',
        required: false,
        max: 60,
        help: 'ID do canal em cadastros (tipo=canal). Vazio = preço padrão do produto.',
      },
      {
        name: 'preco',
        type: 'number',
        required: true,
        min: 0,
        help: 'Preço vigente a partir de vigencia_inicio. Nunca 0 — preço zero não é preço.',
      },
      {
        name: 'vigencia_inicio',
        type: 'date',
        required: true,
        help: 'Data a partir da qual este preço vale.',
      },
      {
        name: 'vigencia_fim',
        type: 'date',
        required: false,
        help: 'Vazio = preço VIGENTE hoje. Preenchido = substituído nesta data.',
      },
      {
        name: 'reajuste_pct',
        type: 'number',
        required: false,
        help: 'Variação percentual sobre o preço anterior. Calculada na gravação; na primeira linha é nula.',
      },
      {
        name: 'motivo',
        type: 'text',
        required: false,
        max: 300,
        help: 'Por que o preço mudou: reajuste anual, custo, campanha, correção.',
      },
      {
        name: 'origem',
        type: 'select',
        required: false,
        maxSelect: 1,
        values: ['MANUAL', 'IMPORTACAO_EXCEL', 'MIGRACAO', 'CORRECAO'],
      },
      {
        name: 'registrado_por',
        type: 'relation',
        required: false,
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
        cascadeDelete: false,
      },
    ],
    indexes: [
      // Uma linha por produto+canal numa mesma data de início.
      'CREATE UNIQUE INDEX idx_produto_precos_prod_canal_inicio ON produto_precos (produto_id, canal_id, vigencia_inicio)',
      // Busca do preço vigente: filtra vigencia_fim vazio pelo produto e canal.
      'CREATE INDEX idx_produto_precos_vigente ON produto_precos (produto_id, canal_id, vigencia_fim)',
    ],
  })
  app.save(collection)
})
