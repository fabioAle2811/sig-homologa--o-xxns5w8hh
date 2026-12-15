migrate(
  (app) => {
    // 1. Índices para fornecedores (favorecidos)
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    // Busca e ordenação principal: nome
    fornecedoresCol.addIndex('idx_fornecedores_nome', false, 'nome', '')
    // Filtro ativo + nome (listagem padrão e seletor)
    fornecedoresCol.addIndex('idx_fornecedores_ativo_nome', false, 'ativo, nome', '')
    // Busca por CNPJ
    fornecedoresCol.addIndex('idx_fornecedores_cnpj', false, 'cnpj', '')
    // Flags de perfil
    fornecedoresCol.addIndex('idx_fornecedores_isFornecedor', false, 'isFornecedor', '')
    fornecedoresCol.addIndex('idx_fornecedores_isCliente', false, 'isCliente', '')
    fornecedoresCol.addIndex('idx_fornecedores_isFuncionario', false, 'isFuncionario', '')
    fornecedoresCol.addIndex('idx_fornecedores_created', false, 'created', '')
    app.save(fornecedoresCol)

    // 2. Índices compostos para lancamentos
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
    // Ordenação e paginação padrão: -data, lote_id, parcela_atual
    lancamentosCol.addIndex(
      'idx_lancamentos_data_lote_parcela',
      false,
      'data, lote_id, parcela_atual',
      '',
    )
    // Escopo por filial + data
    lancamentosCol.addIndex('idx_lancamentos_filial_data', false, 'filial, data', '')
    // Escopo por filial + vencimento
    lancamentosCol.addIndex('idx_lancamentos_filial_vencimento', false, 'filial, vencimento', '')
    // Created
    lancamentosCol.addIndex('idx_lancamentos_created', false, 'created', '')
    // Status / flags
    lancamentosCol.addIndex('idx_lancamentos_conciliado', false, 'conciliado', '')
    lancamentosCol.addIndex('idx_lancamentos_tipo_mov', false, 'tipo_mov', '')
    app.save(lancamentosCol)
  },
  (app) => {
    try {
      const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
      fornecedoresCol.removeIndex('idx_fornecedores_nome')
      fornecedoresCol.removeIndex('idx_fornecedores_ativo_nome')
      fornecedoresCol.removeIndex('idx_fornecedores_cnpj')
      fornecedoresCol.removeIndex('idx_fornecedores_isFornecedor')
      fornecedoresCol.removeIndex('idx_fornecedores_isCliente')
      fornecedoresCol.removeIndex('idx_fornecedores_isFuncionario')
      fornecedoresCol.removeIndex('idx_fornecedores_created')
      app.save(fornecedoresCol)
    } catch (_) {}

    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      lancamentosCol.removeIndex('idx_lancamentos_data_lote_parcela')
      lancamentosCol.removeIndex('idx_lancamentos_filial_data')
      lancamentosCol.removeIndex('idx_lancamentos_filial_vencimento')
      lancamentosCol.removeIndex('idx_lancamentos_created')
      lancamentosCol.removeIndex('idx_lancamentos_conciliado')
      lancamentosCol.removeIndex('idx_lancamentos_tipo_mov')
      app.save(lancamentosCol)
    } catch (_) {}
  },
)
