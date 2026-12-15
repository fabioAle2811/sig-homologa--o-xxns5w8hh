/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0466: a FLAG de apontamento no lançamento.
 *
 * DECISÃO DO FÁBIO (07/12/2026):
 *   "Vamos para a flag, que é o primeiro passo. Não vamos revirar passado,
 *    portanto o default é Sim para novas ocorrências. Para a flag aparecer,
 *    favorecido deve ter status Funcionário e/ou Freelancer. Com essa marcação
 *    ativada, a ocorrência será lançada em Apontamentos de RH (Funcionário) ou
 *    Apuração Freelancer."
 *
 * POR QUE ESTES CAMPOS E NÃO OUTROS:
 *
 * 1. `aponta_folha` (bool, default false) — a marca. Aditiva por decisão: o
 *    lançamento continua no financeiro E passa a existir no livro. Nada sai do
 *    lugar. Lançamento em conta de pessoal continua sendo RESULTADO da folha;
 *    só o marcado é FATO que compõe o apontamento.
 *
 * 2. `aponta_folha_destino` — o PARA ONDE vai. Não é configurável à mão: é
 *    derivado do perfil do favorecido pelo hook `lancamentos_aponta_folha_guard.js`.
 *    Guardado no registro (e não calculado na leitura) porque:
 *      - o histórico não muda se o perfil da pessoa mudar depois;
 *      - a tela filtra por campo indexável, não por relação recalculada;
 *      - é auditável: dá para ver o que se decidiu no dia do lançamento.
 *
 * 3. `competencia_apuracao` (texto AAAA-MM) — a DATA-BASE, separada do `data`.
 *    Um vale de 28/11 lançado em dezembro pertence à apuração de novembro.
 *    Fica vazio no início: o hook preenche com o mês da `data` e o humano ajusta.
 *
 * O QUE ESTA MIGRAÇÃO NÃO FAZ — de propósito:
 *   - NÃO marca retroativamente os lançamentos antigos ("não vamos revirar
 *     passado"). Nenhum dos 12.696 registros muda de valor.
 *   - NÃO cria coleção de apontamentos. O livro é uma LEITURA de `lancamentos`
 *     onde `aponta_folha = true`.
 */

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')

    if (!collection.fields.getByName('aponta_folha')) {
      collection.fields.add(
        new BoolField({
          name: 'aponta_folha',
          required: false,
        }),
      )
    }

    if (!collection.fields.getByName('aponta_folha_destino')) {
      collection.fields.add(
        new TextField({
          name: 'aponta_folha_destino',
          required: false,
          max: 20,
        }),
      )
    }

    if (!collection.fields.getByName('competencia_apuracao')) {
      collection.fields.add(
        new TextField({
          name: 'competencia_apuracao',
          required: false,
          max: 7,
        }),
      )
    }

    // índice para o livro: filtra por marcado + competência, sem varrer a tabela
    const idx = 'idx_lancamentos_aponta_folha'
    const has = (collection.indexes || []).some((i) => String(i).indexOf(idx) !== -1)
    if (!has) {
      collection.indexes = [
        ...(collection.indexes || []),
        'CREATE INDEX ' + idx + ' ON lancamentos (aponta_folha, competencia_apuracao)',
      ]
    }

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('lancamentos')
      ;['aponta_folha', 'aponta_folha_destino', 'competencia_apuracao'].forEach((n) => {
        const f = collection.fields.getByName(n)
        if (f) collection.fields.removeById(f.id)
      })
      collection.indexes = (collection.indexes || []).filter(
        (i) => String(i).indexOf('idx_lancamentos_aponta_folha') === -1,
      )
      app.save(collection)
    } catch (_) {}
  },
)
