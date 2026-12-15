// Server-side route: POST /backend/v1/plano-contas/enable-recorrencia
// Body: conta_id (string, required), habilitar (boolean, required)

routerAdd('POST', '/backend/v1/plano-contas/enable-recorrencia', (e) => {
  try {
    let body = {}
    try {
      body = e.requestInfo().body || {}
    } catch (_) {
      body = {}
    }

    const contaId = body.conta_id
    const habilitar = body.habilitar

    if (!contaId || typeof contaId !== 'string') {
      return e.json(400, {
        message: 'O campo conta_id é obrigatório e deve ser uma string.',
      })
    }

    if (typeof habilitar !== 'boolean') {
      return e.json(400, {
        message: 'O campo habilitar é obrigatório e deve ser booleano.',
      })
    }

    let conta = null
    try {
      conta = $app.findRecordById('plano_contas_itens', contaId)
    } catch (_) {
      conta = null
    }

    if (!conta) {
      return e.json(404, {
        message: 'Conta não encontrada.',
      })
    }

    if (!conta.get('ativo')) {
      return e.json(400, {
        message: 'Não é possível alterar recorrência de conta inativa.',
      })
    }

    const contaCodigo = conta.get('codigo')
    const nivel = Number(conta.get('nivel') || 0)
    const valorAnteriorConta = Boolean(conta.get('habilita_recorrencia'))

    // BFS para coletar descendentes se nível 1, 2 ou 3
    const idsParaAtualizar = [conta.id]
    const visited = new Set()
    visited.add(conta.id)

    if (nivel >= 1 && nivel <= 3) {
      const queue = [conta.id]

      while (queue.length > 0) {
        const parentId = queue.shift()
        const filhas = $app.findRecordsByFilter(
          'plano_contas_itens',
          'conta_pai = {:parentId}',
          '',
          0,
          0,
          { parentId: parentId },
        )

        for (let i = 0; i < filhas.length; i++) {
          const filha = filhas[i]
          if (!visited.has(filha.id)) {
            visited.add(filha.id)
            idsParaAtualizar.push(filha.id)
            queue.push(filha.id)
          }
        }
      }
    }

    // Atualiza todas as contas coletadas
    let totalUpdated = 0
    const descendentesAfetados = []

    for (let i = 0; i < idsParaAtualizar.length; i++) {
      const idAtual = idsParaAtualizar[i]
      try {
        const r = $app.findRecordById('plano_contas_itens', idAtual)
        if (r) {
          r.set('habilita_recorrencia', habilitar)
          $app.save(r)
          totalUpdated++
          if (idAtual !== conta.id) {
            descendentesAfetados.push(idAtual)
          }
        }
      } catch (saveErr) {
        console.error('[enable_recorrencia] Erro ao atualizar conta ' + idAtual + ':', saveErr)
      }
    }

    // Descobrir usuário autenticado quando disponível
    let userId = ''
    try {
      if (e.auth) {
        userId = e.auth.id || ''
      } else if (e.requestInfo && e.requestInfo().auth) {
        userId = e.requestInfo().auth.id || ''
      }
    } catch (_) {
      userId = ''
    }

    if (!userId) {
      try {
        const adminUser = $app.findFirstRecordByFilter('users', 'ativo = true', '-created')
        if (adminUser) {
          userId = adminUser.id
        }
      } catch (_) {}
    }

    // Gravar 1 linha em snapshot_plano_contas
    try {
      const snapCol = $app.findCollectionByNameOrId('snapshot_plano_contas')
      if (snapCol && userId) {
        const snapRec = new Record(snapCol)
        snapRec.set('conta', conta.id)
        snapRec.set('usuario', userId)
        snapRec.set('acao', 'reativacao')
        snapRec.set('conta_pai_nome', conta.get('conta_pai_nome') || '')
        const cpc = conta.get('conta_pai_codigo')
        if (cpc !== null && cpc !== undefined && cpc !== '') {
          snapRec.set('conta_pai_codigo', Number(cpc))
        }
        snapRec.set('caminho_completo', String(conta.get('chave_nome') || conta.get('nome') || ''))

        const estadoAnterior = {
          campo: 'habilita_recorrencia',
          descricao: 'Mudança da flag de recorrência',
          valor_anterior: valorAnteriorConta,
          habilita_recorrencia: valorAnteriorConta,
        }
        const estadoNovo = {
          campo: 'habilita_recorrencia',
          descricao: 'Mudança da flag de recorrência',
          valor_novo: habilitar,
          habilita_recorrencia: habilitar,
        }

        snapRec.set('estado_anterior', JSON.stringify(estadoAnterior))
        snapRec.set('estado_novo', JSON.stringify(estadoNovo))
        snapRec.set('descendentes_afetados', JSON.stringify(descendentesAfetados))
        snapRec.set('bloqueado', false)
        snapRec.set('motivo_bloqueio', '')

        $app.save(snapRec)
      }
    } catch (snapErr) {
      console.error('[enable_recorrencia] Erro ao gravar snapshot:', snapErr)
    }

    console.log(
      '[enable_recorrencia] conta_codigo=' +
        contaCodigo +
        ' valor_alvo=' +
        habilitar +
        ' contas_atualizadas=' +
        totalUpdated,
    )

    return e.json(200, {
      totalUpdated: totalUpdated,
      message:
        totalUpdated +
        (totalUpdated === 1
          ? ' conta atualizada com sucesso.'
          : ' contas atualizadas com sucesso.'),
    })
  } catch (err) {
    console.error('[enable_recorrencia] Erro inesperado:', err)
    return e.json(500, {
      message: 'Não foi possível alterar a recorrência da conta.',
    })
  }
})
