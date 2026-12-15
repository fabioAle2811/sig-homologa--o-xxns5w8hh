// Migration: campo `conferido` em lancamentos.
//
// ============================ POR QUE EXISTE (14/12/2026) ====================
// `editado` tinha dois significados brigando:
//
//   1. "alguém ALTEROU este registro depois de criado" (hook editado_guard)
//   2. "este registro veio de um rascunho de NF-e que eu abri e conferi"
//      (o form de lote marcava `editado: true` em todo registro que recriava)
//
// O (2) era FALSO por construção: ao salvar um lote o form APAGA os registros
// antigos e CRIA novos. Marcar `editado` no que acabou de nascer mentia — e foi
// a origem dos lançamentos que bloqueavam a re-consolidação do dia
// (vendas_consolidar abortava o dia inteiro ao encontrar `editado=true`).
//
// `conferido` assume o significado (2), que é LEGÍTIMO e que o dono usa: o badge
// azul "Editado" na lista de Pendentes existe para ele não se perder entre
// centenas de itens depois de conferir um rascunho.
//
// Idempotente: não recria o campo se já existir, e não toca em nenhum registro.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col) {
      throw new Error('migration conferido: coleção lancamentos não encontrada')
    }

    // Idempotente: rodar duas vezes não muda nada.
    const existente = col.fields.getByName('conferido')
    if (existente) return

    col.fields.add(new BoolField({ name: 'conferido' }))
    app.save(col)
  },
  (app) => {
    // Reversão: remove o campo (nenhum outro código depende dele além do badge).
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (!col) return
      const campo = col.fields.getByName('conferido')
      if (!campo) return
      col.fields.removeByName('conferido')
      app.save(col)
    } catch (_) {
      // Reversão silenciosa: o campo pode já não existir.
    }
  },
)
