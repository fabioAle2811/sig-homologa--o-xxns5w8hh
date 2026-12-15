/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0472 — regra de acesso por DISPONIBILIDADE, na forma que funciona.
 *
 * O DEFEITO (medido com usuário real em 08/12/2026)
 *
 * `@request.auth.filial` NÃO funciona em regra neste PocketBase: o token só
 * carrega id / type / collectionId / email / verified, nunca os campos
 * customizados. Prova, com um Gestor cujo `filial = ['Santo Disco']`:
 *
 *   @request.auth.role = 'Admin'            -> funciona
 *   @request.auth.id                        -> funciona
 *   @request.auth.filial ?= 'Santo Disco'   -> 0
 *   @request.auth.filial ?~ 'Santo Disco'   -> 0
 *
 * Consequência: TODA regra escrita assim nunca liberou nada para não-Admin.
 * Estavam nessa situação `skus`, `produtos` e `lancamentos`. As duas gambiarras
 * com `'Spazio'` que existem em `lancamentos` também nunca funcionaram — foram
 * escritas em cima da mesma premissa falsa.
 *
 * A FORMA QUE FUNCIONA (testada)
 *
 *   @collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filiais.nome
 *
 * `@collection.users` é uma consulta de verdade ao banco, não leitura de token.
 * Medido: Gestor com filial = ['Santo Disco'] passou a ver 313 de 366 insumos
 * (antes: 0).
 *
 * O QUE MUDA EM CADA COLEÇÃO
 *
 *   skus, produtos  -> filtra por `filiais.nome` (disponibilidade declarada no
 *                      cadastro do item), a doutrina aprovada pelo Fábio.
 *   lancamentos     -> filtra por `filial.nome` (a filial DO LANÇAMENTO, que é
 *                      uma relação simples). Corrige a forma, não o conceito.
 *
 * Admin continua vendo tudo. Rollback devolve as regras anteriores.
 */

const FORMA = '(@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ '
const ADMIN = "@request.auth.id != '' && (@request.auth.role = 'Admin' || "

const SKUS_NOVA = ADMIN + FORMA + 'filiais.nome))'
const LANC_NOVA = ADMIN + FORMA + 'filial.nome))'

const SKUS_ANTIGA =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"
const LANC_ANTIGA =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome || (@request.auth.filial ?= 'Spazio' && filial.nome ~ 'Spazio'))"

migrate(
  (app) => {
    const sk = app.findCollectionByNameOrId('skus')
    sk.listRule = SKUS_NOVA
    sk.viewRule = SKUS_NOVA
    app.save(sk)

    const pr = app.findCollectionByNameOrId('produtos')
    pr.listRule = SKUS_NOVA
    pr.viewRule = SKUS_NOVA
    app.save(pr)

    const lc = app.findCollectionByNameOrId('lancamentos')
    lc.listRule = LANC_NOVA
    lc.viewRule = LANC_NOVA
    app.save(lc)
  },
  (app) => {
    try {
      const sk = app.findCollectionByNameOrId('skus')
      sk.listRule = SKUS_ANTIGA
      sk.viewRule = SKUS_ANTIGA
      app.save(sk)

      const pr = app.findCollectionByNameOrId('produtos')
      pr.listRule = SKUS_ANTIGA
      pr.viewRule = SKUS_ANTIGA
      app.save(pr)

      const lc = app.findCollectionByNameOrId('lancamentos')
      lc.listRule = LANC_ANTIGA
      lc.viewRule = LANC_ANTIGA
      app.save(lc)
    } catch (_) {}
  },
)
