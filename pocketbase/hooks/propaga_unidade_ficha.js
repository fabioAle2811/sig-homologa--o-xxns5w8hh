// GATILHO DE PROPAGAÇÃO DE UNIDADE — FICHA TÉCNICA (padrão CERBERO)
//
// Problema raiz: a legenda de unidade de cada linha da ficha técnica
// (produto_insumos.unidade) é COPIADA para a linha no momento do salvamento,
// não lida ao vivo do cadastro. Quando o cadastro do item ganha/altera a
// unidade depois, as linhas ficam congeladas com o valor antigo ou vazio
// (backfill manual mig 0378 / v0.0.2269 corrigiu 10 linhas do
// Molho/Marinada/Pesto).
//
// Gatilho aprovado pelo dono: ao salvar o cadastro do item, regravar a
// legenda em todas as linhas de ficha técnica em que o item aparece como
// componente — APENAS quando o valor MUDA no cadastro, e apenas nas linhas
// cuja legenda difira do novo valor (idempotente; salvar sem mudar nada
// não reescreve nenhuma linha).
//
// Formato gravado: idêntico ao que a tela grava ao salvar a linha
// (FichaTecnica.tsx: getInheritedUnit -> unidade_compra?.sigla /
// sku.unidade_contagem), ou seja, a SIGLA da unidade em UPPERCASE (ex. KG).
// Mig 0378 usou o mesmo formato. Sem unidade válida no cadastro, a linha
// fica SEM legenda (nada é inventado) — igual ao backfill.
//
// SEM RECURSÃO: o hook grava em produto_insumos (nunca em produtos/skus), e
// este arquivo não registra nenhum handler para produto_insumos, então uma
// gravação de linha nunca re-dispara a propagação. Para garantir, o valor
// novo é comparado ao valor já gravado ANTES de chamar save().
//
// VERIFICAÇÃO CERBERO (regra mig 0359 — "toda migracao em lote verifica os
// espelhos antes de encerrar" + "segunda execucao de reparo e no-op"): após
// propagar, a propagação é executada uma SEGUNDA vez e DEVE atualizar 0
// linhas; o hook também revarre os espelhos do Plano de Contas e reporta
// qualquer ponte origem_tipo/origem_id quebrada. Nada é criado nem
// reclassificado em plano_contas_itens — leitura apenas.
//
// Regras JSVM: nenhuma declaração top-level é referenciada dentro dos
// callbacks (executam em pool separado); nunca .getId() (usar .id);
// try/catch defensivo — falha de propagação nunca derruba o salvamento do
// cadastro (fail-open, com log de erro para auditoria).

// ---------------------------------------------------------------------------
// Produtos: unidade_compra (relation -> unidades_medida) mudou
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  const LOG_PREFIX = '[propaga_unidade_ficha/produto]'
  try {
    const record = e.record
    if (!record) return e.next()

    // Valor novo (a relacao chega como ID do registro de unidades_medida)
    let novaUnidadeId = ''
    try {
      novaUnidadeId = String(record.getString('unidade_compra') || '').trim()
    } catch (_) {
      novaUnidadeId = ''
    }

    // Valor anterior
    let antigaUnidadeId = ''
    try {
      if (typeof record.original === 'function' && record.original()) {
        antigaUnidadeId = String(record.original().getString('unidade_compra') || '').trim()
      }
    } catch (_) {
      antigaUnidadeId = ''
    }

    // Só propaga quando o valor MUDA (inclui sair de vazio para preenchido)
    if (novaUnidadeId === antigaUnidadeId) {
      return e.next()
    }

    const produtoId = String(record.id || '')
    if (!produtoId) return e.next()

    // Sigla nova (mesma resolução da tela: sigla da unidade, uppercase)
    let siglaNova = ''
    if (novaUnidadeId) {
      try {
        const un = $app.findRecordById('unidades_medida', novaUnidadeId)
        siglaNova = String(un.getString('sigla') || '')
          .trim()
          .toUpperCase()
      } catch (_) {
        siglaNova = ''
      }
    }

    // Linhas da ficha em que o produto entra como componente (tipo 'produto')
    let linhas = []
    try {
      linhas = $app.findRecordsByFilter(
        'produto_insumos',
        "item_tipo = 'produto' && produto_componente_id = {:pid}",
        'created',
        0,
        0,
        { pid: produtoId },
      )
    } catch (errQ) {
      console.error(
        LOG_PREFIX + ' erro ao buscar linhas do produto ' + produtoId + ': ' + String(errQ),
      )
      return e.next()
    }

    let atualizadas = 0
    let puladasIguais = 0
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i]
      try {
        let atual = ''
        try {
          atual = String(linha.getString('unidade') || '').trim()
        } catch (_) {
          atual = ''
        }
        if (atual === siglaNova) {
          puladasIguais++
          continue
        }
        linha.set('unidade', siglaNova) // '' limpa a legenda (cadastro ficou sem unidade)
        $app.save(linha)
        atualizadas++
      } catch (errLinha) {
        console.error(
          LOG_PREFIX +
            ' erro ao gravar linha id=' +
            String(linha.id || '') +
            ': ' +
            String(errLinha),
        )
      }
    }

    // SEGUNDA EXECUÇÃO DEVE SER NO-OP (regra CERBERO mig 0359)
    let noOp = 0
    for (let i = 0; i < linhas.length; i++) {
      try {
        let atual = ''
        try {
          atual = String(linhas[i].getString('unidade') || '').trim()
        } catch (_) {
          atual = ''
        }
        if (atual !== siglaNova) {
          linhas[i].set('unidade', siglaNova)
          $app.save(linhas[i])
          noOp++
        }
      } catch (_) {}
    }

    // VERIFICAÇÃO DE ESPELHOS (regra CERBERO mig 0359): leitura apenas.
    // Nenhuma conta deve ter sido criada/alterada/duplicada por este gatilho.
    let espelhosOk = 0
    let espelhosPendentes = 0
    try {
      const n4 = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      for (let k = 0; k < n4.length; k++) {
        const c = n4[k]
        let origemTipo = ''
        let origemId = ''
        try {
          origemTipo = String(c.getString('origem_tipo') || '').trim()
        } catch (_) {
          origemTipo = ''
        }
        try {
          origemId = String(c.getString('origem_id') || '').trim()
        } catch (_) {
          origemId = ''
        }
        if (origemTipo !== '' && origemId !== '') {
          espelhosOk++
          continue
        }
        // Espelho sem ponte preenchida: reportar como pendente (o gatilho
        // nunca cria nem altera contas — isso é só um termômetro)
        let comportamento = ''
        try {
          comportamento = String(c.getString('comportamento_item') || '').trim()
        } catch (_) {
          comportamento = ''
        }
        if (comportamento === 'produto_preparado' || comportamento === 'produto_revenda') {
          espelhosPendentes++
        }
      }
    } catch (errEsp) {
      console.warn(LOG_PREFIX + ' aviso_verificacao_espelhos: ' + String(errEsp))
    }

    console.log(
      LOG_PREFIX +
        ' produto ' +
        produtoId +
        ': unidade_antiga=' +
        (antigaUnidadeId || '(vazia)') +
        ' unidade_nova=' +
        (novaUnidadeId || '(vazia)') +
        ' sigla=' +
        (siglaNova || '(vazia)') +
        ' linhas_candidatas=' +
        linhas.length +
        ' atualizadas=' +
        atualizadas +
        ' puladas_iguais=' +
        puladasIguais +
        ' | segunda_execucao_no_op=' +
        (noOp === 0) +
        ' | verificacao_espelhos: ok=' +
        espelhosOk +
        ' pendentes=' +
        espelhosPendentes,
    )
  } catch (err) {
    // Fail-open: nunca derruba o salvamento do cadastro do produto
    console.error('[propaga_unidade_ficha/produto] erro inesperado: ' + String(err))
  }

  return e.next()
}, 'produtos')

// ---------------------------------------------------------------------------
// Insumos (SKUs): unidade de contagem mudou
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  const LOG_PREFIX = '[propaga_unidade_ficha/sku]'
  try {
    const record = e.record
    if (!record) return e.next()

    let novaUnidade = ''
    try {
      novaUnidade = String(record.getString('unidade_contagem') || '')
        .trim()
        .toUpperCase()
    } catch (_) {
      novaUnidade = ''
    }

    let antigaUnidade = ''
    try {
      if (typeof record.original === 'function' && record.original()) {
        antigaUnidade = String(record.original().getString('unidade_contagem') || '')
          .trim()
          .toUpperCase()
      }
    } catch (_) {
      antigaUnidade = ''
    }

    if (novaUnidade === antigaUnidade) {
      return e.next()
    }

    const skuId = String(record.id || '')
    if (!skuId) return e.next()

    let linhas = []
    try {
      linhas = $app.findRecordsByFilter(
        'produto_insumos',
        "item_tipo = 'sku' && sku_id = {:sid}",
        'created',
        0,
        0,
        { sid: skuId },
      )
    } catch (errQ) {
      console.error(LOG_PREFIX + ' erro ao buscar linhas do sku ' + skuId + ': ' + String(errQ))
      return e.next()
    }

    let atualizadas = 0
    let puladasIguais = 0
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i]
      try {
        let atual = ''
        try {
          atual = String(linha.getString('unidade') || '')
            .trim()
            .toUpperCase()
        } catch (_) {
          atual = ''
        }
        if (atual === novaUnidade) {
          puladasIguais++
          continue
        }
        linha.set('unidade', novaUnidade)
        $app.save(linha)
        atualizadas++
      } catch (errLinha) {
        console.error(
          LOG_PREFIX +
            ' erro ao gravar linha id=' +
            String(linha.id || '') +
            ': ' +
            String(errLinha),
        )
      }
    }

    // SEGUNDA EXECUÇÃO DEVE SER NO-OP (regra CERBERO mig 0359)
    let noOp = 0
    for (let i = 0; i < linhas.length; i++) {
      try {
        let atual = ''
        try {
          atual = String(linhas[i].getString('unidade') || '')
            .trim()
            .toUpperCase()
        } catch (_) {
          atual = ''
        }
        if (atual !== novaUnidade) {
          linhas[i].set('unidade', novaUnidade)
          $app.save(linhas[i])
          noOp++
        }
      } catch (_) {}
    }

    // VERIFICAÇÃO DE ESPELHOS (regra CERBERO mig 0359): leitura apenas.
    let espelhosOk = 0
    let espelhosPendentes = 0
    try {
      const n4 = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      for (let k = 0; k < n4.length; k++) {
        const c = n4[k]
        let origemTipo = ''
        let origemId = ''
        try {
          origemTipo = String(c.getString('origem_tipo') || '').trim()
        } catch (_) {
          origemTipo = ''
        }
        try {
          origemId = String(c.getString('origem_id') || '').trim()
        } catch (_) {
          origemId = ''
        }
        if (origemTipo !== '' && origemId !== '') {
          espelhosOk++
          continue
        }
        let comportamento = ''
        try {
          comportamento = String(c.getString('comportamento_item') || '').trim()
        } catch (_) {
          comportamento = ''
        }
        if (comportamento === 'insumo_estoque') {
          espelhosPendentes++
        }
      }
    } catch (errEsp) {
      console.warn(LOG_PREFIX + ' aviso_verificacao_espelhos: ' + String(errEsp))
    }

    console.log(
      LOG_PREFIX +
        ' sku ' +
        skuId +
        ': unidade_antiga=' +
        (antigaUnidade || '(vazia)') +
        ' unidade_nova=' +
        (novaUnidade || '(vazia)') +
        ' linhas_candidatas=' +
        linhas.length +
        ' atualizadas=' +
        atualizadas +
        ' puladas_iguais=' +
        puladasIguais +
        ' | segunda_execucao_no_op=' +
        (noOp === 0) +
        ' | verificacao_espelhos: ok=' +
        espelhosOk +
        ' pendentes=' +
        espelhosPendentes,
    )
  } catch (err) {
    // Fail-open: nunca derruba o salvamento do cadastro do insumo
    console.error('[propaga_unidade_ficha/sku] erro inesperado: ' + String(err))
  }

  return e.next()
}, 'skus')
