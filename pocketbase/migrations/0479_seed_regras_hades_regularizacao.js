/// <reference path="../pb_data/types.d.ts" />

// 0479_seed_regras_hades_regularizacao.js
//
// REGULARIZAÇÃO DO REINO DE HADES — 08/12/2026
//
// POR QUÊ: entre 22/11 e 08/12/2026 o sistema recebeu ~25 versões publicadas
// (v0.0.2204 → v0.0.2370) e apenas 2 geraram regra no regras_negocio. O mandato
// do dono (17/10/2026) — "feature nova sem regra registrada = trabalho
// incompleto" — foi rompido por três semanas. Esta migração fecha a fila.
//
// ESCOPO: 8 regras de negócio decididas e implementadas no período, que estavam
// vivas só no código. São DADO/QUANDO/ENTÃO de comportamento, não pegadinha
// técnica (estas ficam na skill siggsd-hades-regras-negocio).
//
// IDEMPOTENTE: busca por (modulo + titulo); só insere o que não existe.
// Rodar 2× não cria nada na segunda vez.
//
// Atenção JSVM: countRecords NÃO aceita params neste runtime — usar
// findRecordsByFilter com os params e medir .length.

migrate(
  (app) => {
    const COL = 'regras_negocio'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error('[0479] Abortado: coleção ' + COL + ' não existe.')
    }
    if (!col.fields.getByName('modulo')) {
      throw new Error('[0479] Abortado: campo "modulo" não existe em ' + COL + '.')
    }
    if (!col.fields.getByName('titulo')) {
      throw new Error('[0479] Abortado: campo "titulo" não existe em ' + COL + '.')
    }

    const totalAntes = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length

    const REGRAS = [
      {
        modulo: 'Cadastros',
        titulo: 'Catálogo único: filial é disponibilidade, não dono do cadastro',
        regra:
          'DADO que o cadastro de SKU, produto e conta é ÚNICO para todas as filiais,\n' +
          'QUANDO uma entidade precisa existir em mais de uma filial,\n' +
          'ENTÃO a filial é expressa no campo `filiais` (lista de disponibilidade) e NUNCA por um segundo cadastro ou por `filial_id` como dono. O item que muda de papel por filial (ex.: Base Pizza produzida na SD e comprada pelo Spazio) continua sendo UM item, com de-para na transferência — não se flexibiliza a chave única para criar exceção.',
      },
      {
        modulo: 'Cadastros',
        titulo: 'Categoria e Grupo do item espelham o Plano de Contas',
        regra:
          'DADO que a categoria do produto e o grupo do insumo são derivados do Plano Gerencial de Contas,\n' +
          'QUANDO a tela de cadastro exibe esses campos,\n' +
          'ENTÃO eles são ESPELHO somente-leitura do plano (categoria = conta N3 pai; grupo = cod_grupo N3) e nunca texto livre. Não existe opção de categoria que não exista no Plano, e o front nunca forja nomes de grupo. A tela de cadastro nunca aceita digitar categoria/grupo à mão.',
      },
      {
        modulo: 'Cadastros',
        titulo: 'Agrupamento de nomes tem duas portas e ignora sufixo de perfil',
        regra:
          'DADO dois nomes de favorecido na base,\n' +
          'QUANDO se avalia se são a mesma pessoa,\n' +
          'ENTÃO agrupa se similaridade Dice >= 0.85 OU se um é contenção de tokens do outro após remover o sufixo de perfil entre parênteses (ex.: "(Func)", "(funcionario)", "(Freelancer)"). A segunda porta existe porque o sufixo derruba o Dice abaixo do limite e deixava nomes idênticos separados — causa medida de 1.559 vendas em nome de cadastro inativo.',
      },
      {
        modulo: 'Ficha Tecnica',
        titulo: 'Componente entra na ficha pelo USO, não pela natureza da conta',
        regra:
          'DADO o seletor de componentes de uma ficha técnica,\n' +
          'QUANDO se decide quais itens oferecer,\n' +
          'ENTÃO a régua é: conta pai do tipo MPP (Matéria-Prima Processada) OU a conta marcada com `participa_ft = true`. `participa_ft` é derivado do USO REAL (conta que aparece em alguma ficha em produto_insumos), nunca de opinião. NÃO servem como critério: `destinado_venda` (dado errado na base), "não vendido" (deixaria 96 pizzas individuais passarem) ou o próprio `participa_ft` sem backfill — foi a régua que derrubou o seletor de 366 para 219 insumos com 0 de 186 componentes quebrados.',
      },
      {
        modulo: 'Ficha Tecnica',
        titulo: 'Componente precisa estar em qualquer filial do pai, não na filial da ficha',
        regra:
          'DADO uma ficha técnica de produto que existe em mais de uma filial,\n' +
          'QUANDO o seletor busca componentes disponíveis,\n' +
          'ENTÃO o filtro é a UNIÃO das filiais do produto pai (`filiais ?~ união`), nunca o `filial_id` único do produto. Passar uma filial só escondia o componente que existe em outra filial do mesmo pai — causa medida de 119 de 186 componentes invisíveis.',
      },
      {
        modulo: 'Pessoal',
        titulo: 'A marca de apontamento é ADITIVA: financeiro e livro ao mesmo tempo',
        regra:
          'DADO um lançamento marcado com `aponta_folha = true`,\n' +
          'QUANDO ele é gravado,\n' +
          'ENTÃO ele continua existindo no financeiro (caixa) E passa a existir no livro (competência da folha). A marca nunca remove o fato do financeiro. O destino é derivado do perfil do favorecido (`aponta_folha_destino`): Funcionário (com ou sem Freelancer) vai para "funcionario"; só Freelancer vai para "freelancer". Marca sem favorecido elegível é 400 — marca sem pessoa é dado que mente.',
      },
      {
        modulo: 'Pessoal',
        titulo: 'Competência do fato e competência da apuração são campos diferentes',
        regra:
          'DADO um lançamento que compõe folha,\n' +
          'QUANDO se lê a competência,\n' +
          'ENTÃO `data_competencia` = quando o FATO ocorreu (imutável, sempre preenchida), e `competencia_apuracao` = em qual folha o fato entra (opcional, editável à mão, vazio = usa a do fato). A leitura é OR: usa `competencia_apuracao` quando existe, senão `data_competencia`. Um campo só não serve para os dois papéis — foi o erro da mig 0466, que deixou 494 de 589 fatos com competência vazia.',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Conta Pgto herda a padrão da filial só quando a forma é compatível',
        regra:
          'DADO um lançamento com a conta de pagamento vazia,\n' +
          'QUANDO o usuário escolhe a Forma Pgto,\n' +
          'ENTÃO a `conta_padrao` da filial é herdada SOMENTE se a forma for compatível (PIX, Transferência, Débito Automático, Boleto — e cartão de débito na BSide). Cartão de Crédito, Dinheiro e Cartão de Débito ficam VAZIOS. Conta escolhida à mão nunca é sobrescrita, e a herança só acontece com o campo vazio.',
      },
    ]

    let criadas = 0
    let jaExistiam = 0

    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      // Idempotência: chave natural (modulo + titulo)
      const existentes = app.findRecordsByFilter(COL, 'modulo = {:m} && titulo = {:t}', '', 1, 0, {
        m: r.modulo,
        t: r.titulo,
      })
      if (existentes && existentes.length > 0) {
        jaExistiam++
        continue
      }

      const rec = new Record(col)
      rec.set('modulo', r.modulo)
      rec.set('titulo', r.titulo)
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', 'v0.0.2373, regularização do Hades 08/12/2026 (mig 0479)')
      app.save(rec)
      criadas++
    }

    const totalDepois = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length

    console.log(
      '[0479] criadas=' +
        criadas +
        ' | ja_existiam=' +
        jaExistiam +
        ' | total ' +
        totalAntes +
        ' -> ' +
        totalDepois,
    )

    if (totalDepois !== totalAntes + criadas) {
      throw new Error(
        '[0479] Contagem não fecha: antes ' +
          totalAntes +
          ' + criadas ' +
          criadas +
          ' = ' +
          (totalAntes + criadas) +
          ', depois ' +
          totalDepois,
      )
    }
  },
  (app) => {
    console.log('[0479] revert: no-op intencional (seed aditivo de regras).')
  },
)
