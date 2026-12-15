/// <reference path="../types.d.ts" />

/**
 * Hook BEFORE UPDATE em plano_contas_itens:
 * - Detecta mudança no campo 'ativo'. Se não mudou, retorna sem tocar nada.
 * - Se ativo mudou de true para false (desativação):
 *     1. Conta itens ativos apontando para esta conta via (origem_tipo, origem_id),
 *        considerando tanto skus quanto produtos onde ativo é true.
 *     2. Se contagem > 0: throw BadRequestError("Não é possível desativar: existem itens ativos vinculados a esta conta")
 *     3. Se permitida: calcula descendentes afetados por cascata (BFS),
 *        grava snapshot em snapshot_plano_contas com estado anterior, estado novo, usuário do auth,
 *        conta_pai_nome/codigo anteriores, caminho_completo e itens vinculados.
 * - Se ativo mudou de false para true (reativação):
 *     1. Calcula descendentes afetados por cascata (BFS).
 *     2. Grava snapshot em snapshot_plano_contas.
 * - Loga exatamente uma linha com prefixo 'snack_code_ativo' contendo:
 *     código da conta, ação, id do usuário e se o snapshot foi gravado.
 * - NÃO modifica nenhum outro campo da conta.
 * - Todo o hook envelopado em try/catch, pure JavaScript sem top-level globals.
 */

onRecordUpdate((e) => {
  try {
    const rec = e.record
    if (!rec) {
      return e.next()
    }

    let colName = ''
    try {
      colName = (rec.collection && rec.collection().name) || ''
    } catch (_) {
      colName = ''
    }
    if (colName && colName !== 'plano_contas_itens') {
      return e.next()
    }

    const ativoNovo = rec.getBool('ativo')

    let originalRec = null
    let ativoAntigo = null

    try {
      if (typeof rec.original === 'function') {
        originalRec = rec.original()
      }
    } catch (_) {
      originalRec = null
    }

    if (!originalRec && rec.id) {
      try {
        originalRec = $app.findRecordById('plano_contas_itens', rec.id)
      } catch (_) {
        originalRec = null
      }
    }

    if (originalRec) {
      try {
        ativoAntigo = originalRec.getBool('ativo')
      } catch (_) {
        ativoAntigo = null
      }
    }

    // Se ativo não mudou ou não foi possível comparar, encerra sem tocar nada
    if (ativoAntigo === null || ativoAntigo === ativoNovo) {
      return e.next()
    }

    const isDesativacao = ativoAntigo === true && ativoNovo === false
    const isReativacao = ativoAntigo === false && ativoNovo === true

    if (!isDesativacao && !isReativacao) {
      return e.next()
    }

    const acao = isDesativacao ? 'desativacao' : 'reativacao'
    const contaId = rec.id || ''
    const contaCodigo = Number(
      rec.get('codigo') || (originalRec ? originalRec.get('codigo') : 0) || 0,
    )

    // Identificar usuário autenticado a partir do evento
    let userId = ''
    try {
      const reqInfo = typeof e.requestInfo === 'function' ? e.requestInfo() : null
      if (reqInfo && reqInfo.auth && reqInfo.auth.id) {
        userId = reqInfo.auth.id
      }
    } catch (_) {}

    if (!userId) {
      try {
        const httpCtx = e.httpContext
        const authRec = (httpCtx && httpCtx.get && httpCtx.get('authRecord')) || e.auth || null
        if (authRec && authRec.id) {
          userId = authRec.id
        }
      } catch (_) {}
    }

    // Se ainda vazio (ex: script/cron), faz fallback para o primeiro admin ativo de users
    if (!userId) {
      try {
        const adminUsers = $app.findRecordsByFilter(
          'users',
          "(role = 'Admin' || role = 'admin') && ativo = true",
          'created',
          1,
          0,
        )
        if (adminUsers && adminUsers.length > 0 && adminUsers[0].id) {
          userId = adminUsers[0].id
        }
      } catch (_) {}
    }

    // Coleta dos itens vinculados da conta (via origem_tipo e origem_id)
    const origemTipo = String(
      (originalRec ? originalRec.getString('origem_tipo') : '') ||
        rec.getString('origem_tipo') ||
        '',
    ).trim()
    const origemId = String(
      (originalRec ? originalRec.getString('origem_id') : '') || rec.getString('origem_id') || '',
    ).trim()

    const itensVinculados = []
    let ativosVinculadosCount = 0

    // CORRIGIDO EM 19/11/2026 (Fábio, caso 4030475 Canudos).
    //
    // O ITEM DA PRÓPRIA CONTA NÃO BLOQUEIA A DESATIVAÇÃO.
    //
    // Antes, qualquer item ATIVO em `origem_id` contava como "item vinculado"
    // e barrava: desativar uma conta de insumo recém-criada respondia
    // "existem itens ativos vinculados a esta conta" — mesmo a conta não tendo
    // filho nenhum e o "vinculado" sendo o SEU PRÓPRIO item, criado junto com
    // ela pelo B4 do tronco. Resultado: toda conta de insumo nascia impossível
    // de desativar.
    //
    // Ele continua entrando em `itensVinculados` (vai para o snapshot), mas
    // NÃO soma em `ativosVinculadosCount`: bloqueio é para item de OUTRA conta,
    // não para o item que a conta representa.
    if (origemId) {
      if (origemTipo === 'insumo') {
        try {
          const skuRec = $app.findRecordById('skus', origemId)
          if (skuRec) {
            const isAtivo = skuRec.getBool('ativo')
            itensVinculados.push({
              tipo: 'insumo',
              id: skuRec.id,
              codigo: skuRec.get('codigo'),
              nome: skuRec.getString('item'),
              ativo: isAtivo,
              estoque_atual: skuRec.get('estoque_atual'),
              conta_estoque: skuRec.getBool('conta_estoque'),
              ehItemDaConta: true,
            })
            // NÃO soma em ativosVinculadosCount — é o item da própria conta.
          }
        } catch (_) {}
      } else if (origemTipo === 'produto') {
        try {
          const prodRec = $app.findRecordById('produtos', origemId)
          if (prodRec) {
            const isAtivo = prodRec.getBool('ativo')
            itensVinculados.push({
              tipo: 'produto',
              id: prodRec.id,
              codigo: prodRec.get('codigo'),
              nome: prodRec.getString('nome'),
              ativo: isAtivo,
              estoque_atual: prodRec.get('estoque_atual'),
              conta_estoque: prodRec.getBool('conta_estoque'),
              ehItemDaConta: true,
            })
            // NÃO soma em ativosVinculadosCount — é o item da própria conta.
          }
        } catch (_) {}
      }
    }

    // Também verifica se há skus ativos apontando para esta conta via plano_conta_pai
    // ou produtos ativos apontando via plano_conta_pai
    if (contaId) {
      try {
        const skusPai = $app.findRecordsByFilter(
          'skus',
          'plano_conta_pai = {:contaId} && ativo = true',
          '',
          0,
          0,
          { contaId: contaId },
        )
        if (skusPai && skusPai.length > 0) {
          for (let sp = 0; sp < skusPai.length; sp++) {
            const sItem = skusPai[sp]
            const sId = sItem.id
            let jaExiste = false
            for (let iv = 0; iv < itensVinculados.length; iv++) {
              if (itensVinculados[iv].id === sId) {
                jaExiste = true
                break
              }
            }
            if (!jaExiste) {
              itensVinculados.push({
                tipo: 'insumo',
                id: sId,
                codigo: sItem.get('codigo'),
                nome: sItem.getString('item'),
                ativo: true,
                estoque_atual: sItem.get('estoque_atual'),
                conta_estoque: sItem.getBool('conta_estoque'),
              })
              ativosVinculadosCount++
            }
          }
        }
      } catch (_) {}

      try {
        const prodsPai = $app.findRecordsByFilter(
          'produtos',
          'plano_conta_pai = {:contaId} && ativo = true',
          '',
          0,
          0,
          { contaId: contaId },
        )
        if (prodsPai && prodsPai.length > 0) {
          for (let pp = 0; pp < prodsPai.length; pp++) {
            const pItem = prodsPai[pp]
            const pId = pItem.id
            let jaExiste = false
            for (let iv2 = 0; iv2 < itensVinculados.length; iv2++) {
              if (itensVinculados[iv2].id === pId) {
                jaExiste = true
                break
              }
            }
            if (!jaExiste) {
              itensVinculados.push({
                tipo: 'produto',
                id: pId,
                codigo: pItem.get('codigo'),
                nome: pItem.getString('nome'),
                ativo: true,
                estoque_atual: pItem.get('estoque_atual'),
                conta_estoque: pItem.getBool('conta_estoque'),
              })
              ativosVinculadosCount++
            }
          }
        }
      } catch (_) {}
    }

    // Se for desativação e houver itens ativos vinculados, BLOQUEIA
    if (isDesativacao && ativosVinculadosCount > 0) {
      console.log(
        '[snack_code_ativo] conta_codigo=' +
          contaCodigo +
          ' acao=desativacao usuario=' +
          userId +
          ' snapshot_gravado=false motivo=itens_ativos_vinculados_count_' +
          ativosVinculadosCount,
      )
      throw new BadRequestError(
        'Não é possível desativar: existem itens ativos vinculados a esta conta',
      )
    }

    // BFS para computar a lista de descendentes afetados pela cascata
    const descendentesAfetados = []
    if (contaId) {
      const visitedIds = {}
      visitedIds[contaId] = true
      const queue = [contaId]

      while (queue.length > 0) {
        const currentParentId = queue.shift()
        let children = []
        try {
          children = $app.findRecordsByFilter(
            'plano_contas_itens',
            'conta_pai = {:parentId}',
            'codigo',
            0,
            0,
            { parentId: currentParentId },
          )
        } catch (_) {
          children = []
        }

        if (children && children.length > 0) {
          for (let i = 0; i < children.length; i++) {
            const child = children[i]
            if (!child) continue
            const childId = child.id || ''
            if (!childId || visitedIds[childId]) continue

            visitedIds[childId] = true
            descendentesAfetados.push({
              id: childId,
              codigo: child.get('codigo'),
              nome: child.getString('nome'),
              nivel: child.get('nivel'),
              ativo_anterior: child.getBool('ativo'),
              ativo_novo: ativoNovo,
              origem_tipo: child.getString('origem_tipo'),
              origem_id: child.getString('origem_id'),
            })
            queue.push(childId)
          }
        }
      }
    }

    // Construção do caminho_completo subindo a cadeia de pais
    const pathSegments = [originalRec ? originalRec.getString('nome') : rec.getString('nome')]
    const visitedAncestors = {}
    if (contaId) {
      visitedAncestors[contaId] = true
    }

    let cursorPaiId = originalRec ? originalRec.getString('conta_pai') : rec.getString('conta_pai')
    let steps = 0
    const maxSteps = 20

    while (cursorPaiId && !visitedAncestors[cursorPaiId] && steps < maxSteps) {
      steps++
      visitedAncestors[cursorPaiId] = true
      try {
        const parentRec = $app.findRecordById('plano_contas_itens', cursorPaiId)
        if (parentRec) {
          pathSegments.unshift(parentRec.getString('nome'))
          cursorPaiId = parentRec.getString('conta_pai')
        } else {
          cursorPaiId = ''
        }
      } catch (_) {
        cursorPaiId = ''
      }
    }

    const caminhoCompleto = pathSegments.join(' > ')

    const contaPaiNome = originalRec
      ? originalRec.getString('conta_pai_nome')
      : rec.getString('conta_pai_nome')
    const contaPaiCodigo = originalRec
      ? originalRec.get('conta_pai_codigo')
      : rec.get('conta_pai_codigo')

    // Helper para converter Record para plain object
    const recordToPlain = function (r) {
      if (!r) return {}
      const res = {}
      const fieldNames = [
        'id',
        'codigo',
        'nome',
        'chave_contabil',
        'chave_nome',
        'nivel',
        'natureza',
        'grupo',
        'tipo',
        'conta_pai',
        'conta_pai_codigo',
        'conta_pai_nome',
        'ordem',
        'ativo',
        'origem_tipo',
        'origem_id',
        'habilita_compromissos',
        'unidade_padrao',
        'comportamento_item',
        'comportamento_detalhe',
        'created',
        'updated',
      ]
      for (let f = 0; f < fieldNames.length; f++) {
        const fn = fieldNames[f]
        try {
          res[fn] = r.get(fn)
        } catch (_) {}
      }
      return res
    }

    const estadoAnterior = recordToPlain(originalRec || rec)
    estadoAnterior.ativo = ativoAntigo

    const estadoNovo = recordToPlain(rec)
    estadoNovo.ativo = ativoNovo

    // Grava registro em snapshot_plano_contas
    let snapshotGravado = false
    try {
      const snapCol = $app.findCollectionByNameOrId('snapshot_plano_contas')
      if (snapCol) {
        const snapRec = new Record(snapCol)
        snapRec.set('conta', contaId)
        snapRec.set('usuario', userId)
        snapRec.set('acao', acao)
        snapRec.set('conta_pai_nome', contaPaiNome || '')
        if (contaPaiCodigo !== null && contaPaiCodigo !== undefined && contaPaiCodigo !== '') {
          snapRec.set('conta_pai_codigo', Number(contaPaiCodigo))
        }
        snapRec.set('caminho_completo', caminhoCompleto)
        snapRec.set('estado_anterior', JSON.stringify(estadoAnterior))
        snapRec.set('estado_novo', JSON.stringify(estadoNovo))
        snapRec.set('descendentes_afetados', JSON.stringify(descendentesAfetados))
        snapRec.set('itens_vinculados', JSON.stringify(itensVinculados))
        snapRec.set('bloqueado', false)
        snapRec.set('motivo_bloqueio', '')

        $app.save(snapRec)
        snapshotGravado = true
      }
    } catch (snapErr) {
      console.error('[snack_code_ativo] falha ao gravar snapshot_plano_contas:', snapErr)
    }

    console.log(
      '[snack_code_ativo] conta_codigo=' +
        contaCodigo +
        ' acao=' +
        acao +
        ' usuario=' +
        userId +
        ' snapshot_gravado=' +
        snapshotGravado,
    )
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[snack_code_ativo unexpected error]', err)
    throw err
  }

  return e.next()
}, 'plano_contas_itens')
