// Hooks para a coleção "plano_contas_itens"
// HOOK 1 — BEFORE-CREATE
// HOOK 2 — BEFORE-UPDATE
// HOOK 3 — BEFORE-DELETE

onRecordCreateRequest((e) => {
  try {
    const nivel = e.record.get('nivel')
    const tipo = e.record.getString('tipo')
    const codigo = e.record.get('codigo')
    const chaveContabil = e.record.get('chave_contabil')
    const contaPai = e.record.getString('conta_pai')
    const contaPaiCodigo = e.record.get('conta_pai_codigo')
    const contaPaiNome = e.record.getString('conta_pai_nome')

    const origemTipo = (e.record.getString('origem_tipo') || '').trim()
    const isEspelho = origemTipo !== '' && origemTipo !== 'manual'

    const nivelNum = Number(nivel)

    if (isEspelho) {
      // Espelhamento automático com origem preenchida (ex.: "produto" ou "insumo")
      if (nivelNum !== 4) {
        throw new BadRequestError('Contas espelho devem ser de nivel 4.')
      }

      if (tipo !== 'Analitica') {
        throw new BadRequestError('Contas espelho de nivel 4 devem ser do tipo Analitica.')
      }

      if (!contaPai || contaPai.trim() === '') {
        throw new BadRequestError('Contas espelho de nivel 4 devem ter uma conta pai.')
      }

      let paiRecord = null
      try {
        paiRecord = $app.findRecordById('plano_contas_itens', contaPai.trim())
      } catch (_) {
        paiRecord = null
      }

      if (!paiRecord) {
        throw new BadRequestError('A conta pai informada nao foi encontrada.')
      }

      const paiNivel = Number(paiRecord.get('nivel'))
      if (paiNivel !== 3) {
        throw new BadRequestError('A conta pai de uma conta espelho N4 deve ser de nivel 3.')
      }

      const paiCodigo = paiRecord.get('codigo')
      const paiNome = paiRecord.getString('nome')

      const codMatches =
        contaPaiCodigo === null ||
        contaPaiCodigo === undefined ||
        contaPaiCodigo === '' ||
        Number(contaPaiCodigo) === Number(paiCodigo)

      const nomeMatches =
        !contaPaiNome || contaPaiNome.trim() === '' || contaPaiNome.trim() === paiNome.trim()

      if (!codMatches || !nomeMatches) {
        throw new BadRequestError(
          'Os dados da conta pai (codigo e nome) devem corresponder ao registro pai informado.',
        )
      }
    } else {
      // 1. nivel deve ser 1, 2, 3 ou 4 (criação manual)
      if (isNaN(nivelNum) || !Number.isInteger(nivelNum) || nivelNum < 1 || nivelNum > 4) {
        throw new BadRequestError('O nivel deve ser 1, 2, 3 ou 4.')
      }

      // 2. tipo deve ser "Sintetica" para níveis 1 a 3, ou "Analitica" para nível 4
      if (nivelNum === 4) {
        if (tipo !== 'Analitica') {
          throw new BadRequestError('Contas de nivel 4 devem ser do tipo Analitica.')
        }
      } else {
        if (tipo !== 'Sintetica') {
          throw new BadRequestError('Contas de nivel 1, 2 e 3 devem ser do tipo Sintetica.')
        }
      }

      // 3. Validação de nivel 1 vs niveis 2/3/4
      if (nivelNum === 1) {
        const hasContaPai = contaPai && contaPai.trim() !== ''
        const hasContaPaiCodigo =
          contaPaiCodigo !== null &&
          contaPaiCodigo !== undefined &&
          contaPaiCodigo !== '' &&
          Number(contaPaiCodigo) !== 0
        const hasContaPaiNome = contaPaiNome && contaPaiNome.trim() !== ''

        if (hasContaPai || hasContaPaiCodigo || hasContaPaiNome) {
          throw new BadRequestError('Contas de nivel 1 nao podem ter uma conta pai.')
        }
      } else {
        // nivel 2, 3 ou 4
        if (!contaPai || contaPai.trim() === '') {
          throw new BadRequestError('Contas de nivel ' + nivelNum + ' devem ter uma conta pai.')
        }

        let paiRecord = null
        try {
          paiRecord = $app.findRecordById('plano_contas_itens', contaPai.trim())
        } catch (_) {
          paiRecord = null
        }

        if (!paiRecord) {
          throw new BadRequestError('A conta pai informada nao foi encontrada.')
        }

        const paiNivel = Number(paiRecord.get('nivel'))
        if (paiNivel !== nivelNum - 1) {
          const esperado = nivelNum - 1
          throw new BadRequestError('A conta pai deve ser de nivel ' + esperado + '.')
        }

        const paiCodigo = paiRecord.get('codigo')
        const paiNome = paiRecord.getString('nome')

        const codMatches =
          contaPaiCodigo !== null &&
          contaPaiCodigo !== undefined &&
          contaPaiCodigo !== '' &&
          Number(contaPaiCodigo) === Number(paiCodigo)

        const nomeMatches =
          contaPaiNome && contaPaiNome.trim() !== '' && contaPaiNome.trim() === paiNome.trim()

        if (!codMatches || !nomeMatches) {
          throw new BadRequestError(
            'Os dados da conta pai (codigo e nome) devem corresponder ao registro pai informado.',
          )
        }
      }
    }

    // 4. codigo deve ser inteiro positivo
    const codigoNum = Number(codigo)
    if (isNaN(codigoNum) || !Number.isInteger(codigoNum) || codigoNum <= 0) {
      throw new BadRequestError('O codigo deve ser um numero inteiro positivo.')
    }

    // 5. codigo não pode já existir
    let existingRecord = null
    try {
      existingRecord = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigoNum)
    } catch (_) {
      existingRecord = null
    }

    if (existingRecord) {
      throw new BadRequestError('O codigo informado ja existe no Plano de Contas.')
    }

    // 6. codigo deve começar com o mesmo primeiro dígito de chave_contabil
    const chaveStr = String(chaveContabil || '').trim()
    const codigoStr = String(codigoNum).trim()

    if (!chaveStr || !codigoStr || chaveStr[0] !== codigoStr[0]) {
      throw new BadRequestError('O codigo deve comecar com o mesmo digito da chave contabil.')
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[plano_contas_itens onRecordCreateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'plano_contas_itens')

onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.id || ''
    let oldRecord = null

    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        oldRecord = e.record.original()
      } else if (currentId) {
        oldRecord = $app.findRecordById('plano_contas_itens', currentId)
      }
    } catch (_) {
      if (currentId) {
        try {
          oldRecord = $app.findRecordById('plano_contas_itens', currentId)
        } catch (_) {}
      }
    }

    if (oldRecord) {
      const oldCodigo = oldRecord.get('codigo')
      const newCodigo = e.record.get('codigo')
      if (
        newCodigo !== null &&
        newCodigo !== undefined &&
        oldCodigo !== null &&
        oldCodigo !== undefined &&
        Number(newCodigo) !== Number(oldCodigo)
      ) {
        throw new BadRequestError('O codigo da conta nao pode ser alterado apos a criacao.')
      }

      const oldChave = oldRecord.get('chave_contabil')
      const newChave = e.record.get('chave_contabil')
      if (
        newChave !== null &&
        newChave !== undefined &&
        oldChave !== null &&
        oldChave !== undefined &&
        Number(newChave) !== Number(oldChave)
      ) {
        throw new BadRequestError('A chave contabil nao pode ser alterada apos a criacao.')
      }

      const oldNivel = oldRecord.get('nivel')
      const newNivel = e.record.get('nivel')
      if (
        newNivel !== null &&
        newNivel !== undefined &&
        oldNivel !== null &&
        oldNivel !== undefined &&
        Number(newNivel) !== Number(oldNivel)
      ) {
        throw new BadRequestError('O nivel da conta nao pode ser alterado apos a criacao.')
      }

      const oldTipo = oldRecord.getString('tipo')
      const newTipo = e.record.getString('tipo')
      if (oldTipo && newTipo && oldTipo !== newTipo) {
        throw new BadRequestError('O tipo da conta nao pode ser alterado apos a criacao.')
      }

      const oldContaPai = (oldRecord.getString('conta_pai') || '').trim()
      const newContaPai = (e.record.getString('conta_pai') || '').trim()
      if (oldContaPai !== newContaPai) {
        // Detectar se o solicitante é administrador
        var authRecord =
          (e.httpContext && e.httpContext.get && e.httpContext.get('authRecord')) || e.auth || null
        var userRole = authRecord ? (authRecord.getString('role') || '').trim() : ''
        var isSuperuser =
          authRecord && typeof authRecord.isSuperuser === 'function'
            ? authRecord.isSuperuser()
            : false
        var isAdmin = userRole === 'Admin' || userRole === 'admin' || isSuperuser

        if (!isAdmin) {
          throw new BadRequestError(
            'A conta pai não pode ser alterada após a criação. Exclua a conta e crie uma nova se necessário.',
          )
        }

        // Validação exclusiva de Administrador ao mover conta para novo pai
        if (!newContaPai) {
          throw new BadRequestError('A nova conta pai é obrigatória para contas filhas.')
        }

        if (newContaPai === currentId) {
          throw new BadRequestError('A conta não pode ser pai de si mesma.')
        }

        let novoPaiRecord = null
        try {
          novoPaiRecord = $app.findRecordById('plano_contas_itens', newContaPai)
        } catch (_) {
          novoPaiRecord = null
        }

        if (!novoPaiRecord) {
          throw new BadRequestError('A nova conta pai informada não foi encontrada.')
        }

        var paiAtivo = novoPaiRecord.get('ativo')
        if (paiAtivo === false) {
          throw new BadRequestError('A nova conta pai informada está inativa.')
        }

        var paiTipo = (novoPaiRecord.getString('tipo') || '').trim()
        var paiNivel = Number(novoPaiRecord.get('nivel'))
        var contaNivel = Number(oldNivel)

        if (paiTipo !== 'Sintetica') {
          throw new BadRequestError('A nova conta pai deve ser do tipo Sintética.')
        }

        if (paiNivel !== contaNivel - 1) {
          var nivelEsperado = contaNivel - 1
          throw new BadRequestError(
            'A nova conta pai deve ser de nível ' +
              nivelEsperado +
              ' (imediatamente acima da conta editada).',
          )
        }

        // Mesma chave contábil raiz (mesma raiz da chave_contabil)
        var contaChaveStr = String(oldChave || '').trim()
        var paiChaveStr = String(novoPaiRecord.get('chave_contabil') || '').trim()
        var contaRaiz = contaChaveStr ? contaChaveStr.charAt(0) : ''
        var paiRaiz = paiChaveStr ? paiChaveStr.charAt(0) : ''

        if (!contaRaiz || !paiRaiz || contaRaiz !== paiRaiz) {
          throw new BadRequestError(
            'A nova conta pai deve pertencer à mesma chave contábil raiz da conta.',
          )
        }

        // Prevenir ciclos: novo pai não pode ser descendente da conta editada
        var cursorPaiId = (novoPaiRecord.getString('conta_pai') || '').trim()
        var visitados = {}
        visitados[newContaPai] = true

        while (cursorPaiId) {
          if (cursorPaiId === currentId) {
            throw new BadRequestError(
              'A nova conta pai não pode ser uma conta descendente da conta editada.',
            )
          }
          if (visitados[cursorPaiId]) {
            break // previne loop infinito caso já exista ciclo corrompido
          }
          visitados[cursorPaiId] = true

          try {
            var ancestor = $app.findRecordById('plano_contas_itens', cursorPaiId)
            cursorPaiId = ancestor ? (ancestor.getString('conta_pai') || '').trim() : ''
          } catch (_) {
            cursorPaiId = ''
          }
        }

        // Atualizar as colunas desnormalizadas espelhadas
        var novoPaiCodigo = novoPaiRecord.get('codigo')
        var novoPaiNome = novoPaiRecord.getString('nome')
        e.record.set('conta_pai_codigo', novoPaiCodigo)
        e.record.set('conta_pai_nome', novoPaiNome)

        // Registrar trilha de auditoria na coleção audit_plano_contas
        try {
          var auditCol = $app.findCollectionByNameOrId('audit_plano_contas')
          if (auditCol && authRecord) {
            var auditRec = new Record(auditCol)
            auditRec.set('item', currentId)
            auditRec.set('usuario', authRecord.id)
            auditRec.set('campo', 'conta_pai')
            auditRec.set('valor_anterior', oldContaPai)
            auditRec.set('valor_novo', newContaPai)
            auditRec.set('valor_anterior_nome', oldRecord.getString('conta_pai_nome') || '')
            auditRec.set('valor_novo_nome', novoPaiNome || '')
            $app.save(auditRec)
          }
        } catch (errAudit) {
          console.error('[plano_contas_itens audit error]', errAudit)
        }
      }
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[plano_contas_itens onRecordUpdateRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'plano_contas_itens')

// =============================================================================
// PROPAGAÇÃO DO NOME — conta -> item (Fábio, 09/12/2026)
//
// O PROBLEMA: `skus.item` e `produtos.nome` eram digitáveis e não tinham
// nenhuma amarra com o Plano. Cada lado era uma ilha; só coincidiam porque
// alguém cadastrou igual. Renomear a conta deixava o item velho para sempre.
//
// A REGRA: o Plano é a FONTE do nome. O item é o espelho.
// Ao renomear a conta, o item de MESMO CÓDIGO recebe o novo nome.
//
// POR QUE PELO CÓDIGO e não por `origem_id`: o `origem_id` pode apontar para
// um item morto (já aconteceu, 08/12) e o código é a chave do Tronco —
// "qualquer alteração de um caracter são dados perdidos" (regra do Fábio).
// Grava nos DOIS se o espelho existir e divergir do código, para não deixar
// ilha para trás.
//
// ESCOPO: só o caminho HTTP (onRecordUpdateRequest). Escrita interna de outro
// hook ou migration não passa aqui — e é justamente o que se quer, para não
// criar laço com o B4/B4b do plano_tronco_guard.
// =============================================================================
onRecordUpdateRequest((e) => {
  try {
    const currentId = e.record.id || ''
    let antigo = null
    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        antigo = e.record.original()
      } else if (currentId) {
        antigo = $app.findRecordById('plano_contas_itens', currentId)
      }
    } catch (_) {
      antigo = null
    }

    if (antigo) {
      const nomeAntigo = String(antigo.getString('nome') || '').trim()
      const nomeNovo = String(e.record.getString('nome') || '').trim()
      const codigo = Number(e.record.get('codigo') || 0)

      if (codigo && nomeNovo && nomeNovo !== nomeAntigo) {
        let propagados = 0

        // SKU (insumo) de mesmo código, ATIVO ou não — nome de item morto também
        // precisa acompanhar, senão volta a divergir quando for reativado.
        try {
          const sk = $app.findFirstRecordByData('skus', 'codigo', codigo)
          if (sk && String(sk.getString('item') || '').trim() !== nomeNovo) {
            const anterior = String(sk.getString('item') || '')
            sk.set('item', nomeNovo)
            $app.save(sk)
            propagados++
            console.log(
              '[plano/nome] sku codigo=' + codigo + ' "' + anterior + '" -> "' + nomeNovo + '"',
            )
          }
        } catch (_) {
          // sem SKU de mesmo código: normal
        }

        // PRODUTO de mesmo código
        try {
          const pr = $app.findFirstRecordByData('produtos', 'codigo', codigo)
          if (pr && String(pr.getString('nome') || '').trim() !== nomeNovo) {
            const anterior = String(pr.getString('nome') || '')
            pr.set('nome', nomeNovo)
            $app.save(pr)
            propagados++
            console.log(
              '[plano/nome] produto codigo=' + codigo + ' "' + anterior + '" -> "' + nomeNovo + '"',
            )
          }
        } catch (_) {
          // sem produto de mesmo código: normal
        }

        // TRILHA na coleção de auditoria do Plano.
        // `usuario` é obrigatório: a 1ª versão deixou em branco e o save falhou
        // em silêncio (nenhum registro apareceu). Mesmo padrão do bloco
        // conta_pai acima — lê o authRecord do contexto HTTP.
        if (propagados > 0) {
          try {
            let authProp = null
            try {
              authProp =
                (e.httpContext && e.httpContext.get && e.httpContext.get('authRecord')) ||
                e.auth ||
                null
            } catch (_) {
              authProp = null
            }
            const auditCol = $app.findCollectionByNameOrId('audit_plano_contas')
            if (auditCol) {
              const registro = new Record(auditCol)
              registro.set('item', currentId)
              if (authProp) registro.set('usuario', String(authProp.id || ''))
              registro.set('campo', 'nome')
              registro.set('valor_anterior', nomeAntigo)
              registro.set('valor_novo', nomeNovo)
              $app.save(registro)
              console.log('[plano/nome] trilha gravada conta=' + codigo)
            }
          } catch (errAuditNome) {
            console.error('[plano/nome] falha ao gravar trilha:', errAuditNome)
          }
        }
      }
    }
  } catch (errProp) {
    console.error('[plano/nome] falha ao propagar nome ao item:', errProp)
  }

  return e.next()
}, 'plano_contas_itens')

onRecordDeleteRequest((e) => {
  try {
    const currentId = e.record.id || ''

    if (currentId) {
      let childRecords = []
      try {
        const filter = "conta_pai = '" + currentId.replace(/'/g, "\\'") + "'"
        childRecords = $app.findRecordsByFilter('plano_contas_itens', filter, '', 0, 0)
      } catch (err) {
        console.error(
          '[plano_contas_itens onRecordDeleteRequest] erro ao buscar contas filhas',
          err,
        )
        childRecords = []
      }

      const count = childRecords.length
      if (count > 0) {
        throw new BadRequestError(
          'Esta conta possui ' +
            count +
            ' conta(s) filha(s) vinculada(s). Remova ou reclassifique as contas filhas antes de exclui-la.',
        )
      }
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[plano_contas_itens onRecordDeleteRequest unexpected error]', err)
    throw err
  }

  return e.next()
}, 'plano_contas_itens')
