/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0473 — regra de acesso com comparação EXATA (corrige a 0472).
 *
 * O ERRO DA 0472
 *
 * A 0472 usou `?~`, que é "contains". Medido com usuários reais:
 *
 *   usuário com filial = ['Spazio Santo Disco']  ->  via 366 de 366 insumos
 *
 * Deveria ver 330. O motivo: `'Spazio Santo Disco' ?~ 'Santo Disco'` é
 * VERDADEIRO, porque o nome do Spazio CONTÉM o nome da Santo Disco como
 * substring. O filtro vazou tudo para quem tem Spazio.
 *
 * A FORMA CORRETA É `?=`, que compara igualdade item a item:
 *
 *   @collection.users.filial ?= filiais.nome
 *
 *   -> "algum dos valores de users.filial é IGUAL a filiais.nome"
 *
 * A 0471 já tinha provado que `filiais.nome ?= @collection.users.filial` não
 * funciona (ordem invertida); agora se testa a ordem certa. E confirma-se que
 * `?=` funciona quando o lado esquerdo é `@collection.users.filial` (consulta
 * real ao banco) — o que NÃO funcionava era `@request.auth.filial`, que lê o
 * token e nunca traz campos customizados.
 *
 * RESULTADO ESPERADO POR FILIAL
 *
 *   Santo Disco          313 insumos / 183 produtos / 6.155 lançamentos
 *   Spazio Santo Disco   330 insumos / 278 produtos / 12.673 lançamentos
 *   BSide                166 insumos /  97 produtos /    156 lançamentos
 *   Todos                366 / 278 / 12.829
 */

const ADMIN = "@request.auth.id != '' && (@request.auth.role = 'Admin' || "
const FORMA = '(@collection.users.id ?= @request.auth.id && @collection.users.filial ?= '

const SKUS_NOVA = ADMIN + FORMA + 'filiais.nome))'
const LANC_NOVA = ADMIN + FORMA + 'filial.nome))'

// estado anterior (0472, com ?~) para rollback
const SKUS_0472 =
  ADMIN + '(@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filiais.nome))'
const LANC_0472 =
  ADMIN + '(@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filial.nome))'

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
      sk.listRule = SKUS_0472
      sk.viewRule = SKUS_0472
      app.save(sk)

      const pr = app.findCollectionByNameOrId('produtos')
      pr.listRule = SKUS_0472
      pr.viewRule = SKUS_0472
      app.save(pr)

      const lc = app.findCollectionByNameOrId('lancamentos')
      lc.listRule = LANC_0472
      lc.viewRule = LANC_0472
      app.save(lc)
    } catch (_) {}
  },
)
