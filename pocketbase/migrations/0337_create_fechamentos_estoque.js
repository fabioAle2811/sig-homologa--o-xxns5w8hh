/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0337: Criação das coleções fechamentos_estoque e fechamento_itens.
 *
 * STEP 1: Coleção fechamentos_estoque (Base) com campos referencia, data_fechamento,
 * status, filial, valor_total, itens_total, itens_calculados, itens_parciais,
 * itens_sem_custo, cobertura_percentual, observacao, created, updated.
 * Regras de acesso: list/view restritas a autenticados da mesma filial/tenant ou Admin;
 * create/update/delete restritos ao papel Admin (espelhando padrão de contagens/owner).
 *
 * STEP 2: Coleção fechamento_itens (Base) com campos fechamento, item_tipo, sku,
 * produto, codigo, nome, unidade, quantidade, custo_unitario, valor_total,
 * origem_quantidade, status_custo, componentes_sem_custo, observacao, created.
 * Regras de acesso espelham a coleção fechamentos_estoque.
 *
 * STEP 3: Índices para referencia+filial em fechamentos_estoque e fechamento em fechamento_itens.
 */

migrate(
  (app) => {
    const MIG = '[0337_create_fechamentos_estoque]'

    try {
      const filiaisCol = app.findCollectionByNameOrId('filiais')
      const skusCol = app.findCollectionByNameOrId('skus')
      const produtosCol = app.findCollectionByNameOrId('produtos')

      // =======================================================================
      // 1. Coleção fechamentos_estoque
      // =======================================================================
      let fechamentosCol = null
      try {
        fechamentosCol = app.findCollectionByNameOrId('fechamentos_estoque')
      } catch (_) {
        fechamentosCol = null
      }

      const listAndViewRuleFechamento =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome)"
      const adminOnlyRule =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'admin')"

      if (!fechamentosCol) {
        fechamentosCol = new Collection({
          name: 'fechamentos_estoque',
          type: 'base',
          listRule: listAndViewRuleFechamento,
          viewRule: listAndViewRuleFechamento,
          createRule: adminOnlyRule,
          updateRule: adminOnlyRule,
          deleteRule: adminOnlyRule,
          fields: [
            {
              name: 'referencia',
              type: 'text',
              required: true,
            },
            {
              name: 'data_fechamento',
              type: 'date',
              required: true,
            },
            {
              name: 'status',
              type: 'select',
              required: true,
              values: ['Rascunho', 'Consolidado', 'Cancelado'],
              maxSelect: 1,
            },
            {
              name: 'filial',
              type: 'relation',
              required: true,
              collectionId: filiaisCol.id,
              cascadeDelete: false,
              maxSelect: 1,
            },
            {
              name: 'valor_total',
              type: 'number',
              required: false,
            },
            {
              name: 'itens_total',
              type: 'number',
              required: false,
            },
            {
              name: 'itens_calculados',
              type: 'number',
              required: false,
            },
            {
              name: 'itens_parciais',
              type: 'number',
              required: false,
            },
            {
              name: 'itens_sem_custo',
              type: 'number',
              required: false,
            },
            {
              name: 'cobertura_percentual',
              type: 'number',
              required: false,
            },
            {
              name: 'observacao',
              type: 'text',
              required: false,
            },
            {
              name: 'created',
              type: 'autodate',
              onCreate: true,
              onUpdate: false,
            },
            {
              name: 'updated',
              type: 'autodate',
              onCreate: true,
              onUpdate: true,
            },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_fechamentos_estoque_referencia ON fechamentos_estoque (referencia)',
            'CREATE INDEX idx_fechamentos_estoque_referencia_filial ON fechamentos_estoque (referencia, filial)',
          ],
        })

        app.save(fechamentosCol)
        console.log(MIG + ' Coleção fechamentos_estoque criada com sucesso.')
      } else {
        console.log(MIG + ' Coleção fechamentos_estoque já existe. Verificando integridade...')
        fechamentosCol.listRule = listAndViewRuleFechamento
        fechamentosCol.viewRule = listAndViewRuleFechamento
        fechamentosCol.createRule = adminOnlyRule
        fechamentosCol.updateRule = adminOnlyRule
        fechamentosCol.deleteRule = adminOnlyRule
        app.save(fechamentosCol)
      }

      // Recarregar id atualizado da coleção fechamentos_estoque
      const fechamentosSaved = app.findCollectionByNameOrId('fechamentos_estoque')

      // =======================================================================
      // 2. Coleção fechamento_itens
      // =======================================================================
      let itensCol = null
      try {
        itensCol = app.findCollectionByNameOrId('fechamento_itens')
      } catch (_) {
        itensCol = null
      }

      const listAndViewRuleItens =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= fechamento.filial.nome)"

      if (!itensCol) {
        itensCol = new Collection({
          name: 'fechamento_itens',
          type: 'base',
          listRule: listAndViewRuleItens,
          viewRule: listAndViewRuleItens,
          createRule: adminOnlyRule,
          updateRule: adminOnlyRule,
          deleteRule: adminOnlyRule,
          fields: [
            {
              name: 'fechamento',
              type: 'relation',
              required: true,
              collectionId: fechamentosSaved.id,
              cascadeDelete: true,
              maxSelect: 1,
            },
            {
              name: 'item_tipo',
              type: 'select',
              required: true,
              values: ['sku', 'produto'],
              maxSelect: 1,
            },
            {
              name: 'sku',
              type: 'relation',
              required: false,
              collectionId: skusCol.id,
              cascadeDelete: false,
              maxSelect: 1,
            },
            {
              name: 'produto',
              type: 'relation',
              required: false,
              collectionId: produtosCol.id,
              cascadeDelete: false,
              maxSelect: 1,
            },
            {
              name: 'codigo',
              type: 'text',
              required: false,
            },
            {
              name: 'nome',
              type: 'text',
              required: false,
            },
            {
              name: 'unidade',
              type: 'text',
              required: false,
            },
            {
              name: 'quantidade',
              type: 'number',
              required: true,
            },
            {
              name: 'custo_unitario',
              type: 'number',
              required: false,
            },
            {
              name: 'valor_total',
              type: 'number',
              required: false,
            },
            {
              name: 'origem_quantidade',
              type: 'select',
              required: false,
              values: ['saldo_atual', 'contagem_fisica', 'manual'],
              maxSelect: 1,
            },
            {
              name: 'status_custo',
              type: 'select',
              required: false,
              values: ['Calculado', 'Parcial', 'Sem custo'],
              maxSelect: 1,
            },
            {
              name: 'componentes_sem_custo',
              type: 'number',
              required: false,
            },
            {
              name: 'observacao',
              type: 'text',
              required: false,
            },
            {
              name: 'created',
              type: 'autodate',
              onCreate: true,
              onUpdate: false,
            },
          ],
          indexes: [
            'CREATE INDEX idx_fechamento_itens_fechamento ON fechamento_itens (fechamento)',
          ],
        })

        app.save(itensCol)
        console.log(MIG + ' Coleção fechamento_itens criada com sucesso.')
      } else {
        console.log(MIG + ' Coleção fechamento_itens já existe. Verificando integridade...')
        itensCol.listRule = listAndViewRuleItens
        itensCol.viewRule = listAndViewRuleItens
        itensCol.createRule = adminOnlyRule
        itensCol.updateRule = adminOnlyRule
        itensCol.deleteRule = adminOnlyRule
        app.save(itensCol)
      }
    } catch (err) {
      console.log(
        MIG +
          ' Erro durante a execução da migration: ' +
          (err && err.message ? err.message : String(err)),
      )
      throw err
    }
  },
  (app) => {
    const MIG = '[0337_create_fechamentos_estoque]'
    try {
      try {
        const itensCol = app.findCollectionByNameOrId('fechamento_itens')
        app.delete(itensCol)
        console.log(MIG + ' Coleção fechamento_itens removida com sucesso.')
      } catch (_) {}

      try {
        const fechamentosCol = app.findCollectionByNameOrId('fechamentos_estoque')
        app.delete(fechamentosCol)
        console.log(MIG + ' Coleção fechamentos_estoque removida com sucesso.')
      } catch (_) {}
    } catch (err) {
      console.log(
        MIG +
          ' Erro durante a reversão da migration: ' +
          (err && err.message ? err.message : String(err)),
      )
    }
  },
)
