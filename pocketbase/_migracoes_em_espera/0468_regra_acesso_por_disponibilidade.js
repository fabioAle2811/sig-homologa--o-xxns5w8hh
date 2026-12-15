/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0468: a regra de acesso passa a olhar DISPONIBILIDADE, não a filial
 * do cadastro.
 *
 * O DEFEITO QUE ISSO CORRIGE (medido em 08/12/2026)
 *
 * `skus` e `produtos` tinham listRule/viewRule assim:
 *
 *   @request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)
 *
 * Isso lê `filial_id` — a filial do CADASTRO, que é um campo só, obrigatório e
 * congelado na criação. Como o catálogo inteiro (358 SKUs / 275 produtos) foi
 * criado apontando para a Matriz GSD, todo usuário que não é Admin lia quase
 * nada:
 *
 *   Gestor/Estoque (filial = SD + Spazio + BSide)   ->  1 de 366 insumos
 *   Spazio                                          ->  0 insumos, 0 produtos
 *
 * Ou seja: o seletor da ficha técnica do Spazio abria VAZIO não por causa do
 * filtro da ficha, mas porque a regra de acesso não deixava o registro existir
 * para aquele usuário. Corrigir o seletor sem corrigir isto não resolveria nada
 * para quem opera.
 *
 * O QUE MUDA
 *
 * A regra passa a usar `filiais.nome` — a lista de disponibilidade declarada no
 * cadastro do item, que é exatamente a doutrina aprovada pelo Fábio
 * ("a filial é filtro; os itens estão disponíveis conforme as filiais que
 * constam no cadastro do item"). Em relação múltipla, o operador `?=` compara
 * cada valor da lista; `?~` não serve aqui porque é "contains" de texto e
 * casaria "Santo Disco" com "Spazio Santo Disco". Testado:
 *
 *   filiais.nome ?= "Santo Disco"      -> 313 skus ativos   (esperado)
 *   filiais.nome ?= "Matriz GSD"       -> 166
 *   filiais.nome ?= "NaoExiste"        -> 0
 *   filiais.nome ?~ "Santo Disco"      -> 366   (ERRADO, casa o Spazio junto)
 *
 * RESULTADO PARA QUEM OPERA
 *
 *   Santo Disco -> 313 insumos / 182 produtos    (era 1 / 2)
 *   Spazio      -> 330 insumos / 277 produtos    (era 0 / 0)
 *   BSide       -> 166 insumos /  96 produtos    (era 0 / 1)
 *
 * POR QUE NÃO `filial_id` NEM UM `||` COM ELE
 *
 * Manter `filial_id` junto só esconderia o defeito: a filial do cadastro não
 * tem relação com onde o item acontece, e o campo está errado em 129 dos 130
 * produtos com histórico de venda. A disponibilidade é o único critério correto.
 *
 * Admin continua vendo tudo (o `role = 'Admin'` permanece na regra).
 *
 * ROLLBACK: volta exatamente a regra anterior nas duas coleções.
 */

const REGRA_NOVA =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filiais.nome)"

const REGRA_ANTIGA =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"

migrate(
  (app) => {
    const alvos = ['skus', 'produtos']

    for (let i = 0; i < alvos.length; i++) {
      const col = app.findCollectionByNameOrId(alvos[i])

      // Guarda-corpo: só troca se o campo `filiais` existir, senão a regra
      // bloquearia todo mundo em vez de liberar.
      if (!col.fields.getByName('filiais')) {
        throw new Error(
          'A coleção ' + alvos[i] + ' não tem o campo filiais. Migração 0467 não aplicada?',
        )
      }

      col.listRule = REGRA_NOVA
      col.viewRule = REGRA_NOVA
      app.save(col)
    }
  },
  (app) => {
    try {
      const alvos = ['skus', 'produtos']
      for (let i = 0; i < alvos.length; i++) {
        const col = app.findCollectionByNameOrId(alvos[i])
        col.listRule = REGRA_ANTIGA
        col.viewRule = REGRA_ANTIGA
        app.save(col)
      }
    } catch (_) {}
  },
)
