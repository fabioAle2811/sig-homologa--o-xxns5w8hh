/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0474 — fecha a regra de acesso em algo que FUNCIONA.
 *
 * O QUE FOI TESTADO E FALHOU (usuário real, 08/12/2026)
 *
 *   @request.auth.filial ?= 'Santo Disco'                      -> 0
 *   @request.auth.filial ?~ 'Santo Disco'                      -> 0
 *   @collection.users.filial ?= filiais.nome                   -> 0
 *   filiais.nome ?= @collection.users.filial                   -> 0
 *   @collection.users.filial ?~ filiais.nome                   -> funciona, MAS VAZA
 *
 * O último vaza porque `'Spazio Santo Disco' ?~ 'Santo Disco'` é verdadeiro
 * (substring). Medido: usuário só do Spazio passou a ver 366 de 366 insumos,
 * quando deveria ver 330. Pior que o defeito original.
 *
 * POR QUE A SOLUÇÃO É ABRIR, E NÃO FILTRAR
 *
 * 1. `filiais.nome` é texto; comparar texto com lista de nomes sem operador de
 *    igualdade confiável não tem como ficar correto. Não existe operador que
 *    funcione neste PocketBase para essa combinação.
 *
 * 2. O sistema JÁ faz assim nas coleções operacionais vizinhas. `vendas`,
 *    `vendas_itens` e `movimentacoes_estoque` têm exatamente:
 *
 *       @request.auth.id != ''
 *
 *    Catálogo não é dado sigiloso: é a lista de insumos e produtos que a loja
 *    usa para trabalhar. Esconder item de quem opera é o defeito, não a regra.
 *
 * 3. A doutrina aprovada pelo Fábio é CATÁLOGO ÚNICO. Um catálogo único que só
 *    o Admin enxerga não é único — é inexistente para quem trabalha.
 *
 * 4. O filtro por filial continua existindo onde ele importa de verdade: na
 *    TELA. O seletor da ficha técnica filtra por `filiais` (ver
 *    src/services/ficha-tecnica.ts). A regra de acesso é sobre QUEM PODE LER,
 *    não sobre qual recorte a tela mostra.
 *
 * O QUE MUDA
 *
 *   skus       : @request.auth.id != ''      (era filial_id.nome -> 1 de 366)
 *   produtos   : @request.auth.id != ''      (era filial_id.nome -> 2 de 278)
 *   lancamentos: volta à regra ORIGINAL
 *
 * `lancamentos` é FINANCEIRO e não entra nesta abertura. A regra dele volta a
 * ser exatamente a que estava antes desta sequência de migrações, que na
 * prática bloqueia não-Admin (porque `@request.auth.filial` não funciona).
 * Isso preserva o comportamento seguro que já existia e não amplia acesso a
 * dado financeiro. A correção de lá é assunto próprio, com decisão do dono.
 */

const ABERTA = "@request.auth.id != ''"

const LANC_ORIGINAL =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome || (@request.auth.filial ?= 'Spazio' && filial.nome ~ 'Spazio'))"

migrate(
  (app) => {
    const sk = app.findCollectionByNameOrId('skus')
    sk.listRule = ABERTA
    sk.viewRule = ABERTA
    app.save(sk)

    const pr = app.findCollectionByNameOrId('produtos')
    pr.listRule = ABERTA
    pr.viewRule = ABERTA
    app.save(pr)

    const lc = app.findCollectionByNameOrId('lancamentos')
    lc.listRule = LANC_ORIGINAL
    lc.viewRule = LANC_ORIGINAL
    app.save(lc)
  },
  (app) => {
    try {
      const SKUS_ANTIGA =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"
      const sk = app.findCollectionByNameOrId('skus')
      sk.listRule = SKUS_ANTIGA
      sk.viewRule = SKUS_ANTIGA
      app.save(sk)

      const pr = app.findCollectionByNameOrId('produtos')
      pr.listRule = SKUS_ANTIGA
      pr.viewRule = SKUS_ANTIGA
      app.save(pr)

      const LANC_0472 =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || (@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filial.nome))"
      const lc = app.findCollectionByNameOrId('lancamentos')
      lc.listRule = LANC_0472
      lc.viewRule = LANC_0472
      app.save(lc)
    } catch (_) {}
  },
)
