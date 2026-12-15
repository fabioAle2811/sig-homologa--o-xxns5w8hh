// 1733000024_lancamentos_hora_venda
//
// Campo `hora_venda` (texto HH:MM) na coleção lancamentos.
//
// MOTIVO (Fábio, 13/12/2026): a chave de negócio da venda do Mogo é
//   dia + filial + numero_pedido + hora + modalidade
// e ela é ÚNICA — medido: 43.432 chaves para 43.432 linhas na coleção `vendas`,
// zero repetição. Sem a hora no lançamento não existe como o consolidador fazer
// UPSERT: ele procura a linha para atualizar e não encontra, então CRIA outra —
// e o registro antigo é inativado. Foi assim que nasceram os cadáveres de PIX.
//
// `modalidade` já existe na coleção (text). Falta só a hora.
//
// Idempotente: rodar 2x não muda nada (só cria o campo se não existir).
// Reversível: o down remove o campo.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col) {
      throw new Error('Coleção lancamentos não existe.')
    }

    // idempotência: se o campo já existe, não faz nada
    let jaExiste = false
    try {
      jaExiste = col.fields.getByName('hora_venda') ? true : false
    } catch (_) {
      jaExiste = false
    }
    if (jaExiste) {
      console.log('[1733000024] campo hora_venda já existe — nada a fazer')
      return
    }

    col.fields.add(
      new TextField({
        name: 'hora_venda',
        required: false,
        max: 5,
        presentable: false,
      }),
    )

    app.save(col)
    console.log('[1733000024] campo hora_venda criado em lancamentos')
  },
  (app) => {
    // down: remove o campo
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (!col) return
      let existe = false
      try {
        existe = col.fields.getByName('hora_venda') ? true : false
      } catch (_) {
        existe = false
      }
      if (!existe) return
      col.fields.removeByName('hora_venda')
      app.save(col)
      console.log('[1733000024 down] campo hora_venda removido')
    } catch (err) {
      console.log('[1733000024 down] erro: ' + String(err))
    }
  },
)
