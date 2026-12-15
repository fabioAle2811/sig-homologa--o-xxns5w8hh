/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook centralizado na coleção `fornecedores` (Create / Update):
 *
 * 1. Deriva o campo `perfis_display` a partir da relação `perfis`
 *    (aponta para a coleção `tipos_favorecido`), gerando uma string separada por
 *    vírgulas em ordem alfabética (ex.: "Cliente, Fornecedor, Funcionario").
 *
 * 2. Espelho de conferentes:
 *    Mantém a coleção `conferentes` sempre coerente com `fornecedores` que tenham
 *    o perfil `Funcionario` (id: sb5ocl0aho8fzno):
 *    - Quando ativo = true e tem perfil Funcionario:
 *      * Se conferente já vinculado via fornecedor_id: atualiza nome e ativo (true).
 *      * Se nenhum conferente vinculado: busca conferente não-vinculado por nome normalizado para vincular.
 *      * Se não encontrar: cria novo conferente com nome, ativo = true e fornecedor_id.
 *    - Quando inativo (ativo = false) ou perde o perfil Funcionario:
 *      * Se existir conferente vinculado a este fornecedor, atualiza seu ativo para false.
 *      * Nunca exclui o conferente.
 */

onRecordCreate(function (e) {
  var FUNCIONARIO_PROFILE_ID = 'sb5ocl0aho8fzno'

  function normalizeName(str) {
    if (!str) return ''
    return String(str)
      .replace(/\s*\([^)]*\)/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ')
  }

  e.next()

  var record = e.record
  if (!record) return

  // 1. Atualizar perfis_display se necessário
  try {
    var rawPerfis = record.get('perfis')
    var perfisIds = []
    if (Array.isArray(rawPerfis)) {
      perfisIds = rawPerfis.filter(function (id) {
        return id && typeof id === 'string'
      })
    } else if (rawPerfis && typeof rawPerfis === 'string') {
      perfisIds = [rawPerfis]
    }

    // CAUSA RAIZ DO DESSINCRONISMO (reparo 0330, 27/10/2026): este hook
    // DERIVA os booleans de `perfis`; com `perfis` vazio ele zerava os três e
    // o cadastro ficava sem perfil para sempre (1.611 casos na base herdada).
    // Agora, quando a relation vem vazia, ela é SINTETIZADA a partir do perfil
    // explícito do cadastro (tipo_favorecido) + booleans de funcionário.
    if (perfisIds.length === 0) {
      var tipoCad = (record.getString('tipo_favorecido') || '').trim()
      var sintetizados = []
      if (tipoCad === 'Cliente' || tipoCad === 'Ambos') sintetizados.push('86le6djs915soox')
      if (tipoCad === 'Fornecedor' || tipoCad === 'Ambos') sintetizados.push('iddoqntk0fg38ka')
      if (record.getBool('isFuncionario')) sintetizados.push('sb5ocl0aho8fzno')
      if (sintetizados.length > 0) {
        perfisIds = sintetizados
        record.set('perfis', sintetizados)
      }
    }

    var perfisNomes = []
    for (var i = 0; i < perfisIds.length; i++) {
      var perfilId = perfisIds[i]
      try {
        var perfilRec = e.app.findRecordById('tipos_favorecido', perfilId)
        if (perfilRec) {
          var nome = (perfilRec.getString('nome') || '').trim()
          if (nome) perfisNomes.push(nome)
        }
      } catch (_) {}
    }

    perfisNomes.sort(function (a, b) {
      return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
    })

    var displayValue = perfisNomes.join(', ')
    var currentDisplay = record.getString('perfis_display') || ''

    // IDs dos perfis conhecidos:
    // iddoqntk0fg38ka = Fornecedor
    // 86le6djs915soox = Cliente
    // sb5ocl0aho8fzno = Funcionario
    var FORNECEDOR_PROFILE_ID = 'iddoqntk0fg38ka'
    var CLIENTE_PROFILE_ID = '86le6djs915soox'

    var derivedIsFornecedor = perfisIds.indexOf(FORNECEDOR_PROFILE_ID) !== -1
    var derivedIsCliente = perfisIds.indexOf(CLIENTE_PROFILE_ID) !== -1
    var derivedIsFuncionario = perfisIds.indexOf(FUNCIONARIO_PROFILE_ID) !== -1

    var currentIsFornecedor = record.getBool('isFornecedor')
    var currentIsCliente = record.getBool('isCliente')
    var currentIsFuncionario = record.getBool('isFuncionario')

    var hasChanges = false

    if (currentDisplay !== displayValue) {
      record.set('perfis_display', displayValue)
      hasChanges = true
    }
    if (currentIsFornecedor !== derivedIsFornecedor) {
      record.set('isFornecedor', derivedIsFornecedor)
      hasChanges = true
    }
    if (currentIsCliente !== derivedIsCliente) {
      record.set('isCliente', derivedIsCliente)
      hasChanges = true
    }
    if (currentIsFuncionario !== derivedIsFuncionario) {
      record.set('isFuncionario', derivedIsFuncionario)
      hasChanges = true
    }

    if (hasChanges) {
      e.app.save(record)
    }
  } catch (errPerfis) {
    console.error(
      '[fornecedores_perfis_display] Erro ao sincronizar perfis_display e booleans:',
      errPerfis,
    )
  }

  // 2. Sincronizar espelho na coleção conferentes
  try {
    if (!e.app.hasTable('conferentes')) return

    var fornecedorId = record.id
    var fornecedorNome = (record.getString('nome') || '').trim()
    var fornecedorAtivo = record.getBool('ativo')

    var rawPerfisFornecedor = record.get('perfis')
    var hasFuncionario = false
    if (Array.isArray(rawPerfisFornecedor)) {
      hasFuncionario = rawPerfisFornecedor.indexOf(FUNCIONARIO_PROFILE_ID) !== -1
    } else if (rawPerfisFornecedor && typeof rawPerfisFornecedor === 'string') {
      hasFuncionario = rawPerfisFornecedor === FUNCIONARIO_PROFILE_ID
    }

    var linkedConferentes = e.app.findRecordsByFilter(
      'conferentes',
      "fornecedor_id = '" + fornecedorId + "'",
      '',
      1,
      0,
    )
    var linkedConferente =
      linkedConferentes && linkedConferentes.length > 0 ? linkedConferentes[0] : null

    if (hasFuncionario && fornecedorAtivo) {
      if (linkedConferente) {
        var needsUpdate = false
        if (linkedConferente.getString('nome') !== fornecedorNome) {
          linkedConferente.set('nome', fornecedorNome)
          needsUpdate = true
        }
        if (linkedConferente.getBool('ativo') !== true) {
          linkedConferente.set('ativo', true)
          needsUpdate = true
        }
        if (needsUpdate) {
          e.app.save(linkedConferente)
        }
      } else {
        var fNorm = normalizeName(fornecedorNome)
        var allConferentes = e.app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
        var matchedUnlinked = null

        for (var cIdx = 0; cIdx < allConferentes.length; cIdx++) {
          var cand = allConferentes[cIdx]
          var candFornId = cand.getString('fornecedor_id') || ''
          if (!candFornId) {
            var candNorm = normalizeName(cand.getString('nome'))
            if (candNorm && candNorm === fNorm) {
              matchedUnlinked = cand
              break
            }
          }
        }

        if (matchedUnlinked) {
          matchedUnlinked.set('fornecedor_id', fornecedorId)
          matchedUnlinked.set('nome', fornecedorNome)
          matchedUnlinked.set('ativo', true)
          e.app.save(matchedUnlinked)
        } else {
          var conferentesCol = e.app.findCollectionByNameOrId('conferentes')
          var novoConferente = new Record(conferentesCol)
          novoConferente.set('nome', fornecedorNome)
          novoConferente.set('ativo', true)
          novoConferente.set('fornecedor_id', fornecedorId)
          e.app.save(novoConferente)
        }
      }
    } else {
      if (linkedConferente && linkedConferente.getBool('ativo') !== false) {
        linkedConferente.set('ativo', false)
        if (fornecedorNome && linkedConferente.getString('nome') !== fornecedorNome) {
          linkedConferente.set('nome', fornecedorNome)
        }
        e.app.save(linkedConferente)
      }
    }
  } catch (errConf) {
    console.error('[fornecedores_perfis_display] Erro ao sincronizar conferentes:', errConf)
  }
}, 'fornecedores')

onRecordUpdate(function (e) {
  var FUNCIONARIO_PROFILE_ID = 'sb5ocl0aho8fzno'

  function normalizeName(str) {
    if (!str) return ''
    return String(str)
      .replace(/\s*\([^)]*\)/g, ' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ')
  }

  e.next()

  var record = e.record
  if (!record) return

  // 1. Atualizar perfis_display se necessário
  try {
    var rawPerfis = record.get('perfis')
    var perfisIds = []
    if (Array.isArray(rawPerfis)) {
      perfisIds = rawPerfis.filter(function (id) {
        return id && typeof id === 'string'
      })
    } else if (rawPerfis && typeof rawPerfis === 'string') {
      perfisIds = [rawPerfis]
    }

    // CAUSA RAIZ DO DESSINCRONISMO (reparo 0330, 27/10/2026): este hook
    // DERIVA os booleans de `perfis`; com `perfis` vazio ele zerava os três e
    // o cadastro ficava sem perfil para sempre. Agora, quando a relation vem
    // vazia, ela é SINTETIZADA a partir do perfil explícito do cadastro
    // (tipo_favorecido) + booleans de funcionário. Vale também quando a edição
    // limpa os perfis sem trocar o tipo.
    if (perfisIds.length === 0) {
      var tipoCad = (record.getString('tipo_favorecido') || '').trim()
      var sintetizados = []
      if (tipoCad === 'Cliente' || tipoCad === 'Ambos') sintetizados.push('86le6djs915soox')
      if (tipoCad === 'Fornecedor' || tipoCad === 'Ambos') sintetizados.push('iddoqntk0fg38ka')
      if (record.getBool('isFuncionario')) sintetizados.push('sb5ocl0aho8fzno')
      if (sintetizados.length > 0) {
        perfisIds = sintetizados
        record.set('perfis', sintetizados)
      }
    }

    var perfisNomes = []
    for (var i = 0; i < perfisIds.length; i++) {
      var perfilId = perfisIds[i]
      try {
        var perfilRec = e.app.findRecordById('tipos_favorecido', perfilId)
        if (perfilRec) {
          var nome = (perfilRec.getString('nome') || '').trim()
          if (nome) perfisNomes.push(nome)
        }
      } catch (_) {}
    }

    perfisNomes.sort(function (a, b) {
      return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
    })

    var displayValue = perfisNomes.join(', ')
    var currentDisplay = record.getString('perfis_display') || ''

    // IDs dos perfis conhecidos:
    // iddoqntk0fg38ka = Fornecedor
    // 86le6djs915soox = Cliente
    // sb5ocl0aho8fzno = Funcionario
    var FORNECEDOR_PROFILE_ID = 'iddoqntk0fg38ka'
    var CLIENTE_PROFILE_ID = '86le6djs915soox'

    var derivedIsFornecedor = perfisIds.indexOf(FORNECEDOR_PROFILE_ID) !== -1
    var derivedIsCliente = perfisIds.indexOf(CLIENTE_PROFILE_ID) !== -1
    var derivedIsFuncionario = perfisIds.indexOf(FUNCIONARIO_PROFILE_ID) !== -1

    var currentIsFornecedor = record.getBool('isFornecedor')
    var currentIsCliente = record.getBool('isCliente')
    var currentIsFuncionario = record.getBool('isFuncionario')

    var hasChanges = false

    if (currentDisplay !== displayValue) {
      record.set('perfis_display', displayValue)
      hasChanges = true
    }
    if (currentIsFornecedor !== derivedIsFornecedor) {
      record.set('isFornecedor', derivedIsFornecedor)
      hasChanges = true
    }
    if (currentIsCliente !== derivedIsCliente) {
      record.set('isCliente', derivedIsCliente)
      hasChanges = true
    }
    if (currentIsFuncionario !== derivedIsFuncionario) {
      record.set('isFuncionario', derivedIsFuncionario)
      hasChanges = true
    }

    if (hasChanges) {
      e.app.save(record)
    }
  } catch (errPerfis) {
    console.error(
      '[fornecedores_perfis_display] Erro ao sincronizar perfis_display e booleans:',
      errPerfis,
    )
  }

  // 2. Sincronizar espelho na coleção conferentes
  try {
    if (!e.app.hasTable('conferentes')) return

    var fornecedorId = record.id
    var fornecedorNome = (record.getString('nome') || '').trim()
    var fornecedorAtivo = record.getBool('ativo')

    var rawPerfisFornecedor = record.get('perfis')
    var hasFuncionario = false
    if (Array.isArray(rawPerfisFornecedor)) {
      hasFuncionario = rawPerfisFornecedor.indexOf(FUNCIONARIO_PROFILE_ID) !== -1
    } else if (rawPerfisFornecedor && typeof rawPerfisFornecedor === 'string') {
      hasFuncionario = rawPerfisFornecedor === FUNCIONARIO_PROFILE_ID
    }

    var linkedConferentes = e.app.findRecordsByFilter(
      'conferentes',
      "fornecedor_id = '" + fornecedorId + "'",
      '',
      1,
      0,
    )
    var linkedConferente =
      linkedConferentes && linkedConferentes.length > 0 ? linkedConferentes[0] : null

    if (hasFuncionario && fornecedorAtivo) {
      if (linkedConferente) {
        var needsUpdate = false
        if (linkedConferente.getString('nome') !== fornecedorNome) {
          linkedConferente.set('nome', fornecedorNome)
          needsUpdate = true
        }
        if (linkedConferente.getBool('ativo') !== true) {
          linkedConferente.set('ativo', true)
          needsUpdate = true
        }
        if (needsUpdate) {
          e.app.save(linkedConferente)
        }
      } else {
        var fNorm = normalizeName(fornecedorNome)
        var allConferentes = e.app.findRecordsByFilter('conferentes', '1=1', '', 0, 0)
        var matchedUnlinked = null

        for (var cIdx = 0; cIdx < allConferentes.length; cIdx++) {
          var cand = allConferentes[cIdx]
          var candFornId = cand.getString('fornecedor_id') || ''
          if (!candFornId) {
            var candNorm = normalizeName(cand.getString('nome'))
            if (candNorm && candNorm === fNorm) {
              matchedUnlinked = cand
              break
            }
          }
        }

        if (matchedUnlinked) {
          matchedUnlinked.set('fornecedor_id', fornecedorId)
          matchedUnlinked.set('nome', fornecedorNome)
          matchedUnlinked.set('ativo', true)
          e.app.save(matchedUnlinked)
        } else {
          var conferentesCol = e.app.findCollectionByNameOrId('conferentes')
          var novoConferente = new Record(conferentesCol)
          novoConferente.set('nome', fornecedorNome)
          novoConferente.set('ativo', true)
          novoConferente.set('fornecedor_id', fornecedorId)
          e.app.save(novoConferente)
        }
      }
    } else {
      if (linkedConferente && linkedConferente.getBool('ativo') !== false) {
        linkedConferente.set('ativo', false)
        if (fornecedorNome && linkedConferente.getString('nome') !== fornecedorNome) {
          linkedConferente.set('nome', fornecedorNome)
        }
        e.app.save(linkedConferente)
      }
    }
  } catch (errConf) {
    console.error('[fornecedores_perfis_display] Erro ao sincronizar conferentes:', errConf)
  }
}, 'fornecedores')
