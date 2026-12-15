/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0384: campo "encerrada_em" na coleção lancamentos.
 *
 * Flag de série de recorrência "Sempre" ENCERRADA (decisão do Fábio 08/11/2026):
 *  - null/vazio: série viva (comportamento atual).
 *  - data ISO: série encerrada NESTA data — o motor (cron 03h) NÃO gera mais
 *    ocorrências para ela, mas o histórico permanece ativo=true e segue no DRE.
 *
 * Semântica: TODOS os registros da série compartilham o mesmo valor (a flag é da
 * série, espelhada em cada ocorrência) — o motor lê a flag de qualquer irmão.
 * "Parar recorrência" na tela passa a gravar encerrada_em (mantendo ativo=true);
 * "Reativar série" limpa a flag e volta a gerar.
 *
 * PADRÃO 0191/0275: fields.getByName retorna NULL quando não existe — guarda por
 * falsy, nunca por try/catch. DateField armazena string ISO (aceita null).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('encerrada_em')) {
      col.fields.add(
        new DateField({
          name: 'encerrada_em',
          required: false,
        }),
      )
    }
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      const f = col.fields.getByName('encerrada_em')
      if (f) col.fields.remove(f)
      app.save(col)
    } catch (_) {}
  },
)
