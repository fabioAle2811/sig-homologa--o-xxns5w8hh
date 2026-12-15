/// <reference path="../pb_data/types.d.ts" />

// 1733000032_espelho_soma_filiais_e_vocabulario.js
//
// FASE 3 da frente Lista de Compras (14/12/2026).
//
// 1. movimentacoes_estoque.tipo ganha "correcao" (CORREÇÃO do gestor: soma a
//    quantidade COM SINAL, nunca fixa saldo) e origem ganha "transferencia" e "perda"
//    — os termos do "Vocabulário de movimentos de estoque". Só o schema: as telas de
//    Correção / Transferência / Perda vêm numa entrega própria.
// 2. CERBERO RULES SYNC — passam a descrever o vigente:
//    - "Saldo de estoque é derivado do filme, por filial": o espelho é CACHE mantido por
//      diferença no hook movimentacoes_estoque e reconciliado toda madrugada
//      (estoque_espelho_reconcilia_cron.js) e sob demanda
//      (POST /backend/v1/estoque/espelho/reconciliar).
//    - "Corte do inventário": aplicado também em /estoque/saldo (Kardex) e no
//      fechamento mensal (fechamentos_consolidar).
//    - "Vocabulário de movimentos de estoque": correcao/transferencia/perda existem no
//      schema; telas em implantação.
//
// Reversível: down remove os valores novos (se nenhum movimento os usar) e devolve
// os textos anteriores.

migrate(
  (app) => {
    const LOG = '[1733000032]'
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    const fTipo = col.fields.getByName('tipo')
    const fOrigem = col.fields.getByName('origem')
    const add = (field, valores) => {
      const novos = []
      const atuais = field.values || []
      for (let i = 0; i < atuais.length; i++) novos.push(String(atuais[i]))
      for (let i = 0; i < valores.length; i++) {
        if (novos.indexOf(valores[i]) === -1) novos.push(valores[i])
      }
      field.values = novos
    }
    add(fTipo, ['correcao'])
    add(fOrigem, ['transferencia', 'perda'])
    app.save(col)

    const ORIGEM = 'decisão do dono 14/12/2026 — frente Lista de Compras, fase 3'
    const TEXTOS = [
      {
        modulo: 'Estoque',
        titulo: 'Saldo de estoque é derivado do filme, por filial',
        regra:
          'DADO qualquer leitura de saldo de estoque (Kardex, fechamento, posição histórica, Lista de Compras), QUANDO o saldo é exibido ou consolidado, ENTÃO o valor é derivado do filme movimentacoes_estoque por (item, filial), na ordem (data, created): entrada, estorno e correcao somam (correcao com sinal), baixa subtrai, e o ajuste de origem inventario é ÂNCORA — fixa o saldo no saldo_resultante e absorve todo movimento com dia menor ou igual ao seu (regra "Corte do inventário"); ajuste de outra origem é legado anterior a 14/12/2026 e reposiciona pelo saldo_resultante; ' +
          'o espelho estoque_atual do item é a SOMA dos saldos por filial: é CACHE, nunca autoridade — o hook movimentacoes_estoque o mantém por diferença (movimento absorvido não muda o espelho; ajuste, edição e exclusão de ajuste re-derivam o item), e a rotina estoque_espelho_reconcilia (04:23, São Paulo) compara com a soma derivada e corrige, gravando o valor anterior em snapshot_recalculo_estoque; ' +
          'saldo_resultante só é entrada no ajuste; nos demais movimentos o saldo da linha é a cadeia por filial calculada pela rota /estoque/saldo; ' +
          'nenhum card ou relatório soma filiais diferentes sem identificar a quebra. Vigente desde a fase 3 (14/12/2026).',
      },
      {
        modulo: 'Estoque',
        titulo: 'Corte do inventário: o contado absorve o que tem data até o inventário',
        regra:
          'DADO que o inventário é feito com a casa fechada, entre o último dia útil do mês e antes do movimento do primeiro dia útil seguinte, QUANDO o saldo de uma filial é derivado, ENTÃO o inventário do dia X é a ÂNCORA: saldo = valor contado + movimentos com dia POSTERIOR a X; ' +
          'todo movimento que não seja inventário com dia menor ou igual a X é ABSORVIDO pelo contado e não altera o saldo, mesmo lançado depois (ex.: NF-e atrasada) — a mercadoria já estava na prateleira quando foi contada; ' +
          'o movimento absorvido continua no Kardex e no custo, só não move saldo. ' +
          '"Dia" = data do movimento no formato AAAA-MM-DD (10 primeiros caracteres), a convenção do motor de vendas. ' +
          'Aplicada em: /estoque/saldos-filial, /estoque/saldo (Kardex, que lista os absorvidos), abertura de contagem, fechamento mensal (fechamentos_consolidar) e espelho estoque_atual. Vigente desde a fase 3 (14/12/2026).',
      },
      {
        modulo: 'Estoque',
        titulo: 'Vocabulário de movimentos de estoque',
        regra:
          'DADO qualquer movimento de estoque, QUANDO ele é criado, exibido ou discutido, ENTÃO usa um destes termos, cada um com efeito fixo no saldo DA FILIAL: ' +
          '(1) COMPRA — soma (tipo entrada, origem nfe ou manual); ' +
          '(2) VENDA — subtrai pela ficha técnica (tipo baixa, origem venda); ' +
          '(3) CONSUMO — subtrai, refeição da equipe e uso interno (tipo baixa, origem consumo); ' +
          '(4) TRANSFERÊNCIA — par de movimentos com o mesmo documento: baixa na filial de origem e entrada na de destino, ambos com origem transferencia; ' +
          '(5) CORREÇÃO — ato do gestor, pelo Kardex, tipo correcao com quantidade COM SINAL (positiva soma, negativa subtrai) e motivo obrigatório na observação; nunca fixa saldo; ' +
          '(6) PERDA — descarte declarado (vencido, queda, erro de preparo): tipo baixa, origem perda; alimenta o indicador de perda separado da divergência sem explicação; ' +
          '(7) ESTORNO — desfaz um movimento identificado; é o único jeito de desfazer: movimento não se apaga; ' +
          '(8) INVENTÁRIO — contagem Mensal; o ÚNICO movimento arbitrado: fixa o saldo da filial no valor contado (tipo ajuste, origem inventario). ' +
          'A CONTAGEM SEMANAL NÃO É MOVIMENTO: produz a leitura que alimenta a Lista de Compras e a divergência contado x teórico. ' +
          'Fica PROIBIDO usar o tipo ajuste fora do Inventário, e usar "ajuste" como sinônimo de correção. ' +
          'Schema pronto desde a fase 3 (tipo correcao; origens transferencia e perda); telas de Correção, Transferência e Perda em implantação.',
      },
    ]
    let atualizadas = 0
    for (let i = 0; i < TEXTOS.length; i++) {
      const t = TEXTOS[i]
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          {
            m: t.modulo,
            t: t.titulo,
          },
        )
        rec.set('regra', t.regra)
        rec.set('status', 'Ativa')
        rec.set('origem', ORIGEM)
        app.save(rec)
        atualizadas++
      } catch (_) {
        console.log(LOG + ' regra não encontrada: ' + t.titulo)
      }
    }
    console.log(LOG + ' selects atualizados | regras atualizadas=' + atualizadas)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_estoque')
    const usados = app.findRecordsByFilter(
      'movimentacoes_estoque',
      'tipo = "correcao" || origem = "transferencia" || origem = "perda"',
      '',
      1,
      0,
    )
    if (usados && usados.length > 0) {
      throw new Error(
        '[1733000032 down] há movimentos com correcao/transferencia/perda; não removo os valores.',
      )
    }
    const tira = (field, valores) => {
      const ficam = []
      const atuais = field.values || []
      for (let i = 0; i < atuais.length; i++) {
        if (valores.indexOf(String(atuais[i])) === -1) ficam.push(String(atuais[i]))
      }
      field.values = ficam
    }
    tira(col.fields.getByName('tipo'), ['correcao'])
    tira(col.fields.getByName('origem'), ['transferencia', 'perda'])
    app.save(col)
    // Textos: o down de 1733000030/31 devolve as versões anteriores, se forem revertidos juntos.
  },
)
