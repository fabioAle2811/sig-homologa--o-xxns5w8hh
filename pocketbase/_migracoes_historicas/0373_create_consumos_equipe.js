/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0373: Baixa manual — refeição da equipe (consumos_equipe).
 *
 * SPEC FECHADA com o Fábio (02/11/2026):
 * - Coleção no Frank com acesso por PERFIL (módulo consumo_diario já existe no catálogo
 *   de permissões: admin/edicao/consulta/sem_acesso) — sem link público.
 * - Form estilo e-commerce com carrinho (2 abas: Produtos do cardápio / Insumos do estoque).
 * - Baixa de estoque com a MESMA mecânica da venda: produto expande ficha técnica
 *   (profundidade 2, fator de correção), insumo = baixa direta; idempotente por documento.
 * - Filial do USUÁRIO: cada um baixa só no estoque da própria filial (user.filial).
 * - Campo qtd_pessoas para medir distorção (custo por pessoa).
 * - Valor gerencial: produto = custo da ficha · insumo = custo médio do SKU (janela 4 meses
 *   é a régua do motor de custo; aqui usamos o custo já calculado no sku.custo).
 * - Custo 0 RELAXADO na fase pré-operacional: linha nasce com status_custo 'Sem custo'
 *   e alimenta a fila de revisão; o total do dia exibe a cobertura (%).
 * - NÃO vira venda, não entra no faturamento. Origem do movimento: 'consumo' (novo valor).
 *
 * STEP 1: Coleção consumos_equipe.
 * STEP 2: Valor 'consumo' no select origem de movimentacoes_estoque.
 * STEP 3: Regra CERBERO no regras_negocio.
 */

migrate(
  (app) => {
    const MIG = '[0373_consumos_equipe]'

    // =======================================================================
    // STEP 1 — Coleção consumos_equipe
    // =======================================================================
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    let col = null
    try {
      col = app.findCollectionByNameOrId('consumos_equipe')
    } catch (_) {
      col = null
    }

    if (!col) {
      col = new Collection({
        name: 'consumos_equipe',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome)",
        createRule:
          "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')",
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'data', type: 'date', required: true },
          {
            name: 'filial',
            type: 'relation',
            required: true,
            collectionId: filiaisCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'usuario',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'qtd_pessoas', type: 'number', required: false, onlyInt: true },
          { name: 'itens', type: 'json', required: true, maxSize: 2000000 },
          { name: 'valor_total', type: 'number', required: false },
          { name: 'valor_com_custo', type: 'number', required: false },
          { name: 'cobertura_custo', type: 'number', required: false },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['Baixado', 'Cancelado'],
            maxSelect: 1,
          },
          { name: 'observacao', type: 'text', required: false, max: 500 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_consumos_equipe_data ON consumos_equipe (data)',
          'CREATE INDEX idx_consumos_equipe_filial_data ON consumos_equipe (filial, data)',
        ],
      })
      app.save(col)
      console.log(MIG + ' Coleção consumos_equipe criada.')
    } else {
      console.log(MIG + ' Coleção consumos_equipe já existe.')
    }

    // =======================================================================
    // STEP 2 — Valor 'consumo' no select origem de movimentacoes_estoque
    // =======================================================================
    const movCol = app.findCollectionByNameOrId('movimentacoes_estoque')
    const origemField = movCol.fields.getByName('origem')
    if (origemField && Array.isArray(origemField.values)) {
      if (origemField.values.indexOf('consumo') === -1) {
        origemField.values = origemField.values.concat(['consumo'])
        app.save(movCol)
        console.log(MIG + " Valor 'consumo' adicionado ao select origem.")
      } else {
        console.log(MIG + " Valor 'consumo' já existe no select origem.")
      }
    }

    // =======================================================================
    // STEP 3 — Regra CERBERO
    // =======================================================================
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'Estoque'
    const tituloRegra = 'Baixa manual da equipe (consumos_equipe) com mecânica de venda'
    const textoRegra =
      'DADO um consumo de equipe registrado na coleção consumos_equipe por usuário com permissão edicao/admin no módulo consumo_diario, QUANDO a rota de ingest processa o registro, ENTÃO cada item gera baixa própria se insumo (sku, com fator de correção) ou baixa dos insumos primários expandidos da ficha técnica se produto (profundidade 2), com dedupe por origem consumo e documento do consumo; a filial do movimento é a filial do USUÁRIO (nunca outra); o valor gerencial usa o custo da ficha para produto e o custo médio do sku para insumo, com linhas sem custo marcadas status_custo Sem custo e cobertura exibida; o consumo NÃO cria venda e não entra no faturamento.'
    const versaoOrigem = 'v0.0.1621'

    let regra = null
    try {
      regra = app.findFirstRecordByFilter(regrasCol, 'modulo = {:m} && titulo = {:t}', {
        m: moduloRegra,
        t: tituloRegra,
      })
    } catch (_) {
      regra = null
    }

    if (!regra) {
      regra = new Record(regrasCol)
      regra.set('modulo', moduloRegra)
      regra.set('titulo', tituloRegra)
      regra.set('filial', '')
    }
    regra.set('status', 'Ativa')
    regra.set('origem', versaoOrigem)
    regra.set('regra', textoRegra)
    app.save(regra)
    console.log(MIG + ' Regra CERBERO sincronizada: ' + regra.id)
  },
  (app) => {
    try {
      const regra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Estoque" && titulo = "Baixa manual da equipe (consumos_equipe) com mecânica de venda"',
      )
      if (regra) app.delete(regra)
    } catch (_) {}

    try {
      const movCol = app.findCollectionByNameOrId('movimentacoes_estoque')
      const origemField = movCol.fields.getByName('origem')
      if (origemField && Array.isArray(origemField.values)) {
        origemField.values = origemField.values.filter((v) => v !== 'consumo')
        app.save(movCol)
      }
    } catch (_) {}

    try {
      const col = app.findCollectionByNameOrId('consumos_equipe')
      app.delete(col)
    } catch (_) {}
  },
)
