/// <reference path="../types.d.ts" />

/**
 * Hook de desativação e reativação em cascata para toda a subárvore em plano_contas_itens.
 *
 * Quando um registro de plano_contas_itens tem seu campo 'ativo' alterado:
 * 1. transição true -> false (desativação):
 *    - Percorre recursivamente toda a subárvore descendente (conta_pai = registro.id em todos os níveis)
 *    - Desativa todos os descendentes (ativo = false), incluindo contas manuais e espelho
 *    - Nenhum registro é excluído
 *    - O registro pai não é desativado além da alteração original
 *
 * 2. transição false -> true (reativação):
 *    - Percorre recursivamente a mesma subárvore descendente
 *    - Reativa todos os descendentes (ativo = true) para que o ramo retorne junto de forma simétrica
 *    - Somente descendentes da conta reativada são tocados
 *    - Nenhum registro é excluído
 *
 * Restrições e Segurança (PocketBase JSVM / Goja):
 * - Toda a lógica e funções auxiliares ficam estritamente no escopo do callback
 * - Nenhuma variável ou função no escopo de módulo/top-level
 * - Tratamento defensivo por descendente com try/catch para que erro em um nó não interrompa os demais
 * - Prevenção contra ciclos/loops com conjunto de IDs visitados
 */

onRecordAfterUpdateSuccess((e) => {
  e.next() // after-success: precisa avançar a cadeia, senão o handler nem roda
  try {
    const record = e.record
    if (!record) {
      return
    }

    const ativoAtual = record.getBool('ativo')

    // Obter estado anterior antes da atualização
    let eraAtivo = null
    try {
      const originalRecord = record.original()
      if (originalRecord) {
        eraAtivo = originalRecord.getBool('ativo')
      }
    } catch (_origErr) {
      // Se não conseguir acessar original(), eraAtivo continua null
    }

    // Se não temos certeza se mudou o campo ativo, ou se eraAtivo === ativoAtual, não faz nada
    if (eraAtivo === null || eraAtivo === ativoAtual) {
      return
    }

    const parentId = record.id || (typeof record.getId === 'function' ? record.getId() : '')
    if (!parentId) {
      return
    }

    // Identificar a direção da transição
    // isDeactivation: true -> false
    // isReactivation: false -> true
    const isDeactivation = eraAtivo === true && ativoAtual === false
    const isReactivation = eraAtivo === false && ativoAtual === true

    if (!isDeactivation && !isReactivation) {
      return
    }

    const novoStatusAtivo = ativoAtual // false na desativação, true na reativação
    const acaoNome = isDeactivation ? 'desativacao' : 'reativacao'

    console.log(
      '[plano-contas-cascade] Iniciando cascata de ' +
        acaoNome +
        ' para subarvore da conta ' +
        parentId +
        ' (' +
        record.getString('nome') +
        ')',
    )

    // Função interna para coletar todos os descendentes em largura (BFS)
    // Coleta todos os registros cujos pais pertençam à subárvore, recursivamente
    const visitedIds = {}
    visitedIds[parentId] = true

    let queue = [parentId]
    const allDescendantRecords = []

    while (queue.length > 0) {
      const currentParentId = queue.shift()

      let children = []
      try {
        // Busca filhos diretos de currentParentId
        children = $app.findRecordsByFilter(
          'plano_contas_itens',
          'conta_pai = {:parentId}',
          '',
          0,
          0,
          { parentId: currentParentId },
        )
      } catch (queryErr) {
        console.error(
          '[plano-contas-cascade] Erro ao buscar filhos diretos de ' + currentParentId + ':',
          queryErr,
        )
        children = []
      }

      if (children && children.length > 0) {
        for (let i = 0; i < children.length; i++) {
          const child = children[i]
          if (!child) continue
          const childId = child.id || (typeof child.getId === 'function' ? child.getId() : '')
          if (!childId || visitedIds[childId]) {
            // Evita loops caso haja referência circular acidental no banco
            continue
          }

          visitedIds[childId] = true
          allDescendantRecords.push(child)
          queue.push(childId)
        }
      }
    }

    if (allDescendantRecords.length === 0) {
      console.log('[plano-contas-cascade] Nenhum descendente encontrado para a conta ' + parentId)
      return
    }

    console.log(
      '[plano-contas-cascade] Encontrados ' +
        allDescendantRecords.length +
        ' descendente(s) para ' +
        acaoNome +
        ' na conta ' +
        parentId,
    )

    // Atualiza cada descendente de forma segura e independente
    let sucessoCount = 0
    let erroCount = 0

    for (let j = 0; j < allDescendantRecords.length; j++) {
      const descendant = allDescendantRecords[j]
      const descId =
        descendant.id || (typeof descendant.getId === 'function' ? descendant.getId() : '')

      // Se o descendente já possui o status desejado, não precisa salvar novamente
      const descAtivoAtual = descendant.getBool('ativo')
      if (descAtivoAtual === novoStatusAtivo) {
        continue
      }

      try {
        descendant.set('ativo', novoStatusAtivo)
        $app.save(descendant)
        sucessoCount++
      } catch (saveErr) {
        erroCount++
        console.error(
          '[plano-contas-cascade] Falha ao atualizar status ativo=' +
            novoStatusAtivo +
            ' no descendente ' +
            descId +
            ' (' +
            descendant.getString('nome') +
            '):',
          saveErr,
        )
      }
    }

    console.log(
      '[plano-contas-cascade] Cascata concluida para ' +
        parentId +
        ': ' +
        sucessoCount +
        ' atualizados com sucesso, ' +
        erroCount +
        ' erro(s)',
    )
  } catch (err) {
    console.error('[plano-contas-cascade] Erro geral no hook de cascata:', err)
  }
}, 'plano_contas_itens')
