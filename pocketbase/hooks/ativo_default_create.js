/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook BEFORE-CREATE compartilhado para garantir `ativo = true` padrão
 * nas coleções-base cobertas quando o registro chegar para criar SEM a flag.
 *
 * Regras:
 * 1. Define `ativo = true` SOMENTE quando o registro chega sem a flag
 *    (lendo o valor cru do campo: null, undefined ou string vazia).
 * 2. NÃO sobrescreve valor explícito: se o payload trouxer `true` ou `false`
 *    explícito, ele é mantido intocado. Jamais usar `getBool`, pois `getBool`
 *    devolve `false` para campo ausente e ativaria um registro deliberadamente `false`.
 * 3. NÃO altera nenhum outro campo.
 * 4. JSVM/PocketBase: toda a lógica vive inline em cada callback (nada de
 *    função/import top-level referenciada dentro de callbacks de hook).
 * 5. Coexiste lado a lado com os hooks existentes de fornecedores
 *    (`fornecedores_origem_default.js` e `fornecedores_perfis_display.js`)
 *    e de plano de contas (`create_n3_receitas_deducoes.js`), sem alterações neles.
 */

// 1. fornecedores
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:fornecedores] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'fornecedores')

// 2. plano_contas_itens
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:plano_contas_itens] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'plano_contas_itens')

// 3. skus
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:skus] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'skus')

// 4. produtos
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:produtos] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'produtos')

// 5. categorias
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:categorias] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'categorias')

// 6. subgrupos
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:subgrupos] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'subgrupos')

// 7. unidades_medida
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:unidades_medida] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'unidades_medida')

// 8. marcas
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:marcas] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'marcas')

// 9. tipos_favorecido
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:tipos_favorecido] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'tipos_favorecido')

// 10. users
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:users] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'users')

// 11. ambientes
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:ambientes] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'ambientes')

// 12. templates
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:templates] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'templates')

// 13. tipos_lancamento
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:tipos_lancamento] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'tipos_lancamento')

// 14. documentos_padrao
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:documentos_padrao] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'documentos_padrao')

// 15. modalidades_pgto
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:modalidades_pgto] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'modalidades_pgto')

// 16. ifood_fin_events
onRecordCreate((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const raw = record.get ? record.get('ativo') : record.ativo
    if (raw === null || raw === undefined || raw === '') {
      record.set('ativo', true)
    }
  } catch (err) {
    console.error('[ativo_default_create:ifood_fin_events] Erro ao aplicar ativo padrão:', err)
  }
  return e.next()
}, 'ifood_fin_events')
