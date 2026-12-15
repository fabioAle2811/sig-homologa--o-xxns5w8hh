/// <reference path="../pb_data/types.d.ts" />

// 1733000034_hades_movimento_gestor_kardex.js
//
// CERBERO RULES SYNC — 14/12/2026: telas de Correção, Transferência e Perda entregues no
// Kardex (rota /estoque/movimento-gestor). Só texto de regra. Idempotente; em banco vazio
// cria a regra. Down: nada a desfazer além do texto (mantém a regra).

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: 'Vocabulário de movimentos de estoque',
      })
    } catch (_) {
      rec = new Record(col)
      rec.set('modulo', 'Estoque')
      rec.set('titulo', 'Vocabulário de movimentos de estoque')
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO qualquer movimento de estoque, QUANDO ele é criado, exibido ou discutido, ENTÃO usa um destes termos, cada um com efeito fixo no saldo DA FILIAL: ' +
        '(1) COMPRA — soma (tipo entrada, origem nfe ou manual); ' +
        '(2) VENDA — subtrai pela ficha técnica (tipo baixa, origem venda); ' +
        '(3) CONSUMO — subtrai, refeição da equipe e uso interno (tipo baixa, origem consumo); ' +
        '(4) TRANSFERÊNCIA — par de movimentos com o mesmo documento: baixa na filial de origem e entrada na de destino, ambos com origem transferencia; ' +
        '(5) CORREÇÃO — ato do gestor, pelo Kardex, tipo correcao com quantidade COM SINAL (positiva soma, negativa subtrai) e motivo obrigatório na observação; nunca fixa saldo; ' +
        '(6) PERDA — descarte declarado (vencido, queda, erro de preparo): tipo baixa, origem perda; alimenta o indicador de perda separado da divergência sem explicação; ' +
        '(7) ESTORNO — desfaz um movimento identificado: tipo estorno, quantidade COM SINAL contrário ao efeito do original (desfazer uma compra = estorno negativo; desfazer uma baixa = estorno positivo), MESMA DATA do original, documento "estorno_<id do movimento original>"; é o único jeito de desfazer: movimento não se apaga; ' +
        '(8) INVENTÁRIO — contagem Mensal; o ÚNICO movimento arbitrado: fixa o saldo da filial no valor contado (tipo ajuste, origem inventario). ' +
        'A CONTAGEM SEMANAL NÃO É MOVIMENTO: produz a leitura que alimenta a Lista de Compras e a divergência contado x teórico. ' +
        'Fica PROIBIDO usar o tipo ajuste fora do Inventário, e usar "ajuste" como sinônimo de correção. ' +
        'Correção, Transferência e Perda são lançadas no Kardex (botão Movimentar), só por Admin ou Gestor, pela rota POST /backend/v1/estoque/movimento-gestor: motivo obrigatório, filial sempre pelo id, filial sem estoque próprio recusada, data no futuro recusada e movimento com dia <= ao último inventário da filial recusado (seria absorvido pelo corte); a transferência grava o par numa única transação.',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 14/12/2026 — movimentos do gestor no Kardex')
    app.save(rec)
  },
  (_app) => {},
)
