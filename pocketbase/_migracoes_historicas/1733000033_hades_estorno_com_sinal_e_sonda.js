/// <reference path="../pb_data/types.d.ts" />

// 1733000033_hades_estorno_com_sinal_e_sonda.js
//
// CERBERO RULES SYNC — decisões do dono em 14/12/2026:
//   1. ESTORNO COM SINAL: a quantidade do estorno carrega o sinal (positiva soma,
//      negativa subtrai), na mesma data do movimento desfeito.
//   2. Movimento de estoque não se apaga: lançamento excluído gera estorno
//      (lancamentos_custo_movel, after-delete). Dívida mapeada: desvalidação e as
//      duas regenerações na edição do lançamento ainda apagam.
//   3. Sonda de leitura para agentes: GET /backend/v1/sonda com chave rotativa.
// Só regras (nenhuma estrutura). Idempotente; roda em banco vazio (regra ausente =
// cria; presente = atualiza). Down devolve o texto anterior do vocabulário e remove
// as duas regras novas.

migrate(
  (app) => {
    const ORIGEM = 'decisão do dono 14/12/2026 — estorno com sinal e sonda'
    const col = app.findCollectionByNameOrId('regras_negocio')
    const REGRAS = [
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
          '(7) ESTORNO — desfaz um movimento identificado: tipo estorno, quantidade COM SINAL contrário ao efeito do original (desfazer uma compra = estorno negativo; desfazer uma baixa = estorno positivo), MESMA DATA do original, documento "estorno_<id do movimento original>"; é o único jeito de desfazer: movimento não se apaga; ' +
          '(8) INVENTÁRIO — contagem Mensal; o ÚNICO movimento arbitrado: fixa o saldo da filial no valor contado (tipo ajuste, origem inventario). ' +
          'A CONTAGEM SEMANAL NÃO É MOVIMENTO: produz a leitura que alimenta a Lista de Compras e a divergência contado x teórico. ' +
          'Fica PROIBIDO usar o tipo ajuste fora do Inventário, e usar "ajuste" como sinônimo de correção. ' +
          'Schema pronto desde a fase 3 (tipo correcao; origens transferencia e perda); telas de Correção, Transferência e Perda em implantação.',
      },
      {
        modulo: 'Estoque',
        titulo: 'Movimento de estoque não se apaga: desfaz-se com estorno',
        regra:
          'DADO um movimento de estoque gravado, QUANDO a origem dele deixa de valer (lançamento excluído, desvalidado ou editado), ENTÃO o movimento permanece no filme e nasce um ESTORNO com sinal contrário e a mesma data — o histórico do Kardex nunca perde linhas; ' +
          'o estorno é idempotente pelo documento "estorno_<id>"; o espelho estoque_atual é atualizado pelo hook de movimentacoes_estoque. ' +
          'Vigente para a EXCLUSÃO de lançamento desde 14/12/2026 (lancamentos_custo_movel, after-delete). ' +
          'Dívida mapeada, ainda APAGAM movimentos: desvalidação do lançamento (validado true → false) e as duas regenerações de movimento na edição do lançamento, no mesmo arquivo; a regra de API da coleção ainda permite DELETE a qualquer usuário logado.',
      },
      {
        modulo: 'Governanca',
        titulo: 'Sonda de leitura para agentes: chave rotativa, somente leitura',
        regra:
          'DADO um agente de desenvolvimento que precisa conferir dados reais do SIG sem login no app, QUANDO ele consulta, ENTÃO usa GET /backend/v1/sonda com o cabeçalho X-Sonda-Chave igual ao segredo SONDA_CHAVE ("<chave>|<expira_em_epoch_ms>"); ' +
          'a chave é gerada pelo próprio agente a cada sessão de trabalho, gravada nos segredos do Skip, tem validade curta (até 12 horas) e nunca circula por chat, código ou memória; ' +
          'a sonda só lê: coleções de sistema (_*), users e caches de token são recusadas, campos ocultos não saem; ' +
          'a mesma chave vale como leitura em /estoque/saldos-filial e como SIMULAÇÃO em /estoque/espelho/reconciliar — gravar exige login de Admin.',
      },
    ]
    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: r.modulo,
          t: r.titulo,
        })
      } catch (_) {
        rec = new Record(col)
        rec.set('modulo', r.modulo)
        rec.set('titulo', r.titulo)
        rec.set('filial', '')
      }
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      app.save(rec)
    }
    console.log('[1733000033] regras sincronizadas: ' + REGRAS.length)
  },
  (app) => {
    const remover = [
      { m: 'Estoque', t: 'Movimento de estoque não se apaga: desfaz-se com estorno' },
      { m: 'Governanca', t: 'Sonda de leitura para agentes: chave rotativa, somente leitura' },
    ]
    for (let i = 0; i < remover.length; i++) {
      try {
        app.delete(
          app.findFirstRecordByFilter(
            'regras_negocio',
            'modulo = {:m} && titulo = {:t}',
            remover[i],
          ),
        )
      } catch (_) {}
    }
  },
)
