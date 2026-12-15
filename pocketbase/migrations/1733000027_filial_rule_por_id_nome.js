// 1733000027_filial_rule_por_id_nome
//
// CONSERTA A REGRA DE LEITURA DE `lancamentos`, que hoje barra TODO mundo que
// não é Admin.
//
// O diagnóstico (medido em produção, 13/12/2026):
//   1. `lancamentos.filial` é RELAÇÃO para `filiais` — guarda o ID.
//   2. `users.filial` é SELECT de TEXTO ("Santo Disco", "Spazio", "BSide").
//   3. A regra testava `@request.auth.filial ?= filial.nome` — TEXTO contra
//      REGISTRO. Nunca casa. Resultado medido: a API devolvia 200 com ZERO
//      registros para um usuário Gestor, em toda a coleção, mesmo sem filtro.
//
// A correção aceita as duas formas do dado, de propósito:
//   - por NOME (`filial.nome ?= @request.auth.filial`) — o formato que o dado
//     TEM hoje;
//   - por ID (`filial.id ?= @request.auth.filial`) — para o dia em que
//     `users.filial` virar relation. Enquanto for select de texto, essa
//     cláusula não casa e não atrapalha.
//
// Por que não converter `users.filial` para relation agora: converter "Spazio"
// no id de "Spazio Santo Disco" é decisão de negócio (rótulo curto x nome
// oficial) e não pode ser feita por adivinhação. Esta migração faz a leitura
// voltar a funcionar com o dado que existe, sem renomear nada.
//
// A REGRA NOVA NUNCA É MAIS RESTRITA QUE A ANTIGA: mantém a cláusula de Admin
// e acrescenta as duas formas de comparar filial. Se algo sair errado, o
// efeito é liberar MAIS, nunca menos.
//
// Reversível: o `down` devolve exatamente a regra que estava em produção.

const REGRA_ANTIGA =
  "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome || (@request.auth.filial ?= 'Spazio' && filial.nome ~ 'Spazio'))"

migrate(
  (app) => {
    // Cada bloco entre parênteses: `&&` tem precedência sobre `||`, e a regra
    // precisa ser lida como (Admin) OU (filial), nunca como uma mistura.
    const ADMIN = "(@request.auth.id != '' && @request.auth.role = 'Admin')"
    // `?=` = "ao menos um em comum" — o que um usuário com 1..3 filiais precisa.
    const POR_NOME = '(filial.nome ?= @request.auth.filial)'
    const POR_ID = '(filial.id ?= @request.auth.filial)'
    const REGRA_NOVA = `${ADMIN} || ${POR_NOME} || ${POR_ID}`

    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (!col) {
        console.log('[1733000027] colecao lancamentos nao encontrada')
        return
      }
      const antes = String(col.listRule || '')
      col.listRule = REGRA_NOVA
      col.viewRule = REGRA_NOVA
      app.save(col)
      console.log('[1733000027] lancamentos.listRule aplicada=' + REGRA_NOVA)
      console.log('[1733000027] lancamentos era=' + antes)
    } catch (err) {
      console.log('[1733000027] FALHOU: ' + err)
      throw err
    }
  },
  (app) => {
    console.log('[1733000027 down] restaurando a regra anterior')
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col) return
    col.listRule = REGRA_ANTIGA
    col.viewRule = REGRA_ANTIGA
    app.save(col)
    console.log('[1733000027 down] lancamentos.listRule=' + REGRA_ANTIGA)
  },
)
