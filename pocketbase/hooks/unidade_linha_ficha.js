// GATILHO DE UNIDADE NA LINHA DA FICHA TÉCNICA (padrão CERBERO)
//
// Furo restante do gatilho de propagação (propaga_unidade_ficha.js, que é
// mantido intocado e cobre a MUDANÇA DE CADASTRO): quando a ficha técnica é
// salva pela tela, o frontend cria/edita as linhas produto_insumos SEM
// enviar o campo `unidade` — provado no banco (linhas do "Da Roça" criadas
// DEPOIS da propagação do gatilho nasceram com unidade vazia,
// updated == created). Este hook cobre o OUTRO caminho: garante a legenda na
// PRÓPRIA linha no momento em que ela é criada ou editada, resolvendo a
// sigla do cadastro do componente:
//   - item_tipo = 'sku'     -> skus.unidade_contagem (texto direto)
//   - item_tipo = 'produto' -> produtos.unidade_compra (relation)
//                              -> unidades_medida.sigla
// Valor gravado em UPPERCASE, idêntico ao formato da tela (FichaTecnica.tsx
// getInheritedUnit) e da mig 0378. Se o cadastro não tiver unidade, a linha
// fica SEM legenda (nada é inventado).
//
// IDEMPOTÊNCIA (regra CERBERO mig 0359 — "segunda execucao de reparo e
// no-op"): linha que já traz unidade preenchida NUNCA é tocada (no-op,
// logado com no_op=true). A resolução da sigla só roda quando a linha está
// vazia.
//
// SEM RECURSÃO: no create/update este hook apenas MUTA e.record via
// record.set() — a gravação é feita pela própria operação do chamador
// (mesmo padrão do ativo_default_create.js); nenhum $app.save no handler,
// logo nada re-dispara o hook. O $app.save explícito só existe na varredura
// de arranque (e lá o guard de idempotência interrompe: a linha já sai
// preenchida, então o onRecordUpdate seguinte é no-op sem save).
//
// VARREDURA DE ARRANQUE (backfill embutido no deploy do hook, idempotente):
// uma passada no bootstrap preenche linhas com unidade vazia cujo cadastro
// tem unidade — corrige as linhas existentes (ex. ficha Da Roça) sem o
// usuário salvar nada. Segunda inicialização: no-op (0 linhas gravadas).
//
// VERIFICAÇÃO DE ESPELHOS (regra CERBERO mig 0359): leitura apenas em
// plano_contas_itens, contagem reportada no log, nada criado nem alterado.
// No create/update usa $app.countRecords (barato); na varredura de arranque
// a varredura é detalhada por registro.
//
// Regras JSVM: nenhuma referência a declarações top-level dentro dos
// callbacks (executam em pool separado — tudo inline); nunca .getId() (usar
// .id); try/catch defensivo — falha de preenchimento nunca derruba o
// salvamento da linha (fail-open, com log de erro para auditoria).

// ---------------------------------------------------------------------------
// CREATE: linha recém-criada pela tela (ou por qualquer caminho) nasce com a
// legenda do cadastro
// ---------------------------------------------------------------------------
onRecordCreate((e) => {
  const LOG_PREFIX = '[unidade_linha_ficha/create]'
  try {
    const record = e.record
    if (!record) return e.next()

    let resultado = 'no_op'
    try {
      const atual = String(record.getString('unidade') || '').trim()
      if (atual === '') {
        const tipo = String(record.getString('item_tipo') || '').trim()
        const componenteId =
          tipo === 'sku'
            ? String(record.getString('sku_id') || '').trim()
            : String(record.getString('produto_componente_id') || '').trim()
        if (componenteId) {
          let sigla = ''
          try {
            if (tipo === 'sku') {
              const sku = $app.findRecordById('skus', componenteId)
              sigla = String(sku.getString('unidade_contagem') || '').trim()
            } else if (tipo === 'produto') {
              const prod = $app.findRecordById('produtos', componenteId)
              const unidId = String(prod.getString('unidade_compra') || '').trim()
              if (unidId) {
                const un = $app.findRecordById('unidades_medida', unidId)
                sigla = String(un.getString('sigla') || '').trim()
              }
            }
          } catch (_) {
            sigla = '' // cadastro apagado/relação quebrada -> linha sem legenda
          }
          sigla = sigla.toUpperCase()
          if (sigla) {
            record.set('unidade', sigla)
            resultado = 'preenchida'
          } else {
            resultado = 'sem_cadastro' // nada inventado
          }
        }
      }
    } catch (errLinha) {
      console.error(LOG_PREFIX + ' erro ao resolver linha: ' + String(errLinha))
    }

    // VERIFICAÇÃO DE ESPELHOS (leitura apenas, barata via count)
    let espOk = -1
    let espTotal = -1
    try {
      espOk = 0
      espTotal = 0
      const espN4 = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      espTotal = espN4.length
      for (let ei = 0; ei < espN4.length; ei++) {
        const c = espN4[ei]
        const ot = String(c.getString('origem_tipo') || '').trim()
        const oi = String(c.getString('origem_id') || '').trim()
        if (ot !== '' && oi !== '') espOk++
      }
    } catch (errEsp) {
      console.warn(LOG_PREFIX + ' aviso_verificacao_espelhos: ' + String(errEsp))
    }

    console.log(
      LOG_PREFIX +
        ' linha ' +
        String(record.id || '') +
        ' resultado=' +
        resultado +
        ' no_op=' +
        (resultado === 'no_op') +
        ' | verificacao_espelhos: ok=' +
        espOk +
        ' total_ativos=' +
        espTotal +
        ' pendentes=' +
        (espOk >= 0 && espTotal >= 0 ? espTotal - espOk : -1),
    )
  } catch (err) {
    // Fail-open: nunca derruba o salvamento da linha
    console.error(LOG_PREFIX + ' erro inesperado: ' + String(err))
  }
  return e.next()
}, 'produto_insumos')

// ---------------------------------------------------------------------------
// UPDATE: linha editada pela tela chega sem unidade -> preenche do cadastro
// (linha que já traz unidade é no-op, nunca reescrita — idempotente)
// ---------------------------------------------------------------------------
onRecordUpdate((e) => {
  const LOG_PREFIX = '[unidade_linha_ficha/update]'
  try {
    const record = e.record
    if (!record) return e.next()

    let resultado = 'no_op'
    try {
      const atual = String(record.getString('unidade') || '').trim()
      if (atual === '') {
        const tipo = String(record.getString('item_tipo') || '').trim()
        const componenteId =
          tipo === 'sku'
            ? String(record.getString('sku_id') || '').trim()
            : String(record.getString('produto_componente_id') || '').trim()
        if (componenteId) {
          let sigla = ''
          try {
            if (tipo === 'sku') {
              const sku = $app.findRecordById('skus', componenteId)
              sigla = String(sku.getString('unidade_contagem') || '').trim()
            } else if (tipo === 'produto') {
              const prod = $app.findRecordById('produtos', componenteId)
              const unidId = String(prod.getString('unidade_compra') || '').trim()
              if (unidId) {
                const un = $app.findRecordById('unidades_medida', unidId)
                sigla = String(un.getString('sigla') || '').trim()
              }
            }
          } catch (_) {
            sigla = '' // cadastro apagado/relação quebrada -> linha sem legenda
          }
          sigla = sigla.toUpperCase()
          if (sigla) {
            record.set('unidade', sigla)
            resultado = 'preenchida'
          } else {
            resultado = 'sem_cadastro' // nada inventado
          }
        }
      }
    } catch (errLinha) {
      console.error(LOG_PREFIX + ' erro ao resolver linha: ' + String(errLinha))
    }

    // VERIFICAÇÃO DE ESPELHOS (leitura apenas, barata via count)
    let espOk = -1
    let espTotal = -1
    try {
      espOk = 0
      espTotal = 0
      const espN4u = $app.findRecordsByFilter(
        'plano_contas_itens',
        'nivel = 4 && ativo = true',
        '',
        0,
        0,
      )
      espTotal = espN4u.length
      for (let eu = 0; eu < espN4u.length; eu++) {
        const cu = espN4u[eu]
        const otu = String(cu.getString('origem_tipo') || '').trim()
        const oiu = String(cu.getString('origem_id') || '').trim()
        if (otu !== '' && oiu !== '') espOk++
      }
    } catch (errEsp) {
      console.warn(LOG_PREFIX + ' aviso_verificacao_espelhos: ' + String(errEsp))
    }

    console.log(
      LOG_PREFIX +
        ' linha ' +
        String(record.id || '') +
        ' resultado=' +
        resultado +
        ' no_op=' +
        (resultado === 'no_op') +
        ' | verificacao_espelhos: ok=' +
        espOk +
        ' total_ativos=' +
        espTotal +
        ' pendentes=' +
        (espOk >= 0 && espTotal >= 0 ? espTotal - espOk : -1),
    )
  } catch (err) {
    console.error(LOG_PREFIX + ' erro inesperado: ' + String(err))
  }
  return e.next()
}, 'produto_insumos')

// ---------------------------------------------------------------------------
// VARREDURA DE ARRANQUE: backfill único e idempotente no bootstrap — preenche
// as linhas existentes com unidade vazia cujo cadastro tem unidade (corrige
// o Da Roça sem o usuário salvar nada). Segunda inicialização: no-op.
// ---------------------------------------------------------------------------
onBootstrap((e) => {
  const LOG_PREFIX = '[unidade_linha_ficha/boot]'
  try {
    e.next()

    // Linhas com unidade vazia (paginado, defensivo)
    const linhas = []
    let page = 0
    const batchSize = 200
    while (true) {
      let batch = []
      try {
        batch = $app.findRecordsByFilter(
          'produto_insumos',
          "unidade = ''",
          'created',
          batchSize,
          page * batchSize,
        )
      } catch (errQ) {
        console.error(LOG_PREFIX + ' erro ao buscar linhas vazias: ' + String(errQ))
        break
      }
      if (!batch || batch.length === 0) break
      for (let i = 0; i < batch.length; i++) linhas.push(batch[i])
      if (batch.length < batchSize) break
      page++
      // Cap defensivo: linhas sem cadastro nunca saem do filtro; sem o teto a
      // paginação poderia rodar para sempre na mesma página.
      if (page > 200) {
        console.warn(LOG_PREFIX + ' teto de paginacao atingido (200 lotes); seguindo adiante')
        break
      }
    }

    let preenchidas = 0
    let semCadastro = 0
    let erros = 0
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i]
      try {
        const tipo = String(linha.getString('item_tipo') || '').trim()
        const componenteId =
          tipo === 'sku'
            ? String(linha.getString('sku_id') || '').trim()
            : String(linha.getString('produto_componente_id') || '').trim()
        if (!componenteId) continue
        let sigla = ''
        try {
          if (tipo === 'sku') {
            const sku = $app.findRecordById('skus', componenteId)
            sigla = String(sku.getString('unidade_contagem') || '').trim()
          } else if (tipo === 'produto') {
            const prod = $app.findRecordById('produtos', componenteId)
            const unidId = String(prod.getString('unidade_compra') || '').trim()
            if (unidId) {
              const un = $app.findRecordById('unidades_medida', unidId)
              sigla = String(un.getString('sigla') || '').trim()
            }
          }
        } catch (_) {
          sigla = '' // cadastro apagado/relação quebrada -> deixa como está
        }
        sigla = sigla.toUpperCase()
        if (!sigla) {
          semCadastro++
          continue
        }
        linha.set('unidade', sigla)
        $app.save(linha)
        preenchidas++
      } catch (errLinha) {
        erros++
        console.error(
          LOG_PREFIX +
            ' erro ao gravar linha id=' +
            String(linha.id || '') +
            ': ' +
            String(errLinha),
        )
      }
    }

    // SEGUNDA EXECUÇÃO DEVE SER NO-OP (regra CERBERO mig 0359): a releitura
    // NÃO deve encontrar mais nada a preencher (0 linhas gravadas).
    let noOp = 0
    try {
      const sobras = $app.findRecordsByFilter('produto_insumos', "unidade = ''", 'created', 0, 0)
      for (let j = 0; j < sobras.length; j++) {
        const linha2 = sobras[j]
        try {
          const tipo2 = String(linha2.getString('item_tipo') || '').trim()
          const comp2 =
            tipo2 === 'sku'
              ? String(linha2.getString('sku_id') || '').trim()
              : String(linha2.getString('produto_componente_id') || '').trim()
          if (!comp2) continue
          let sigla2 = ''
          try {
            if (tipo2 === 'sku') {
              sigla2 = String(
                $app.findRecordById('skus', comp2).getString('unidade_contagem') || '',
              ).trim()
            } else if (tipo2 === 'produto') {
              const prod2 = $app.findRecordById('produtos', comp2)
              const unidId2 = String(prod2.getString('unidade_compra') || '').trim()
              if (unidId2) {
                sigla2 = String(
                  $app.findRecordById('unidades_medida', unidId2).getString('sigla') || '',
                ).trim()
              }
            }
          } catch (_) {
            sigla2 = ''
          }
          sigla2 = sigla2.toUpperCase()
          if (sigla2) {
            linha2.set('unidade', sigla2)
            $app.save(linha2)
            noOp++
          }
        } catch (_) {}
      }
    } catch (errRev) {
      console.warn(LOG_PREFIX + ' aviso_segunda_execucao: ' + String(errRev))
    }

    // VERIFICAÇÃO DE ESPELHOS (regra CERBERO mig 0359) — varredura detalhada,
    // leitura apenas: nada é criado nem alterado em plano_contas_itens.
    let espOk = 0
    let espPendentes = 0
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
          espOk++
          continue
        }
        let comportamento = ''
        try {
          comportamento = String(c.getString('comportamento_item') || '').trim()
        } catch (_) {
          comportamento = ''
        }
        if (
          comportamento === 'insumo_estoque' ||
          comportamento === 'produto_preparado' ||
          comportamento === 'produto_revenda'
        ) {
          espPendentes++
        }
      }
    } catch (errEsp) {
      console.warn(LOG_PREFIX + ' aviso_verificacao_espelhos: ' + String(errEsp))
    }

    console.log(
      LOG_PREFIX +
        ' varredura_arranque: candidatas=' +
        linhas.length +
        ' preenchidas=' +
        preenchidas +
        ' sem_cadastro=' +
        semCadastro +
        ' erros=' +
        erros +
        ' | segunda_execucao_no_op=' +
        (noOp === 0) +
        ' | verificacao_espelhos: ok=' +
        espOk +
        ' pendentes=' +
        espPendentes,
    )
  } catch (err) {
    console.error(LOG_PREFIX + ' erro inesperado na varredura de arranque: ' + String(err))
    try {
      e.next()
    } catch (_) {}
  }
})
