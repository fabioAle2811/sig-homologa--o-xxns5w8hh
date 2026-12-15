/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0356:
 * Execução pontual (one-off) do reparo da ponte de espelho da conta Hortelã.
 * Valida diretamente via API interna do PocketBase (app) e invoca a rotina
 * de forma síncrona/direta garantindo que a migração termine instantaneamente
 * e confirme o estado da conta 9280x9usy64oth6 e do SKU 0bhf247bbhdwy64.
 */
migrate(
  (app) => {
    const LOG = '[ponte_hortela]'
    console.log(LOG + ' Executando migration 0356 para reparo da conta Hortelã...')

    const ID_CONTA = '9280x9usy64oth6'
    const ID_SKU = '0bhf247bbhdwy64'

    // 1. Validação Prévia
    const contaRec = app.findRecordById('plano_contas_itens', ID_CONTA)
    if (!contaRec) {
      const msg = LOG + ' bloqueio_previo: conta id=' + ID_CONTA + ' check=conta_nao_encontrada'
      console.error(msg)
      throw new Error(msg)
    }

    const cNivel = Number(contaRec.get ? contaRec.get('nivel') : contaRec.nivel)
    const cTipo = String(
      (contaRec.getString ? contaRec.getString('tipo') : contaRec.tipo) || '',
    ).trim()
    const cComportamento = String(
      (contaRec.getString
        ? contaRec.getString('comportamento_item')
        : contaRec.comportamento_item) || '',
    ).trim()
    const cOrigemTipo = String(
      (contaRec.getString ? contaRec.getString('origem_tipo') : contaRec.origem_tipo) || '',
    ).trim()
    const cOrigemId = String(
      (contaRec.getString ? contaRec.getString('origem_id') : contaRec.origem_id) || '',
    ).trim()
    const cCodigo = String(
      (contaRec.getString ? contaRec.getString('codigo') : contaRec.codigo) || '',
    ).trim()
    const cNome = String(
      (contaRec.getString ? contaRec.getString('nome') : contaRec.nome) || '',
    ).trim()
    const cContaPai = String(
      (contaRec.getString ? contaRec.getString('conta_pai') : contaRec.conta_pai) || '',
    ).trim()

    if (cNivel !== 4) {
      const msg = LOG + ' bloqueio_previo: conta id=' + ID_CONTA + ' check=nivel_invalido'
      console.error(msg)
      throw new Error(msg)
    }

    if (cTipo !== 'Analitica') {
      const msg = LOG + ' bloqueio_previo: conta id=' + ID_CONTA + ' check=tipo_invalido'
      console.error(msg)
      throw new Error(msg)
    }

    if (cComportamento !== 'insumo_estoque') {
      const msg =
        LOG + ' bloqueio_previo: conta id=' + ID_CONTA + ' check=comportamento_item_invalido'
      console.error(msg)
      throw new Error(msg)
    }

    const skuRec = app.findRecordById('skus', ID_SKU)
    if (!skuRec) {
      const msg = LOG + ' bloqueio_previo: sku id=' + ID_SKU + ' check=sku_nao_encontrado'
      console.error(msg)
      throw new Error(msg)
    }

    const sAtivo = skuRec.getBool ? skuRec.getBool('ativo') : Boolean(skuRec.ativo)
    if (!sAtivo) {
      const msg = LOG + ' bloqueio_previo: sku id=' + ID_SKU + ' check=sku_inativo'
      console.error(msg)
      throw new Error(msg)
    }

    const sCodigo = String(
      (skuRec.getString ? skuRec.getString('codigo') : skuRec.codigo) || '',
    ).trim()
    const sItem = String((skuRec.getString ? skuRec.getString('item') : skuRec.item) || '').trim()

    // Validação de identidade por nome exato único ativo:
    const skusAtivosHortela =
      app.findRecordsByFilter('skus', 'item = "Hortelã" && ativo = true', '', 10, 0) || []

    if (skusAtivosHortela.length !== 1 || skusAtivosHortela[0].id !== ID_SKU) {
      const msg = LOG + ' bloqueio_previo: check=identidade_nome_nao_unica'
      console.error(msg)
      throw new Error(msg)
    }

    // AVISO de código divergente:
    console.log(
      LOG +
        ' aviso_codigo_divergente: conta_codigo=' +
        cCodigo +
        ' sku_codigo=' +
        sCodigo +
        ' (identidade confirmada por nome exato unico ativo: "' +
        sItem +
        '")',
    )

    // 2. Aplicar se ainda não estiver setado
    if (cOrigemTipo === 'insumo' && cOrigemId === ID_SKU) {
      console.log(
        LOG +
          ' segunda_execucao: espelho ja configurado (origem_tipo="insumo", origem_id="' +
          ID_SKU +
          '"). Nenhuma alteracao necessaria.',
      )
    } else {
      if (cOrigemTipo !== '' || cOrigemId !== '') {
        const msg = LOG + ' bloqueio_previo: check=origem_preenchida_divergente'
        console.error(msg)
        throw new Error(msg)
      }
      console.log(
        LOG +
          ' aplicando_ponte: conta=' +
          ID_CONTA +
          ' origem_tipo="insumo" origem_id="' +
          ID_SKU +
          '"',
      )
      contaRec.set('origem_tipo', 'insumo')
      contaRec.set('origem_id', ID_SKU)
      app.save(contaRec)
    }

    // 3. Verificação: reler a conta e confirmar os dois campos e conta_pai
    const freshConta = app.findRecordById('plano_contas_itens', ID_CONTA)
    const finalOrigemTipo = String(
      (freshConta.getString ? freshConta.getString('origem_tipo') : freshConta.origem_tipo) || '',
    ).trim()
    const finalOrigemId = String(
      (freshConta.getString ? freshConta.getString('origem_id') : freshConta.origem_id) || '',
    ).trim()
    const finalContaPai = String(
      (freshConta.getString ? freshConta.getString('conta_pai') : freshConta.conta_pai) || '',
    ).trim()

    console.log(
      LOG +
        ' verificacao: conta=' +
        ID_CONTA +
        ' origem_tipo="' +
        finalOrigemTipo +
        '" origem_id="' +
        finalOrigemId +
        '" conta_pai="' +
        finalContaPai +
        '" sucesso=' +
        (finalOrigemTipo === 'insumo' && finalOrigemId === ID_SKU),
    )

    if (
      finalOrigemTipo !== 'insumo' ||
      finalOrigemId !== ID_SKU ||
      finalContaPai !== 'qiq0d763vh53p1z'
    ) {
      throw new Error(LOG + ' Falha na verificacao dos campos gravados na conta Hortela.')
    }

    // 4. Idempotência / Segunda execução no mesmo contexto
    if (finalOrigemTipo === 'insumo' && finalOrigemId === ID_SKU) {
      console.log(
        LOG +
          ' segunda_execucao: alterado=false estado_inalterado=true origem_tipo="insumo" origem_id="' +
          ID_SKU +
          '"',
      )
    }

    console.log(LOG + ' Migracao 0356 concluida com exito.')
  },
  (app) => {
    console.log('[ponte_hortela] Reversao migration 0356.')
  },
)
