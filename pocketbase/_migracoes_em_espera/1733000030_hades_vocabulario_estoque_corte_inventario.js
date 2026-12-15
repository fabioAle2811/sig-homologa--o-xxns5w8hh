/// <reference path="../pb_data/types.d.ts" />

// 1733000030_hades_vocabulario_estoque_corte_inventario.js
//
// CERBERO RULES SYNC da fase 1 da frente Lista de Compras (14/12/2026).
// Decisões do dono nesta data, registradas no Hades antes de qualquer código que
// dependa delas:
//
//   1. Vocabulário de movimentos de estoque (Compra, Venda, Consumo, Transferência,
//      Correção, Perda, Estorno, Inventário; Contagem Semanal não é movimento).
//   2. Inventário (contagem Mensal) é o ÚNICO movimento arbitrado.
//   3. Corte do inventário: casa fechada, entre o último dia útil do mês e o primeiro
//      movimento do dia útil seguinte; movimento com dia <= dia do inventário é
//      absorvido pelo contado.
//   4. Contagem Semanal não movimenta estoque.
//   5. Nenhuma rotina resolve filial por nome — sempre pelo id do cadastro Filiais.
//
// E ATUALIZA, no lugar onde ela vive, a régua de derivação do saldo (regra de 0374,
// "Saldo de estoque é derivado do filme, por filial") para incluir a âncora do
// inventário, o corte e o tipo correcao. A rota que aplica essa régua em lote é
// pocketbase/hooks/estoque_saldos_filial_endpoint.js (somente leitura).
//
// O que está em implantação (fases 2 e 3) vem dito no próprio texto da regra, para
// que nenhum agente leia a regra como descrição do comportamento atual do código.
//
// IDEMPOTENTE por (modulo + titulo). Down remove só o que esta migração criou e
// devolve o texto anterior da regra de 0374.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[1733000030]'
    const ORIGEM = 'decisão do dono 14/12/2026 — frente Lista de Compras, fase 1'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')

    const REGRAS = [
      {
        modulo: 'Estoque',
        titulo: 'Vocabulário de movimentos de estoque',
        regra:
          'DADO qualquer movimento de estoque, QUANDO ele é criado, exibido ou discutido, ENTÃO usa um destes termos, cada um com efeito fixo no saldo DA FILIAL: ' +
          '(1) COMPRA — soma (tipo entrada, origem nfe ou manual); ' +
          '(2) VENDA — subtrai pela ficha técnica (tipo baixa, origem venda); ' +
          '(3) CONSUMO — subtrai, refeição da equipe e uso interno (tipo baixa, origem consumo); ' +
          '(4) TRANSFERÊNCIA — par de movimentos com o mesmo documento: subtrai na filial de origem e soma na de destino (origem transferencia — em implantação); ' +
          '(5) CORREÇÃO — ato do gestor, pelo Kardex, que soma ou subtrai uma DIFERENÇA com motivo obrigatório; nunca fixa saldo (tipo correcao — em implantação); ' +
          '(6) PERDA — descarte declarado (vencido, queda, erro de preparo), subtrai e alimenta o indicador de perda separado da divergência sem explicação (origem perda — em implantação); ' +
          '(7) ESTORNO — desfaz um movimento identificado; é o único jeito de desfazer: movimento não se apaga; ' +
          '(8) INVENTÁRIO — contagem Mensal; o ÚNICO movimento arbitrado: fixa o saldo da filial no valor contado (tipo ajuste, origem inventario). ' +
          'A CONTAGEM SEMANAL NÃO É MOVIMENTO: produz a leitura que alimenta a Lista de Compras e a divergência contado x teórico. ' +
          'Fica PROIBIDO usar o tipo ajuste fora do Inventário, e usar "ajuste" como sinônimo de correção.',
      },
      {
        modulo: 'Estoque',
        titulo: 'Inventário é o único movimento arbitrado, e só a contagem Mensal o gera',
        regra:
          'DADO uma contagem de estoque, QUANDO ela é concluída, ENTÃO só a contagem do tipo Mensal (Inventário) gera movimento, e esse movimento é um ajuste de origem inventario por item contado, gravado na filial da contagem (pelo id), com saldo_resultante = quantidade física; ' +
          'a contagem Semanal NÃO gera movimento e NÃO altera saldo; ' +
          'nenhuma rotina escreve estoque_atual diretamente a partir de uma contagem; ' +
          'contagem sem filial identificada por id é recusada — não existe filial padrão nem "primeira filial ativa". ' +
          'Implantação: fase 2 da frente Lista de Compras (hoje contagens_finalize ainda escreve estoque_atual e contagens_ajuste_estoque ainda dispara na Semanal).',
      },
      {
        modulo: 'Estoque',
        titulo: 'Corte do inventário: o contado absorve o que tem data até o inventário',
        regra:
          'DADO que o inventário é feito com a casa fechada, entre o último dia útil do mês e antes do movimento do primeiro dia útil seguinte, QUANDO o saldo de uma filial é derivado, ENTÃO o inventário do dia X é a ÂNCORA: saldo = valor contado + movimentos com dia POSTERIOR a X; ' +
          'todo movimento que não seja inventário com dia menor ou igual a X é ABSORVIDO pelo contado e não altera o saldo, mesmo lançado depois (ex.: NF-e atrasada) — a mercadoria já estava na prateleira quando foi contada; ' +
          'o movimento absorvido continua no Kardex e no custo, só não move saldo. ' +
          '"Dia" = data do movimento no formato AAAA-MM-DD (10 primeiros caracteres), a convenção do motor de vendas. ' +
          'Aplicada hoje pela rota GET /backend/v1/estoque/saldos-filial; Kardex, /estoque/saldo e fechamento passam a aplicá-la na fase 3.',
      },
      {
        modulo: 'Estoque',
        titulo: 'Contagem Semanal não movimenta estoque',
        regra:
          'DADO uma contagem Semanal, QUANDO ela é finalizada ou conferida, ENTÃO ela registra a leitura física por item e a divergência contra o saldo teórico da filial, e alimenta a Lista de Compras — e NÃO cria movimento nem altera saldo. ' +
          'A divergência semanal é indicador de perda e de qualidade de cadastro (ficha técnica, unidade, fator), nunca correção automática. ' +
          'Implantação: fase 2 da frente Lista de Compras.',
      },
      {
        modulo: 'Governanca',
        titulo:
          'Filial sempre pelo id do cadastro Filiais — nenhuma rotina procura filial por nome',
        regra:
          'DADO qualquer rotina do SIG (hook, rota, migração, tela) que precise identificar uma filial, QUANDO ela resolve qual filial é, ENTÃO usa o id do cadastro Filiais; ' +
          'fica PROIBIDO procurar filial por nome, nome fantasia, sigla, apelido ou trecho de texto (findFirstRecordByData por nome, filtro nome = ou nome ~), e PROIBIDO cair numa filial padrão quando a filial não é identificada — sem id, a operação é recusada com motivo; ' +
          'quando um sistema externo (Mogo, iFood, F360, banco) identifica a filial por outro código, esse código mora como campo no próprio registro da filial (CADASTROS FIRST, item 6) e a rotina procura por esse campo, nunca pelo nome; ' +
          'nome é só para exibir. Campos que ainda guardam filial como texto (users.filial, contagens.unidade, regras_negocio.filial) são dívida a migrar para relação. ' +
          'Mapa de 14/12/2026: 13 hooks ainda resolvem filial por nome — corrigidos na frente "filial por id".',
      },
    ]

    const antes = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    let criadas = 0
    let jaExistiam = 0
    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      let existentes = null
      try {
        existentes = app.findRecordsByFilter(COL, 'modulo = {:m} && titulo = {:t}', '', 1, 0, {
          m: r.modulo,
          t: r.titulo,
        })
      } catch (_) {
        existentes = null
      }
      if (existentes && existentes.length > 0) {
        jaExistiam++
        continue
      }
      const rec = new Record(col)
      rec.set('modulo', r.modulo)
      rec.set('titulo', r.titulo)
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      rec.set('filial', '')
      app.save(rec)
      criadas++
    }

    // ---- Atualiza a régua de derivação no lugar onde ela vive (regra de 0374) --
    const TITULO_0374 = 'Saldo de estoque é derivado do filme, por filial'
    const NOVO_TEXTO_0374 =
      'DADO qualquer leitura de saldo de estoque (Kardex, fechamento, posição histórica, Lista de Compras), QUANDO o saldo é exibido ou consolidado, ENTÃO o valor é derivado do filme movimentacoes_estoque por (item, filial), na ordem (data, created): entrada e estorno somam, baixa subtrai, correcao soma a quantidade com sinal, e o ajuste de origem inventario é ÂNCORA — fixa o saldo no saldo_resultante e absorve todo movimento com dia menor ou igual ao seu (regra "Corte do inventário"); ajuste de outra origem é legado anterior a 14/12/2026 e reposiciona pelo saldo_resultante; ' +
      'o espelho estoque_atual do item é a SOMA dos saldos por filial e nunca é escrito incrementalmente como autoridade; nenhum card ou relatório soma filiais diferentes sem identificar a quebra. ' +
      'Atualizada em 14/12/2026 (âncora, corte e correcao). Hoje: rota /estoque/saldos-filial aplica a régua completa; o hook movimentacoes_estoque ainda escreve o espelho incrementalmente e o ajuste grava no espelho o saldo de UMA filial — correção na fase 3.'
    let atualizou0374 = false
    try {
      const r0374 = app.findFirstRecordByFilter(COL, 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: TITULO_0374,
      })
      if (r0374 && r0374.getString('regra') !== NOVO_TEXTO_0374) {
        r0374.set('regra', NOVO_TEXTO_0374)
        r0374.set('origem', ORIGEM)
        r0374.set('status', 'Ativa')
        app.save(r0374)
        atualizou0374 = true
      }
    } catch (_) {
      console.log(
        LOG + ' aviso: regra de 0374 não encontrada; régua nova fica só nas regras criadas.',
      )
    }

    const depois = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    console.log(
      LOG +
        ' criadas=' +
        criadas +
        ' | ja_existiam=' +
        jaExistiam +
        ' | regra_0374_atualizada=' +
        atualizou0374 +
        ' | total ' +
        antes +
        ' -> ' +
        depois,
    )
    if (depois !== antes + criadas) {
      throw new Error(LOG + ' Contagem não fecha: ' + antes + ' + ' + criadas + ' != ' + depois)
    }
  },
  (app) => {
    const alvos = [
      { modulo: 'Estoque', titulo: 'Vocabulário de movimentos de estoque' },
      {
        modulo: 'Estoque',
        titulo: 'Inventário é o único movimento arbitrado, e só a contagem Mensal o gera',
      },
      {
        modulo: 'Estoque',
        titulo: 'Corte do inventário: o contado absorve o que tem data até o inventário',
      },
      { modulo: 'Estoque', titulo: 'Contagem Semanal não movimenta estoque' },
      {
        modulo: 'Governanca',
        titulo:
          'Filial sempre pelo id do cadastro Filiais — nenhuma rotina procura filial por nome',
      },
    ]
    for (let i = 0; i < alvos.length; i++) {
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          {
            m: alvos[i].modulo,
            t: alvos[i].titulo,
          },
        )
        if (rec) app.delete(rec)
      } catch (_) {
        /* já não existe */
      }
    }
    try {
      const r0374 = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:m} && titulo = {:t}',
        {
          m: 'Estoque',
          t: 'Saldo de estoque é derivado do filme, por filial',
        },
      )
      if (r0374) {
        r0374.set(
          'regra',
          'DADO qualquer leitura de saldo de estoque (Kardex, fechamento, posição histórica), QUANDO o saldo é exibido ou consolidado, ENTÃO o valor é derivado do filme movimentacoes_estoque por (item, filial) com soma sinalizada (entrada/estorno soma, baixa subtrai, ajuste reposiciona pelo saldo_resultante); o espelho estoque_atual do item é a SOMA dos saldos por filial e nunca é escrito incrementalmente como autoridade; nenhum card ou relatório soma filiais diferentes sem identificar a quebra.',
        )
        r0374.set('origem', 'v0.0.1647')
        app.save(r0374)
      }
    } catch (_) {
      /* sem regra 0374 */
    }
  },
)
