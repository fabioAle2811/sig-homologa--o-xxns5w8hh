// pocketbase/hooks/plano_tronco_guard.js
//
// ============================================================================
// REGRA DO TRONCO — Fábio Alessandre, 11/11/2026
// ============================================================================
//
// TESE: o Plano Gerencial de Contas é o TRONCO. Insumos, Produtos e Conta
// Contábil são os seus GALHOS. E:
//
//   R1. SÓ O PLANO CRIA ITEM. Insumos e Produtos apenas gerenciam.
//   R2. Item de REVENDA é PRODUTO, não SKU.
//   R3. O CÓDIGO do item é IGUAL ao código da conta (simetria estrita).
//   R4. UM item por código, UM galho por conta. Sem dimensão filial.
//
// ----------------------------------------------------------------------------
// ESCOPO: SOMENTE CAMINHO HTTP (onRecord*Request / onRecordAfter*Success).
// `$app.save()` interno — migrações, ingest, rotas de manutenção — NÃO passa
// por aqui. É o mesmo escopo de `cadastros_plano_guard.js` e é proposital:
// automação com trilha própria não é bloqueada pela UI.
// Por consequência, as rotas que inventam código são desligadas na E9, não
// "curadas" por este arquivo.
//
// ----------------------------------------------------------------------------
// POR QUE UM ARQUIVO NOVO E NÃO ESTENDER `cadastros_plano_guard.js`:
// aquele arquivo tem 7 handlers e duas responsabilidades (guard de código +
// espelho + classificação por galho). Regra da casa: feature nova = componente
// novo. O tronco é OUTRA regra e precisa poder ser desligado sozinho.
//
// ----------------------------------------------------------------------------
// ARQUITETURA: VALIDA NO BEFORE, CRIA NO AFTER.
//
// A primeira versão criava o item no BEFORE. MEDIDO e REPROVADO em 11/11 06:17:
// `$app.save(sku)` dentro do before-create da conta dispara a cadeia de hooks
// de `skus` DENTRO da transação — e o after-create de `cadastros_plano_guard`
// tenta espelhar a conta N4 que ainda não existe:
//     [tronco] B1 criou SKU codigo=3019999 id=d9iule32u50hirg
//     [cadastros_plano_guard] falha ao criar espelho: sql: no rows in result set
//     [cadastros_plano_guard plano_contas_itens create error] Failed to create record
// → o SKU nascia e a CONTA NÃO: o inverso do par atômico pretendido.
//
// Agora: o BEFORE valida TUDO (inclusive o que o item vai precisar) e o AFTER
// cria o item com a conta já persistida. A janela conta-sem-item é de
// milissegundos e é exatamente o que `/plano/garantir-itens` (E5) reconcilia.
//
// ----------------------------------------------------------------------------
// ORDEM DE EXECUÇÃO ENTRE ARQUIVOS (a dúvida da E1, resolvida por leitura):
// O PocketBase carrega hooks em ordem alfabética: `cadastros_plano_guard.js`
// antes de `plano_tronco_guard.js`. O ponto de colisão é o bloco
// "CLASSIFICAÇÃO N4" daquele arquivo, que força bools por `galho`:
//     galho = 'conta_contabil' -> destinado_venda, participa_ft, controla_estoque = false
//     galho = 'insumo'         -> destinado_venda = false
//     galho = 'produto'        -> NENHUMA restrição
// Conferido contra a MATRIZ abaixo: não há conflito em nenhuma das duas ordens.
//   - insumo_estoque: aquele arquivo só zera destinado_venda (matriz também false)
//   - produto_*: aquele arquivo não toca (matriz manda)
//   - sem_item: galho conta_contabil, arquivo zera os 3 (matriz também false)
// Logo o estado final é o da matriz em ambas as ordens.
//
// ----------------------------------------------------------------------------
// SEMÂNTICA DO CAMPO GOVERNADO: normaliza, não rejeita.
// O servidor escreve o valor da matriz e registra log. Rejeitar com 400
// transformaria bug de UI em erro incompreensível. A regra é sobre o DADO
// ficar certo. As ÚNICAS exceções que rejeitam são as que gerariam ÓRFÃO:
//   - trocar o comportamento de uma conta que já tem item de outra espécie
//   - dois itens vivos com o mesmo código
//
// LIBERADO (Fábio, 12/12/2026): a exigência de fornecedor/custo/unidade na
// CRIAÇÃO da conta de revenda foi REMOVIDA. O formulário "Nova Conta" não tem
// campo de fornecedor — era impossível satisfazer a exigência ali, e dado
// comercial pertence ao editor do produto, não ao Plano. O produto espelho
// nasce sem fornecedor/custo/unidade; preenche-se depois no editor (fluxo já
// existente, igual ao custo: média móvel das compras).
//
// Restrição JSVM Goja: NENHUMA referência a função/variável top-level dentro
// dos callbacks — toda a lógica vive INLINE, com `var`. e.next() em todo
// caminho de sucesso.

// =============================================================================
// B1 — plano_contas_itens BEFORE CREATE: a autoridade da CLASSIFICAÇÃO.
// =============================================================================
onRecordCreateRequest((e) => {
  var nivel = Number(e.record.get('nivel') || 0)
  var tipo = String(e.record.get('tipo') || '').trim()
  if (nivel !== 4 || tipo !== 'Analitica') {
    return e.next()
  }

  var comp = String(e.record.get('comportamento_item') || '').trim()
  if (!comp) {
    // Conta sem comportamento não é assunto do tronco. Os outros guards cuidam.
    return e.next()
  }

  // MATRIZ: comportamento -> o que a conta e o item valem.
  // null = EDITÁVEL pelo usuário. true/false = GOVERNADO (normalizado).
  var MATRIZ = {
    insumo_estoque: {
      cria: 'sku',
      tipo_produto: null,
      galho: 'insumo',
      destinado_venda: false,
      participa_ft: null,
      controla_estoque: true,
      apura_custo_medio: true,
      hab_lancamentos: true,
    },
    produto_venda: {
      cria: 'produto',
      tipo_produto: 'Producao',
      galho: 'produto',
      destinado_venda: true,
      // LIVRE (Fábio, 08/12/2026). Era `true` fixo e o guard inventava o valor:
      // medido na base, ZERO das 131 contas são usadas como componente de ficha.
      // Travado em true ainda impedia o caso legítimo do COMBO. Default: false.
      participa_ft: null,
      controla_estoque: false,
      apura_custo_medio: null,
      hab_lancamentos: false,
    },
    // PRODUTO PREPARADO COM FICHA (Fábio, 14/11/2026).
    //
    // Os três indicadores passam a ser LIVRES (null = o operador decide), porque
    // este comportamento cobre dois casos opostos que a matriz não separa:
    //   - preparado de VENDA   (pizza, prato, sobremesa, gelato) -> destinado a venda
    //   - preparado SEM venda  (Caprese, base, molho)            -> não destinado
    // e "participa de FT" idem: preparado final tem ficha mas NÃO entra como
    // ingrediente de outra ficha.
    //
    // DEFAULTS (a tela aplica ao criar; aqui só não governamos o valor):
    //   destinado_venda  = true
    //   controla_estoque = false
    //   participa_ft     = false
    //
    // Antes: destinado_venda=false e participa_ft=true travados — a tela impedia
    // o operador de marcar o caso real de cada conta.
    produto_preparado: {
      cria: 'produto',
      tipo_produto: 'Producao',
      galho: 'produto',
      destinado_venda: null,
      participa_ft: null,
      controla_estoque: null,
      apura_custo_medio: null,
      hab_lancamentos: false,
    },
    produto_revenda: {
      cria: 'produto',
      tipo_produto: 'Revenda',
      galho: 'produto',
      destinado_venda: true,
      // LIVRE (Fábio, 08/12/2026). Mesma lógica do produto_venda: os 5 ativos
      // estavam `true` por imposição da matriz, não por uso. O caso existe
      // (Kit Talher Descartável é embalagem em MPP EMBALAGENS), então decide
      // o operador. Default: false.
      participa_ft: null,
      controla_estoque: true,
      apura_custo_medio: true,
      hab_lancamentos: true,
    },
    sem_item: {
      cria: null,
      tipo_produto: null,
      galho: 'conta_contabil',
      destinado_venda: false,
      participa_ft: false,
      controla_estoque: false,
      apura_custo_medio: null,
      hab_lancamentos: null,
    },
  }

  var regra = MATRIZ[comp]
  if (!regra) {
    throw new BadRequestError(
      'Comportamento "' + comp + '" não existe na matriz do Tronco. Regra do Tronco.',
    )
  }

  // ---- normaliza galho e bools (o servidor manda; a UI só reflete) ----
  e.record.set('galho', regra.galho)
  if (regra.destinado_venda !== null) e.record.set('destinado_venda', regra.destinado_venda)
  if (regra.participa_ft !== null) e.record.set('participa_ft', regra.participa_ft)
  if (regra.controla_estoque !== null) e.record.set('controla_estoque', regra.controla_estoque)
  if (regra.apura_custo_medio !== null) e.record.set('apura_custo_medio', regra.apura_custo_medio)
  if (regra.hab_lancamentos !== null) e.record.set('habilita_lancamentos', regra.hab_lancamentos)

  if (regra.cria === null) {
    return e.next() // sem_item: a conta vive, o item não
  }

  // ---- R3: o código do item é o da conta ----
  var codigo = Number(e.record.get('codigo') || 0)
  if (!codigo || isNaN(codigo)) {
    return e.next() // plano_contas_itens.js já valida codigo positivo
  }

  // ---- compatibilidade com item já existente (não cria no BEFORE) ----
  //
  // CORRIGIDO EM 11/11/2026 (Béchamel 3013605): a versão anterior tratava
  // "registro existe" como "item vivo". `findFirstRecordByData` NÃO filtra
  // `ativo`, então um item INATIVO contava como ativo e o guard acusava
  // duplicado onde não havia. Medido na base: 420 códigos presentes nas duas
  // coleções, ZERO com SKU e produto ativos ao mesmo tempo — e ainda assim
  // 414 contas N4 ativas eram recusadas por "SKU E produto ativos".
  //
  // Agora a regra olha o que a mensagem sempre disse: item ATIVO.
  // `prodExistente` continua SEM filtro de propósito: o TIPO do produto é
  // imutável mesmo quando ele está inativo, então a checagem de tipo lá
  // embaixo precisa enxergar o registro morto (senão nasceria um duplicado).
  var skuExistente = null
  try {
    var recSku = $app.findFirstRecordByData('skus', 'codigo', codigo)
    skuExistente = recSku && recSku.get('ativo') === true ? recSku : null
  } catch (_) {
    skuExistente = null
  }
  var prodExistente = null
  try {
    prodExistente = $app.findFirstRecordByData('produtos', 'codigo', codigo)
  } catch (_) {
    prodExistente = null
  }
  var prodAtivo = prodExistente && prodExistente.get('ativo') === true ? prodExistente : null

  if (skuExistente && prodAtivo) {
    throw new BadRequestError(
      'O código ' +
        codigo +
        ' já tem SKU E produto ativos ao mesmo tempo. Um item, um código (R4). ' +
        'Resolva o duplicado antes de criar a conta. Regra do Tronco.',
    )
  }

  if (regra.cria === 'sku' && prodAtivo) {
    throw new BadRequestError(
      'O código ' +
        codigo +
        ' já tem um PRODUTO vinculado e esta conta pede INSUMO. ' +
        'Um item não vira outro: use a conta do produto ou crie uma conta nova. Regra do Tronco.',
    )
  }

  if (regra.cria === 'produto') {
    if (skuExistente) {
      throw new BadRequestError(
        'O código ' +
          codigo +
          ' já tem um SKU (insumo) vinculado e esta conta pede PRODUTO. ' +
          'Um item não vira outro: use a conta do insumo ou crie uma conta nova. Regra do Tronco.',
      )
    }
    if (prodExistente) {
      var tipoExist = String(prodExistente.get('tipo') || '').trim()
      if (tipoExist && tipoExist !== regra.tipo_produto) {
        throw new BadRequestError(
          'O código ' +
            codigo +
            ' já tem produto do tipo ' +
            tipoExist +
            ', mas esta conta pede ' +
            regra.tipo_produto +
            '. O tipo do produto é imutável — use a conta correta ou crie outra. Regra do Tronco.',
        )
      }
    }
  }

  // ---- REVENDA: LIBERADO (Fábio, 12/12/2026) — o Plano NÃO exige mais
  // fornecedor/custo/unidade na criação da conta. O formulário "Nova Conta"
  // nem tem campo de fornecedor: exigir ali era travar um fluxo impossível de
  // satisfazer. O produto espelho nasce SEM dado de compra (igual ao custo,
  // liberado antes — média móvel das compras); o fornecedor e a unidade são
  // preenchidos depois no EDITOR DO PRODUTO, que é onde dado comercial vive.
  //
  // O campo de transporte permanece: se por qualquer via o cliente mandar
  // `revenda_fornecedor` / `revenda_custo` / `revenda_unidade` (body ou campo
  // da conta), o AFTER (B4) ainda repassa ao produto — dado informado é dado
  // gravado. Só não é mais OBRIGATÓRIO.
  if (regra.tipo_produto === 'Revenda' && !prodExistente) {
    var body = {}
    try {
      var reqInfo = e.requestInfo ? e.requestInfo() : null
      body = (reqInfo && reqInfo.body) || {}
    } catch (_) {
      body = {}
    }
    var fornecedorEscolhido = String(
      body.fornecedor_revenda || e.record.get('revenda_fornecedor') || body.fornecedor || '',
    ).trim()
    var custoEscolhido = Number(
      body.custo_compra !== undefined && body.custo_compra !== null && body.custo_compra !== ''
        ? body.custo_compra
        : e.record.get('revenda_custo') || 0,
    )
    var unidadeEscolhida = String(
      body.unidade_compra_revenda || e.record.get('revenda_unidade') || body.unidade_compra || '',
    ).trim()

    // fixa no registro para o AFTER ler (o body não chega lá); vazio = vazio
    if (fornecedorEscolhido) e.record.set('revenda_fornecedor', fornecedorEscolhido)
    if (custoEscolhido && !isNaN(custoEscolhido) && custoEscolhido > 0) {
      e.record.set('revenda_custo', custoEscolhido)
    }
    if (unidadeEscolhida) e.record.set('revenda_unidade', unidadeEscolhida)
  }

  console.log('[tronco] B1 classificou codigo=' + codigo + ' comportamento=' + comp)
  return e.next()
}, 'plano_contas_itens')

// =============================================================================
// B2 — plano_contas_itens BEFORE UPDATE: o comportamento pode mudar de valor,
// mas não pode TROCAR DE ESPÉCIE numa conta que já tem item vivo.
// =============================================================================
onRecordUpdateRequest((e) => {
  var nivel = Number(e.record.get('nivel') || 0)
  var tipo = String(e.record.get('tipo') || '').trim()
  if (nivel !== 4 || tipo !== 'Analitica') {
    return e.next()
  }

  var compNovo = String(e.record.get('comportamento_item') || '').trim()
  if (!compNovo) {
    return e.next()
  }

  // QUEM MANDA É O TOGGLE (Fábio, 09/12/2026).
  //
  // A matriz é o DESENHO da regra: ela parametriza o item na CRIAÇÃO e na
  // TROCA de comportamento. Depois disso, o valor gravado pelo operador é
  // soberano — inclusive quando diverge da matriz (caso real: a conta 3012807
  // Lenha, `insumo_estoque` com habilita_lancamentos=false, escolha legítima).
  //
  // DEFEITO CORRIGIDO AQUI: este bloco reescrevia os 5 campos em TODA
  // atualização, sem comparar o comportamento antigo. Consequência medida: o
  // form enviava o valor do banco e o hook sobrescrevia com a matriz logo em
  // seguida — abrir e salvar a Lenha a promovia a habilita_lancamentos=true em
  // silêncio, sem a tela avisar e sem o operador pedir.
  //
  // Agora a normalização só acontece quando o comportamento MUDA (ou quando a
  // conta ainda não tinha comportamento). Atualização de qualquer outro campo
  // preserva o toggle como está.
  var compAntigo = ''
  try {
    if (typeof e.record.original === 'function' && e.record.original()) {
      compAntigo = String(e.record.original().get('comportamento_item') || '').trim()
    }
  } catch (_) {
    compAntigo = ''
  }

  var ESPECIE = {
    insumo_estoque: 'sku',
    produto_venda: 'produto',
    produto_preparado: 'produto',
    produto_revenda: 'produto',
    sem_item: null,
  }
  var GALHO = {
    insumo_estoque: 'insumo',
    produto_venda: 'produto',
    produto_preparado: 'produto',
    produto_revenda: 'produto',
    sem_item: 'conta_contabil',
  }

  var especieNova = ESPECIE[compNovo]
  if (especieNova === undefined) {
    throw new BadRequestError(
      'Comportamento "' + compNovo + '" não existe na matriz do Tronco. Regra do Tronco.',
    )
  }

  // sem_item: downgrade seguro — preserva o item, limpa o comportamento.
  // (mesma semântica do PASSO 3 do service do front)
  if (compNovo === 'sem_item') {
    e.record.set('galho', 'conta_contabil')
    e.record.set('destinado_venda', false)
    e.record.set('participa_ft', false)
    e.record.set('controla_estoque', false)
    console.log('[tronco] B2 sem_item: item existente PRESERVADO conta=' + e.record.id)
    return e.next()
  }

  e.record.set('galho', GALHO[compNovo])

  var codigo = Number(e.record.get('codigo') || 0)
  // CORRIGIDO EM 11/11/2026 — ver comentário longo no B1.
  // "Item vivo" = registro com ativo === true. Um item inativo é resíduo e
  // NÃO impede a conta de salvar; quem o reativa/reaproveita é o B4/B4b.
  var temSku = false
  var temProd = false
  try {
    var recSkuUp = $app.findFirstRecordByData('skus', 'codigo', codigo)
    temSku = !!(recSkuUp && recSkuUp.get('ativo') === true)
  } catch (_) {}
  try {
    var recProdUp = $app.findFirstRecordByData('produtos', 'codigo', codigo)
    temProd = !!(recProdUp && recProdUp.get('ativo') === true)
  } catch (_) {}
  if (temSku && temProd) {
    throw new BadRequestError(
      'O código ' +
        codigo +
        ' tem SKU E produto ativos ao mesmo tempo. Um item, um código (R4). ' +
        'Resolva o duplicado antes de mudar o comportamento. Regra do Tronco.',
    )
  }

  // TROCA DE ESPÉCIE — escopo CORRIGIDO em 11/11/2026 (Béchamel 3013605).
  //
  // A versão anterior barrava sempre que existisse um item vivo da OUTRA
  // espécie, mesmo quando a conta nunca viveu nele. Consequência medida:
  // salvar o Béchamel (conta de PRODUTO, produto inativo, SKU órfão ATIVO)
  // respondia "já tem um INSUMO vinculado" — a conta era recusada por causa
  // de um resíduo que ela nem referencia.
  //
  // A regra agora olha o que a conta REALMENTE referencia (`origem_tipo`):
  // só é troca de espécie quando a conta está presa ao item da outra coleção.
  // Item vivo não referenciado é resíduo; quem o resolve é a limpeza de pares,
  // não o bloqueio da tela.
  var origemAtual = String(
    (e.record.getString ? e.record.getString('origem_tipo') : e.record.get('origem_tipo')) || '',
  ).trim()

  if (especieNova === 'sku' && temProd && origemAtual === 'produto') {
    throw new BadRequestError(
      'Esta conta (' +
        codigo +
        ') já tem um PRODUTO vinculado. Um item não vira outro: desative o produto ' +
        'ou crie a conta nova. Regra do Tronco.',
    )
  }
  if (especieNova === 'produto' && temSku && origemAtual === 'insumo') {
    throw new BadRequestError(
      'Esta conta (' +
        codigo +
        ') já tem um INSUMO (SKU) vinculado. Um item não vira outro: desative o insumo ' +
        'ou crie a conta nova. Regra do Tronco.',
    )
  }
  if (especieNova === 'produto' && temSku) {
    console.log(
      '[tronco] atenção: conta ' +
        codigo +
        ' é de produto mas existe SKU ATIVO órfão (não referenciado). ' +
        'Item preservado; o par duplicado precisa de limpeza.',
    )
  }
  if (especieNova === 'sku' && temProd) {
    console.log(
      '[tronco] atenção: conta ' +
        codigo +
        ' é de insumo mas existe produto ATIVO órfão (não referenciado). ' +
        'Item preservado; o par duplicado precisa de limpeza.',
    )
  }

  // normaliza os bools como no create (o item já existe ou vai nascer pela E6)
  // produto_preparado: os TRÊS são livres (null = não governa).
  // (Fábio, 14/11/2026) Este comportamento cobre dois casos opostos — preparado
  // de VENDA (pizza, prato, sobremesa, gelato) e preparado SEM venda (Caprese,
  // base, molho) — e o preparado final tem ficha própria mas NÃO entra como
  // ingrediente de outra ficha. Antes: dv=false e pf=true travados, e o B2
  // REVERTIA toda tentativa do operador de marcar o caso real.
  // Defaults de tela ao criar: dv=true · ce=false · pf=false.
  // produto_venda / produto_revenda: participa_ft passa a ser LIVRE (Fábio,
  // 08/12/2026) — era `true` fixo e o guard inventava o valor em 131 + 5 contas.
  // O default de tela é false; aqui só paramos de governar.
  var M2 = {
    insumo_estoque: { dv: false, pf: null, ce: true, acm: true, hl: true },
    produto_venda: { dv: true, pf: null, ce: false, acm: null, hl: false },
    produto_preparado: { dv: null, pf: null, ce: null, acm: null, hl: false },
    produto_revenda: { dv: true, pf: null, ce: true, acm: true, hl: true },
  }[compNovo]
  if (M2 && compNovo !== compAntigo) {
    if (M2.dv !== null) e.record.set('destinado_venda', M2.dv)
    if (M2.pf !== null) e.record.set('participa_ft', M2.pf)
    if (M2.ce !== null) e.record.set('controla_estoque', M2.ce)
    if (M2.acm !== null) e.record.set('apura_custo_medio', M2.acm)
    if (M2.hl !== null) e.record.set('habilita_lancamentos', M2.hl)
  }

  console.log(
    '[tronco] B2 comportamento -> ' + compNovo + ' conta=' + e.record.id + ' codigo=' + codigo,
  )
  return e.next()
}, 'plano_contas_itens')

// =============================================================================
// B4 — plano_contas_itens AFTER CREATE: CRIA o item (se faltar), grava o
// espelho por CÓDIGO. Idempotente. Se falhar, `/plano/garantir-itens` religa.
// =============================================================================
onRecordAfterCreateSuccess((e) => {
  e.next()
  try {
    var nivel = Number(e.record.get('nivel') || 0)
    if (nivel !== 4) {
      return
    }
    var comp = String(e.record.get('comportamento_item') || '').trim()
    if (!comp || comp === 'sem_item') {
      return
    }
    var codigo = Number(e.record.get('codigo') || 0)
    if (!codigo) {
      return
    }

    var especie = comp === 'insumo_estoque' ? 'sku' : 'produto'
    var TIPO = {
      produto_venda: 'Producao',
      produto_preparado: 'Producao',
      produto_revenda: 'Revenda',
    }
    var nome = String(e.record.get('nome') || '').trim()
    var contaPaiId = String(e.record.get('conta_pai') || '').trim()

    // ---- item já existe? ----
    var item = null
    try {
      item =
        especie === 'sku'
          ? $app.findFirstRecordByData('skus', 'codigo', codigo)
          : $app.findFirstRecordByData('produtos', 'codigo', codigo)
    } catch (_) {
      item = null
    }

    if (item) {
      // reutiliza / reativa e garante o pai
      try {
        item.set('ativo', true)
        if (contaPaiId) item.set('plano_conta_pai', contaPaiId)
        $app.save(item)
      } catch (errRe) {
        console.error('[plano_tronco_guard] B4 reutilizar falhou: ' + String(errRe))
      }
      console.log('[tronco] B4 reutilizou ' + especie + ' codigo=' + codigo + ' id=' + item.id)
    } else {
      // ---- cria ----
      if (especie === 'sku') {
        var skusCol = $app.findCollectionByNameOrId('skus')
        var sku = new Record(skusCol)
        sku.set('codigo', codigo)
        sku.set('item', nome)
        sku.set('ativo', true)
        if (contaPaiId) sku.set('plano_conta_pai', contaPaiId)
        sku.set('conta_estoque', true)
        sku.set('custo', 0)
        sku.set('estoque_minimo', 0)
        sku.set('estoque_atual', 0)
        try {
          var nat = $app.findFirstRecordByFilter('naturezas', 'nome = "Insumo"')
          if (nat) sku.set('natureza', nat.id)
        } catch (_) {}
        try {
          var fil = $app.findFirstRecordByFilter('filiais', 'ativa = true')
          if (fil) sku.set('filial_id', fil.id)
        } catch (_) {}
        $app.save(sku)
        item = sku
        console.log('[tronco] B4 criou SKU codigo=' + codigo + ' id=' + sku.id)
      } else {
        var tipoProd = TIPO[comp] || 'Producao'
        var prodsCol = $app.findCollectionByNameOrId('produtos')
        var prod = new Record(prodsCol)
        prod.set('codigo', codigo)
        prod.set('nome', nome)
        prod.set('tipo', tipoProd)
        prod.set('ativo', true)
        prod.set('origem', 'Interno')
        if (contaPaiId) prod.set('plano_conta_pai', contaPaiId)
        try {
          var filP = $app.findFirstRecordByFilter('filiais', 'ativa = true')
          if (filP) prod.set('filial_id', filP.id)
        } catch (_) {}
        if (tipoProd === 'Revenda') {
          // o body NÃO chega no after: lê o que o B1 fixou no registro da conta.
          // LIBERADO (Fábio, 12/12/2026): grava SÓ o que foi informado — o
          // produto espelho nasce sem fornecedor/custo/unidade quando a conta
          // não trouxe nada; preenche-se depois no editor do produto.
          var rForn = String(e.record.get('revenda_fornecedor') || '')
          if (rForn) prod.set('fornecedor', rForn)
          var rCusto = Number(e.record.get('revenda_custo') || 0)
          if (rCusto > 0) prod.set('custo_compra', rCusto)
          var rUnid = String(e.record.get('revenda_unidade') || '')
          if (rUnid) prod.set('unidade_compra', rUnid)
        }
        $app.save(prod)
        item = prod
        console.log(
          '[tronco] B4 criou PRODUTO codigo=' + codigo + ' tipo=' + tipoProd + ' id=' + prod.id,
        )
      }
    }

    // ---- espelho por CÓDIGO ----
    if (item) {
      e.record.set('origem_tipo', especie === 'sku' ? 'insumo' : 'produto')
      e.record.set('origem_id', String(item.id || ''))
      $app.save(e.record)
      console.log(
        '[tronco] B4 espelho gravado conta=' + e.record.id + ' codigo=' + codigo + ' -> ' + especie,
      )
    }
  } catch (errB4) {
    console.error(
      '[plano_tronco_guard] B4 FALHOU conta=' +
        String(e.record.id || '') +
        ' codigo=' +
        String(e.record.get('codigo') || '') +
        ': ' +
        String(errB4) +
        ' — rode POST /backend/v1/plano/garantir-itens para reconciliar',
    )
  }
}, 'plano_contas_itens')

// =============================================================================
// B4b — AFTER UPDATE: religa espelho quando o comportamento passa a exigir item
// numa conta que ainda não tem. (A E6 usa exatamente esta porta.)
// =============================================================================
onRecordAfterUpdateSuccess((e) => {
  e.next()
  try {
    var nivel = Number(e.record.get('nivel') || 0)
    if (nivel !== 4) {
      return
    }
    var comp = String(e.record.get('comportamento_item') || '').trim()
    if (!comp || comp === 'sem_item') {
      return
    }
    var codigo = Number(e.record.get('codigo') || 0)
    if (!codigo) {
      return
    }
    var especie = comp === 'insumo_estoque' ? 'sku' : 'produto'
    var item = null
    try {
      item =
        especie === 'sku'
          ? $app.findFirstRecordByData('skus', 'codigo', codigo)
          : $app.findFirstRecordByData('produtos', 'codigo', codigo)
    } catch (_) {
      item = null
    }
    if (!item) {
      return
    }
    var origemAtual = String(e.record.get('origem_id') || '').trim()
    if (origemAtual === String(item.id || '')) {
      return // já correto
    }
    e.record.set('origem_tipo', especie === 'sku' ? 'insumo' : 'produto')
    e.record.set('origem_id', String(item.id || ''))
    $app.save(e.record)
    console.log('[tronco] B4b espelho religado conta=' + e.record.id + ' codigo=' + codigo)
  } catch (errB4b) {
    console.error('[plano_tronco_guard] B4b falhou: ' + String(errB4b))
  }
}, 'plano_contas_itens')

// =============================================================================
// B3 — skus / produtos BEFORE CREATE: barreira final do caminho HTTP.
// Exige conta N4 de mesmo código. Se a conta JÁ declara um comportamento,
// ele tem de ser compatível com a coleção — senão 400.
//
// COMPATIBILIDADE: quando a conta ainda não tem comportamento_item, o create é
// PERMITIDO. É a janela do fluxo antigo do front (o service grava o
// comportamento DEPOIS de criar o item) e de imports legítimos. Comportamento
// vazio não contradiz nada; comportamento preenchido e incompatível, sim.
// A E8 corrige o front e essa janela deixa de ser usada.
// =============================================================================
// =============================================================================
// B5 — NOME É ESPELHO DO PLANO (Fábio, 09/12/2026)
//
// A regra: `skus.item` e `produtos.nome` NÃO são escolha do item. O nome vem
// da conta de MESMO CÓDIGO. A tela já é somente-leitura; este hook é a trava
// do caminho HTTP — sem ele, script, importação ou API grava nome divergente
// e ninguém vê.
//
// COMPORTAMENTO `false` FIXO (não `null`): não é campo livre. Só o Plano mudar
// altera o nome do item — e quando o Plano muda, quem escreve é o outro hook
// (plano_contas_itens, propagação), que passa por `$app.save` interno e NÃO
// dispara hook de request. Por isso não há laço.
//
// ESCOPO: só quando a CONTA JÁ EXISTE (mesmo código). É exatamente o caso do
// item nascido do Plano. Se a conta não existe, o cadastros_plano_guard.js
// já rejeita antes com a regra CAD-PLANO-CHAVE — não é assunto deste hook.
// =============================================================================
onRecordUpdateRequest((e) => {
  try {
    const codigo = Number(e.record.get('codigo') || 0)
    if (!codigo || isNaN(codigo)) {
      return e.next()
    }
    const nomeNovo = String(e.record.getString('item') || '').trim()

    // só valida quando o nome está de fato sendo escrito
    let nomeAntigo = ''
    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        nomeAntigo = String(e.record.original().getString('item') || '').trim()
      } else {
        const atual = $app.findRecordById('skus', e.record.id)
        nomeAntigo = String(atual.getString('item') || '').trim()
      }
    } catch (_) {
      nomeAntigo = ''
    }
    if (nomeAntigo && nomeNovo === nomeAntigo) {
      return e.next()
    }

    let conta = null
    try {
      conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
    } catch (_) {
      conta = null
    }
    if (!conta) {
      return e.next()
    }
    const nomeConta = String(conta.getString('nome') || '').trim()
    if (nomeConta && nomeNovo !== nomeConta) {
      throw new BadRequestError(
        'O nome do insumo é espelho do Plano de Contas e não pode ser alterado aqui. ' +
          'A conta ' +
          codigo +
          ' se chama "' +
          nomeConta +
          '". Altere o nome na conta. Regra do Tronco.',
      )
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[plano_tronco_guard B5 skus] erro inesperado:', err)
  }
  return e.next()
}, 'skus')

onRecordUpdateRequest((e) => {
  try {
    const codigo = Number(e.record.get('codigo') || 0)
    if (!codigo || isNaN(codigo)) {
      return e.next()
    }
    const nomeNovo = String(e.record.getString('nome') || '').trim()

    let nomeAntigo = ''
    try {
      if (typeof e.record.original === 'function' && e.record.original()) {
        nomeAntigo = String(e.record.original().getString('nome') || '').trim()
      } else {
        const atual = $app.findRecordById('produtos', e.record.id)
        nomeAntigo = String(atual.getString('nome') || '').trim()
      }
    } catch (_) {
      nomeAntigo = ''
    }
    if (nomeAntigo && nomeNovo === nomeAntigo) {
      return e.next()
    }

    let conta = null
    try {
      conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
    } catch (_) {
      conta = null
    }
    if (!conta) {
      return e.next()
    }
    const nomeConta = String(conta.getString('nome') || '').trim()
    if (nomeConta && nomeNovo !== nomeConta) {
      throw new BadRequestError(
        'O nome do produto é espelho do Plano de Contas e não pode ser alterado aqui. ' +
          'A conta ' +
          codigo +
          ' se chama "' +
          nomeConta +
          '". Altere o nome na conta. Regra do Tronco.',
      )
    }
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[plano_tronco_guard B5 produtos] erro inesperado:', err)
  }
  return e.next()
}, 'produtos')

onRecordCreateRequest((e) => {
  var codigo = Number(e.record.get('codigo') || 0)
  if (!codigo || isNaN(codigo)) {
    return e.next()
  }
  var conta = null
  try {
    conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
  } catch (_) {
    conta = null
  }
  if (!conta) {
    return e.next() // cadastros_plano_guard.js já rejeita com a regra CAD-PLANO-CHAVE
  }
  var comp = String(conta.get('comportamento_item') || '').trim()
  if (!comp) {
    return e.next()
  }
  if (comp === 'sem_item') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' está marcada como "sem item vinculado" e não pode receber um insumo. ' +
        'Mude o comportamento da conta antes. Regra do Tronco.',
    )
  }
  if (comp !== 'insumo_estoque') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' tem comportamento "' +
        comp +
        '" (produto), mas este cadastro é de INSUMO. ' +
        'Cadastre em Produtos, ou mude a conta. Regra do Tronco.',
    )
  }
  return e.next()
}, 'skus')

onRecordCreateRequest((e) => {
  var codigo = Number(e.record.get('codigo') || 0)
  if (!codigo || isNaN(codigo)) {
    return e.next()
  }
  var conta = null
  try {
    conta = $app.findFirstRecordByData('plano_contas_itens', 'codigo', codigo)
  } catch (_) {
    conta = null
  }
  if (!conta) {
    return e.next()
  }
  var comp = String(conta.get('comportamento_item') || '').trim()
  if (!comp) {
    return e.next()
  }
  if (comp === 'sem_item') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' está marcada como "sem item vinculado" e não pode receber um produto. ' +
        'Mude o comportamento da conta antes. Regra do Tronco.',
    )
  }
  if (comp === 'insumo_estoque') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' tem comportamento "insumo" e este cadastro é de PRODUTO. ' +
        'Cadastre em Insumos, ou mude a conta. Regra do Tronco.',
    )
  }
  var tipoProd = String(e.record.get('tipo') || '').trim()
  if (comp === 'produto_revenda' && tipoProd !== 'Revenda') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' é de REVENDA: o produto tem de ser do tipo Revenda (recebeu ' +
        tipoProd +
        '). Regra do Tronco.',
    )
  }
  if ((comp === 'produto_venda' || comp === 'produto_preparado') && tipoProd !== 'Producao') {
    throw new BadRequestError(
      'A conta ' +
        codigo +
        ' é de produto produzido: o tipo tem de ser Producao (recebeu ' +
        tipoProd +
        '). Para revenda existe o comportamento produto_revenda. Regra do Tronco.',
    )
  }
  return e.next()
}, 'produtos')
