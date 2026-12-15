// Server-side route: POST /backend/v1/unificar-cliente
// Unificação de cadastros duplicados de clientes com remapeamento de lançamentos e criação de alias

routerAdd('POST', '/backend/v1/unificar-cliente', (e) => {
  if (!e.auth) {
    return e.json(401, { error: 'Não autorizado' })
  }

  function normalizaNome(s) {
    let out = String(s || '').normalize('NFKD')
    out = out.replace(/[\u0300-\u036f]/g, '')
    out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
    out = out.replace(/\s+/g, ' ').trim()
    return out
  }

  try {
    const info = e.requestInfo()
    const body = info && info.body ? info.body : {}
    const duplicadoId = String(body.duplicado_id || '').trim()
    const canonicoId = String(body.canonico_id || '').trim()
    const filial = String(body.filial || '').trim() // opcional

    let filialIdResolvido = filial
    if (filial) {
      try {
        const recById = $app.findFirstRecordByFilter('filiais', 'id = {:id}', { id: filial })
        if (recById) {
          filialIdResolvido = recById.id
        } else {
          let fRec = null
          try {
            fRec = $app.findFirstRecordByFilter('filiais', 'nome = {:n}', { n: filial })
          } catch (_) {}
          if (!fRec) {
            try {
              fRec = $app.findFirstRecordByFilter('filiais', 'nome ~ {:n}', { n: filial })
            } catch (_) {}
          }
          if (fRec) filialIdResolvido = fRec.id
        }
      } catch (_) {}
    }

    if (!duplicadoId || !canonicoId) {
      return e.json(400, { error: 'duplicado_id e canonico_id são obrigatórios' })
    }

    if (duplicadoId === canonicoId) {
      return e.json(400, { error: 'O cadastro duplicado e o canônico não podem ser o mesmo' })
    }

    // 1. Carregar ambos os fornecedores
    const duplicado = $app.findRecordById('fornecedores', duplicadoId)
    const canonico = $app.findRecordById('fornecedores', canonicoId)

    if (!duplicado || !canonico) {
      return e.json(404, { error: 'Cadastro duplicado ou canônico não encontrado' })
    }

    const nomeDuplicado = String(duplicado.get('nome') || '').trim()
    const nomeCanonico = String(canonico.get('nome') || '').trim()

    let lancamentosRemapeados = 0
    let aliasesCriados = 0

    // 2. Transação atômica para garantir consistência
    $app.runInTransaction((txApp) => {
      // (a) Remapear TODOS os lancamentos.favorecido apontando para o duplicado -> canonico
      // Paginação em lotes de 500 até a página voltar vazia ou menor que o tamanho da página
      const pageSize = 500
      let page = 0
      while (true) {
        const lancamentos = txApp.findRecordsByFilter(
          'lancamentos',
          'favorecido = {:dupId}',
          '',
          pageSize,
          page * pageSize,
          { dupId: duplicadoId },
        )

        if (!lancamentos || lancamentos.length === 0) {
          break
        }

        for (let i = 0; i < lancamentos.length; i++) {
          const l = lancamentos[i]
          l.set('favorecido', canonicoId)
          txApp.save(l)
          lancamentosRemapeados++
        }

        if (lancamentos.length < pageSize) {
          break
        }

        page++
      }

      // (b) Criar alias para o nome do duplicado (se tiver texto válido)
      if (nomeDuplicado) {
        const aliasNorm = normalizaNome(nomeDuplicado)
        if (aliasNorm) {
          // Verificar se já existe alias com esse alias_norm apontando para o canônico
          const existentes = txApp.findRecordsByFilter(
            'clientes_alias',
            'alias_norm = {:an} && favorecido = {:canId}',
            '',
            1,
            0,
            { an: aliasNorm, canId: canonicoId },
          )

          if (existentes.length === 0) {
            const colAlias = txApp.findCollectionByNameOrId('clientes_alias')
            const novoAlias = new Record(colAlias)
            novoAlias.set('alias', nomeDuplicado)
            novoAlias.set('alias_norm', aliasNorm)
            novoAlias.set('favorecido', canonicoId)
            if (filialIdResolvido) {
              novoAlias.set('filial', filialIdResolvido)
            }
            novoAlias.set('origem', 'unificacao-manual')
            novoAlias.set('ativo', true)
            txApp.save(novoAlias)
            aliasesCriados++
          } else {
            // Se já existia mas estava inativo, ativa
            const ex = existentes[0]
            if (ex.get('ativo') !== true) {
              ex.set('ativo', true)
              txApp.save(ex)
            }
          }
        }
      }

      // Também remapear quaisquer aliases que por ventura apontavam para o duplicado
      const aliasesDoDuplicado = txApp.findRecordsByFilter(
        'clientes_alias',
        'favorecido = {:dupId}',
        '',
        500,
        0,
        { dupId: duplicadoId },
      )
      for (let k = 0; k < aliasesDoDuplicado.length; k++) {
        const al = aliasesDoDuplicado[k]
        al.set('favorecido', canonicoId)
        txApp.save(al)
      }

      // (c) Marcar o duplicado ativo = false (NUNCA excluir — histórico)
      duplicado.set('ativo', false)
      const obsAtual = String(duplicado.get('observacao') || '')
      const tagUnif = 'unificado_em:' + canonicoId + ' (' + nomeCanonico + ')'
      if (obsAtual.indexOf('unificado_em:') === -1) {
        duplicado.set('observacao', (obsAtual ? obsAtual + ' | ' : '') + tagUnif)
      }
      txApp.save(duplicado)
    })

    return e.json(200, {
      success: true,
      duplicado_id: duplicadoId,
      duplicado_nome: nomeDuplicado,
      canonico_id: canonicoId,
      canonico_nome: nomeCanonico,
      lancamentos_remapeados: lancamentosRemapeados,
      aliases_criados: aliasesCriados,
    })
  } catch (err) {
    console.error('[unificar-cliente] Erro:', err)
    return e.json(500, { error: 'Falha ao unificar cliente: ' + String(err) })
  }
})
