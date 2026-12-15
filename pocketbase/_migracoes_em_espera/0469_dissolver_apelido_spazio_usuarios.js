/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0469: dissolver o apelido 'Spazio' no campo `filial` dos usuários.
 *
 * O CAMPO É `select`, NÃO TEXTO LIVRE
 *
 * `users.filial` é um select com values = ['Santo Disco', 'Spazio', 'BSide'].
 * Por isso esta migração faz DOIS passos: primeiro acrescenta 'Spazio Santo
 * Disco' às opções válidas, depois troca o valor. Gravar sem o primeiro passo
 * dá "Invalid value Spazio Santo Disco" (erro real da primeira tentativa).
 *
 * POR QUE ISSO É NECESSÁRIO
 *
 * A regra de acesso de `skus` e `produtos` (migração 0468) compara:
 *
 *   @request.auth.filial ?= filiais.nome
 *
 * Essa comparação é de TEXTO. Os sete usuários têm `'Spazio'`; a coleção
 * `filiais` tem `'Spazio Santo Disco'`. Não casa. Medido em 08/12/2026:
 *
 *   SKUs invisíveis    = 53   (cervejas e vinhos que o Spazio vende hoje)
 *   Produtos invisíveis = 95   (Formaggio Speciale, Parmegiana Spazio, ...)
 *
 * Formaggio Speciale vendeu no Spazio em 06/12/2026 — item vivo, não cadastro
 * morto.
 *
 * O APELIDO JÁ ESTAVA PREVISTO NA REGRA DO SISTEMA
 *
 * A migração 0302 gravou em `regras_negocio` a regra "Filial é relation — nada
 * de texto", que diz textualmente: "apelido oficial: 'Spazio' → 'Spazio Santo
 * Disco'". O apelido deveria ter sido resolvido no ponto de entrada e nunca foi.
 * A prova de que ele ficou pendente é a gambiarra que `lancamentos` precisou
 * ganhar:
 *
 *   @request.auth.filial ?= filial.nome
 *   || (@request.auth.filial ?= 'Spazio' && filial.nome ~ 'Spazio')
 *
 * O QUE MUDA
 *
 *   values do select:   + 'Spazio Santo Disco'
 *   users.filial:       ['Santo Disco','Spazio','BSide']
 *                    →  ['Santo Disco','Spazio Santo Disco','BSide']
 *
 * 'Spazio' fica nos values (remover pode quebrar gravação em andamento); só
 * deixamos de usá-lo. Idempotente. Não altera role, e-mail, senha ou `ativo`.
 */

const APELIDO = 'Spazio'
const OFICIAL = 'Spazio Santo Disco'

migrate(
  (app) => {
    // 0. o nome oficial tem de existir na colecao filiais
    let ok = false
    try {
      app.findFirstRecordByData('filiais', 'nome', OFICIAL)
      ok = true
    } catch (_) {
      ok = false
    }
    if (!ok) {
      throw new Error('A filial "' + OFICIAL + '" não existe. Abortando.')
    }

    // 1. o campo select precisa aceitar o valor antes de receber
    const usersCol = app.findCollectionByNameOrId('users')
    const campo = usersCol.fields.getByName('filial')
    if (!campo) {
      throw new Error('O campo users.filial não existe. Abortando.')
    }

    const values = campo.values || []
    let temOficial = false
    for (let i = 0; i < values.length; i++) {
      if (String(values[i]) === OFICIAL) temOficial = true
    }
    if (!temOficial) {
      const novos = []
      for (let i = 0; i < values.length; i++) novos.push(String(values[i]))
      novos.push(OFICIAL)
      campo.values = novos
      app.save(usersCol)
    }

    // 2. troca o valor nos usuários
    const users = app.findRecordsByFilter('users', 'id != ""', '', 0, 0)
    let alterados = 0
    for (let i = 0; i < users.length; i++) {
      const u = users[i]
      const atual = u.get('filial')
      if (!atual || !atual.length) continue

      const lista = []
      for (let j = 0; j < atual.length; j++) {
        const v = String(atual[j])
        lista.push(v === APELIDO ? OFICIAL : v)
      }
      const vista = {}
      const final = []
      for (let j = 0; j < lista.length; j++) {
        if (!vista[lista[j]]) {
          vista[lista[j]] = true
          final.push(lista[j])
        }
      }
      if (atual.join('|') !== final.join('|')) {
        u.set('filial', final)
        app.save(u)
        alterados++
      }
    }
    console.log('[0469] usuários com filial corrigida: ' + alterados)
  },
  (app) => {
    try {
      const users = app.findRecordsByFilter('users', 'id != ""', '', 0, 0)
      for (let i = 0; i < users.length; i++) {
        const u = users[i]
        const atual = u.get('filial')
        if (!atual || !atual.length) continue
        const lista = []
        for (let j = 0; j < atual.length; j++) {
          const v = String(atual[j])
          lista.push(v === OFICIAL ? APELIDO : v)
        }
        u.set('filial', lista)
        app.save(u)
      }
    } catch (_) {}
  },
)
