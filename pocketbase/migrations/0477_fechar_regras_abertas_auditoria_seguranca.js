/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0477 — fecha as regras de acesso que estavam ABERTAS AO MUNDO.
 *
 * ORIGEM
 * Auditoria de segurança de 08/12/2026 (Mulder + Ludwig), motivada por 2 alertas
 * do Skip. Os dois alertas do Skip ERRAVAM o alvo, mas a varredura das 71
 * coleções encontrou 3 buracos reais e 1 assimetria.
 *
 * REGRA DE CASA QUE ESTA MIGRAÇÃO FORMALIZA
 *   `null` no PocketBase = SOMENTE SUPERUSUÁRIO  (NÃO é público)
 *   ""    = PÚBLICO (qualquer um, inclusive anônimo)
 *   Foi confundir as duas que gerou um alerta falso (filiais) e um deslocado.
 *
 * O QUE ESTAVA ABERTO (medido, não suposto)
 *
 *   vendas_itens    listRule = "id != \"\""  -> SEMPRE VERDADEIRO.
 *                   93.435 linhas legíveis SEM LOGIN, de 02/01 a 06/12/2026:
 *                   nome do cliente, entregador, data, hora, produto, sabores,
 *                   valor, nº do pedido. Dado pessoal com histórico de consumo
 *                   (LGPD). É o pior dos achados e o Skip não o citou.
 *
 *   f360_syncs      as 5 regras "": o relatório gerencial do F360 (146
 *                   lançamentos com valor, fornecedor, CNPJ, conta bancária)
 *                   saía inteiro para anônimo, E aceitava escrita anônima
 *                   (PATCH 200 comprovado na auditoria).
 *
 *   mogo_tabela     as 5 regras "": plano gerencial do Mogo exposto e
 *                   escrevível por anônimo (create 200, delete 204 provados).
 *                   É a tabela que alimenta a classificação das NF-e.
 *
 *   empresas        listRule/viewRule = "ativo = true || Admin": pública por
 *                   construção. Hoje 0 registros (sem vazamento) mas vazaria
 *                   razão social/CNPJ/endereço no 1º cadastro ativo.
 *
 * O QUE NÃO FOI TOCADO, E POR QUÊ
 *   · categorias, ambientes, templates, unidades_medida: leitura pública
 *     (listRule ""), mas escrita barrada pelo hook permissoes_enforcement.js.
 *     A leitura é deliberada — o hook `contagem_public_view` roda no servidor e
 *     serve a tela pública de contagem; `ambientes` é lido ali.
 *   · template_itens: 802 linhas de relação template↔sku. create/update "" mas
 *     o mesmo hook barra; deleteRule já é "@request.auth.id != ''".
 *     Fechar exigiria mexer na contagem pública. FICA REGISTRADO como dívida:
 *     a RLS é permissiva e SÓ o hook segura — duas camadas divergentes.
 *   · filiais: JÁ ESTÁ PROTEGIDA. deleteRule = null = superusuário. O alerta
 *     1 do Skip é FALSO (provado: DELETE anônimo -> 403 "Only superusers").
 *
 * POR QUE FECHAR vendas_itens NÃO QUEBRA NENHUMA TELA
 *   Nenhum código do cliente lê a coleção direto. Verificado no bundle
 *   servido: a tela "Itens Vendidos" chama POST /backend/v1/vendas/relatorio-itens
 *   (rota de servidor, que bypassa RLS). O link público de contagem usa
 *   /backend/v1/contagens/public/token, também server-side. As rotas de
 *   backend continuam funcionando: elas não passam por RLS.
 *
 * REVERSIBILIDADE
 *   O down() devolve cada regra ao valor EXATO de antes, medido na auditoria.
 */

const AUTH = "@request.auth.id != ''"
const ADMIN = "@request.auth.role = 'Admin'"

migrate(
  (app) => {
    // 1. vendas_itens — o vazamento de dado pessoal. "id != ''" é sempre true.
    const vi = app.findCollectionByNameOrId('vendas_itens')
    vi.listRule = AUTH
    vi.viewRule = AUTH
    app.save(vi)

    // 2. f360_syncs — relatório financeiro + escrita anônima. Admin only.
    const f3 = app.findCollectionByNameOrId('f360_syncs')
    f3.listRule = ADMIN
    f3.viewRule = ADMIN
    f3.createRule = ADMIN
    f3.updateRule = ADMIN
    f3.deleteRule = null // null = superusuário, que é o teto correto aqui
    app.save(f3)

    // 3. mogo_tabela — plano gerencial. Leitura para quem opera, escrita Admin.
    const mg = app.findCollectionByNameOrId('mogo_tabela')
    mg.listRule = AUTH
    mg.viewRule = AUTH
    mg.createRule = ADMIN
    mg.updateRule = ADMIN
    mg.deleteRule = null
    app.save(mg)

    // 4. empresas — tira a leitura pública (razão social/CNPJ/endereço).
    const em = app.findCollectionByNameOrId('empresas')
    em.listRule = AUTH
    em.viewRule = AUTH
    app.save(em)
  },
  (app) => {
    // Rollback para os valores exatos de 08/12/2026, antes desta migração.
    try {
      const vi = app.findCollectionByNameOrId('vendas_itens')
      vi.listRule = 'id != ""'
      vi.viewRule = 'id != ""'
      app.save(vi)

      const f3 = app.findCollectionByNameOrId('f360_syncs')
      f3.listRule = ''
      f3.viewRule = ''
      f3.createRule = ''
      f3.updateRule = ''
      f3.deleteRule = ''
      app.save(f3)

      const mg = app.findCollectionByNameOrId('mogo_tabela')
      mg.listRule = ''
      mg.viewRule = ''
      mg.createRule = ''
      mg.updateRule = ''
      mg.deleteRule = ''
      app.save(mg)

      const em = app.findCollectionByNameOrId('empresas')
      em.listRule = 'ativo = true || @request.auth.role = "Admin"'
      em.viewRule = 'ativo = true || @request.auth.role = "Admin"'
      app.save(em)
    } catch (_) {}
  },
)
