/// <reference path="../pb_data/types.d.ts" />

// 1700000206_hades_unidade_linha_nfe.js — SOMENTE HOMOLOGAÇÃO (espelho de 1733000060 da produção)
//
// CERBERO RULES SYNC — Onda 1, unidade da NF (decisão do dono, 17/12/2026).
// Registra no Hades (módulo Estoque) a regra que os robôs de NF-e (nfe_auto_receive.js e
// nfe_batch_import.js) passam a seguir para a quantidade e a unidade de cada linha.
// Só grava a regra; não altera dados. Idempotente; roda em banco vazio.
// (1733000059 ficou reservada para a migração de ficha técnica de outra frente.)

migrate(
  (app) => {
    const regras = app.findCollectionByNameOrId('regras_negocio')
    const T = 'Quantidade e unidade da linha de NF (robôs)'
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: T,
      })
    } catch (_) {
      rec = new Record(regras)
      rec.set('modulo', 'Estoque')
      rec.set('titulo', T)
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO uma linha de NF-e importada pelos robôs, QUANDO o item está vinculado (De-Para ou SKU do fornecedor) e tem unidade de contagem, ' +
        'ENTÃO a quantidade (peso_total) vai para a UNIDADE DE CONTAGEM do item e o rótulo da linha (unidade_medida) é essa unidade: ' +
        '(1) De-Para com fator explícito diferente de 1 (fornecedor + código, confirmado por pessoa) → quantidade da nota × fator (÷ quando a direção é dividir); ' +
        '(2) item contado em KG e a nota traz peso líquido → o peso; ' +
        '(3) sigla da nota equivalente à de contagem → quantidade da nota × multiplicador: para KG, KG/KGS/KILO/LT/L = 1 (regra da casa: Kg é o que se fraciona, sólido ou líquido) e G/GR/ML = 0,001; ' +
        'para Unid, UN/UND/UNID/UNIDADE/PC/PÇ = 1; mesma sigla = 1. ' +
        'Sem item, sem unidade de contagem ou sem equivalência o robô NÃO converte: grava o peso líquido rotulado KG ou, sem peso, a quantidade da nota com a sigla da nota, ' +
        'e a linha fica para revisão humana (De-Para Pendentes). ' +
        'O fator do cadastro do SKU (FCCE) continua sendo só texto e não converte. ' +
        'O custo da linha (valor_peso_kg) é o valor ÷ a quantidade decidida.',
    )
    rec.set('status', 'Ativa')
    rec.set('origem', 'decisão do dono 17/12/2026 — Onda 1 (unidade da NF), direção B')
    app.save(rec)
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: 'Quantidade e unidade da linha de NF (robôs)',
      })
      rec.set('status', 'Inativa')
      app.save(rec)
    } catch (_) {}
  },
)
