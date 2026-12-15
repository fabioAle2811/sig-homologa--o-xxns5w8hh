/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook BEFORE-CREATE na coleção "fornecedores" (onRecordCreate / onRecordCreateRequest):
 *
 * Garante que todo novo cadastro de favorecido que nasça sem o campo
 * `origem_cadastro` preenchido receba automaticamente o valor 'manual'.
 *
 * Se `origem_cadastro` já vier preenchido (ex.: 'sistema' carimbado por hooks
 * automáticos de NF-e, vendas ou consolidação), o valor original é preservado.
 *
 * O hook nunca rejeita uma criação (fail-safe).
 */

onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const rawOrigem =
      (record.getString
        ? record.getString('origem_cadastro')
        : record.get
          ? record.get('origem_cadastro')
          : record.origem_cadastro) || ''

    if (!rawOrigem || String(rawOrigem).trim() === '') {
      record.set('origem_cadastro', 'manual')
    }
  } catch (err) {
    console.error('[fornecedores_origem_default] Erro ao atribuir origem_cadastro padrão:', err)
  }

  return e.next()
}, 'fornecedores')
