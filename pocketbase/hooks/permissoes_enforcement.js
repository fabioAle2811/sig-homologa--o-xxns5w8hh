// pocketbase/hooks/permissoes_enforcement.js
//
// Hook de segurança no servidor para aplicação estrita de permissões por módulo
// e validação do campo filial na criação de lançamentos.
//
// Mapeamento de coleções por módulo:
// - financeiro: lancamentos, compromissos, contas_pagamento, formas_pgto
// - administracao_central: plano_contas_itens, tipo_documento_conta, empresas
// - estoque: skus, produtos, produto_insumos, contagens, contagem_itens, depara_itens,
//            ambientes, templates, template_itens, grupos, categorias, subgrupos,
//            marcas, unidades_medida, fornecedores
//
// Coleções de sistema NÃO interceptadas:
// pdf_import_jobs, favorecidos_aprendidos, modelos_importacao, import_erros
//
// Eventos interceptados: onRecordCreateRequest, onRecordUpdateRequest, onRecordDeleteRequest.
//
// Restrição JSVM Goja:
// - Toda a lógica vive dentro do escopo de cada callback registrado.
// - Nenhuma variável ou função auxiliar definida no nível superior pode ser referenciada
//   dentro dos callbacks de evento (evita armadilhas de escopo do JSVM).

// =============================================================================
// 1. MÓDULO FINANCEIRO
// =============================================================================
var financeiroCollections = [
  'lancamentos',
  'compromissos',
  'contas_pagamento',
  'formas_pgto',
  'documentos_padrao',
  'cargos',
  'movimentos_extrato',
]

for (var i = 0; i < financeiroCollections.length; i++) {
  ;(function (colName) {
    onRecordCreateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'financeiro'
      var moduloLabel = 'Financeiro'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para criar registros no módulo ' + moduloLabel + '.',
        )
      }

      // Validação de filial exclusiva para lancamentos em create
      var targetColName = (e.collection && e.collection.name) || ''
      if (targetColName === 'lancamentos') {
        var rawFilial = e.record.get('filial')
        var filialLancamento = typeof rawFilial === 'string' ? rawFilial.trim() : ''

        var userFiliais = []
        var rawUserFilial = authRecord.get('filial')
        if (Array.isArray(rawUserFilial)) {
          for (var fIdx = 0; fIdx < rawUserFilial.length; fIdx++) {
            var fVal = rawUserFilial[fIdx]
            if (typeof fVal === 'string' && fVal.trim() !== '') {
              userFiliais.push(fVal.trim())
            }
          }
        } else if (typeof rawUserFilial === 'string' && rawUserFilial.trim() !== '') {
          var trimmedF = rawUserFilial.trim()
          if (trimmedF.charAt(0) === '[' && trimmedF.charAt(trimmedF.length - 1) === ']') {
            try {
              var parsedF = JSON.parse(trimmedF)
              if (Array.isArray(parsedF)) {
                for (var pIdx = 0; pIdx < parsedF.length; pIdx++) {
                  if (typeof parsedF[pIdx] === 'string' && parsedF[pIdx].trim() !== '') {
                    userFiliais.push(parsedF[pIdx].trim())
                  }
                }
              } else {
                userFiliais.push(trimmedF)
              }
            } catch (_) {
              userFiliais.push(trimmedF)
            }
          } else {
            userFiliais.push(trimmedF)
          }
        }

        // users.filial guarda NOMES (select: Santo Disco | Spazio | BSide), mas lancamentos.filial
        // é relation → filiais (ID). Resolve cada nome para o ID real da coleção filiais.
        // Valores que já são ID continuam aceitos (compatibilidade).
        var userFilialIds = []
        for (var uIdx = 0; uIdx < userFiliais.length; uIdx++) {
          var uVal = userFiliais[uIdx]
          var resolvedId = ''
          try {
            resolvedId = $app.findRecordById('filiais', uVal).id
          } catch (_) {
            try {
              resolvedId = $app.findFirstRecordByData('filiais', 'nome', uVal).id
            } catch (_2) {
              resolvedId = ''
            }
          }
          if (!resolvedId && uVal === 'Spazio') {
            // "Spazio" é o nome usado no cadastro do usuário; a filial se chama "Spazio Santo Disco"
            try {
              var spazioRecs = $app.findRecordsByFilter('filiais', "nome ~ 'Spazio'", '', 1, 0)
              if (spazioRecs && spazioRecs.length > 0) {
                resolvedId = spazioRecs[0].id
              }
            } catch (_3) {
              resolvedId = ''
            }
          }
          if (resolvedId) {
            userFilialIds.push(resolvedId)
          } else {
            console.log('[permissoes_filial] nome de filial do usuário sem cadastro: ' + uVal)
          }
        }

        var filialPermitida =
          !!filialLancamento &&
          (userFilialIds.indexOf(filialLancamento) !== -1 ||
            userFiliais.indexOf(filialLancamento) !== -1)

        if (!filialPermitida) {
          console.log(
            '[permissoes_filial] bloqueado user=' +
              authRecord.id +
              ' filial_lancamento=' +
              filialLancamento +
              ' filiais_usuario=' +
              userFilialIds.join(','),
          )
          throw new BadRequestError('Você não pode lançar para esta filial.')
        }
      }

      return e.next()
    }, colName)

    onRecordUpdateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'financeiro'
      var moduloLabel = 'Financeiro'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para editar registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)

    onRecordDeleteRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'financeiro'
      var moduloLabel = 'Financeiro'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel !== 'admin') {
        throw new BadRequestError(
          'Você não tem permissão para excluir registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)
  })(financeiroCollections[i])
}

// =============================================================================
// 2. MÓDULO ADMINISTRAÇÃO CENTRAL
// =============================================================================
var administracaoCollections = ['plano_contas_itens', 'tipo_documento_conta', 'empresas']

for (var j = 0; j < administracaoCollections.length; j++) {
  ;(function (colName) {
    onRecordCreateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'administracao_central'
      var moduloLabel = 'Administração Central'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para criar registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)

    onRecordUpdateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'administracao_central'
      var moduloLabel = 'Administração Central'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para editar registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)

    onRecordDeleteRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'administracao_central'
      var moduloLabel = 'Administração Central'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'edicao'
        } else if (userRole === 'Estoque') {
          nivel = 'sem_acesso'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel !== 'admin') {
        throw new BadRequestError(
          'Você não tem permissão para excluir registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)
  })(administracaoCollections[j])
}

// =============================================================================
// 3. MÓDULO ESTOQUE
// =============================================================================
var estoqueCollections = [
  'skus',
  'produtos',
  'produto_insumos',
  'contagens',
  'contagem_itens',
  'depara_itens',
  'ambientes',
  'templates',
  'template_itens',
  'grupos',
  'categorias',
  'subgrupos',
  'marcas',
  'unidades_medida',
  'fornecedores',
]

for (var k = 0; k < estoqueCollections.length; k++) {
  ;(function (colName) {
    onRecordCreateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'estoque'
      var moduloLabel = 'Estoque'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'consulta'
        } else if (userRole === 'Estoque') {
          nivel = 'consulta'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para criar registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)

    onRecordUpdateRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'estoque'
      var moduloLabel = 'Estoque'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'consulta'
        } else if (userRole === 'Estoque') {
          nivel = 'consulta'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel === 'sem_acesso' || nivel === 'consulta') {
        throw new BadRequestError(
          'Você não tem permissão para editar registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)

    onRecordDeleteRequest((e) => {
      var authRecord = e.auth
      if (!authRecord) {
        throw new BadRequestError('Não autorizado. Faça login para continuar.')
      }

      var userRole = (authRecord.getString('role') || '').trim()
      if (userRole === 'Admin') {
        return e.next()
      }

      var modulo = 'estoque'
      var moduloLabel = 'Estoque'

      var userId = authRecord.id
      var nivel = ''
      try {
        var permRecord = $app.findFirstRecordByData('permissoes', 'user', userId, 'modulo', modulo)
        if (permRecord) {
          nivel = (permRecord.getString('nivel') || '').trim()
        }
      } catch (_) {
        nivel = ''
      }

      if (!nivel) {
        if (userRole === 'Gestor') {
          nivel = 'consulta'
        } else if (userRole === 'Estoque') {
          nivel = 'consulta'
        } else {
          nivel = 'sem_acesso'
        }
      }

      if (nivel !== 'admin') {
        throw new BadRequestError(
          'Você não tem permissão para excluir registros no módulo ' + moduloLabel + '.',
        )
      }

      return e.next()
    }, colName)
  })(estoqueCollections[k])
}
