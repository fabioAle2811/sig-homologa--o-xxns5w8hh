// pocketbase/migrations/0348_fix_rubrica_transferencias_v2.js
// COMPLETA a 0347 (decisão do Fábio 01/11/2026): trocar a rubrica dos pares
// de transferência antigos para 99991006 — "Transferência de Valores entre Contas".
//
// A 0347 trocou 0 lançamentos: os 12 pares criados antes do fix do hook
// (23/10 e 29–30/10) apontavam para a 99991002 "Caixinha, Repique", que é
// Sintetica — e a 0347 só trocava rubricas Analiticas. Este arquivo refaz a
// troca SEM restrição de tipo, sempre dentro do escopo seguro:
// apenas lançamentos com transferencia_id != "" e conta = 99991002.
//
// Idempotente: registro em regras_negocio (modulo 'Migracoes').

migrate(
  (db) => {
    const regrasCol = db.findCollectionByNameOrId('regras_negocio')
    const TITULO = 'Migração 0348 — troca 99991002 → 99991006 nos pares de transferência'
    let jaRodou = false
    try {
      const existente = db.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        { modulo: 'Migracoes', titulo: TITULO },
      )
      if (existente) jaRodou = true
    } catch (_) {
      jaRodou = false
    }
    if (jaRodou) return

    // Rubrica correta: codigo 99991006 (chave_contabil é NUMBER 9999; o código
    // de 7 dígitos vive em `codigo` — lição da 0347).
    const candidatas = db.findRecordsByFilter('plano_contas_itens', 'ativo = true', 'codigo', 0, 0)
    let rubricaOk = null
    let rubricaErrada = null
    for (const c of candidatas) {
      const cod = Number(c.get('codigo'))
      if (cod === 99991006) rubricaOk = c
      if (cod === 99991002) rubricaErrada = c
    }
    if (!rubricaOk || !rubricaErrada) {
      throw new Error(
        'Migração 0348: rubricas 99991002/99991006 não encontradas no plano de contas.',
      )
    }

    // Troca APENAS nos pares de transferência que apontam para a 99991002.
    const trocados = []
    const todos = db.findRecordsByFilter(
      'lancamentos',
      'transferencia_id != "" && conta = {:conta}',
      '-data',
      0,
      0,
      { conta: rubricaErrada.id },
    )
    for (const l of todos) {
      l.set('conta', rubricaOk.id)
      db.save(l)
      trocados.push(l.id)
    }

    const record = new Record(regrasCol, {
      modulo: 'Migracoes',
      titulo: TITULO,
      regra:
        'Completa a 0347 (que trocou 0 por restringir a Analitica): ' +
        trocados.length +
        ' lançamento(s) de pares de transferência trocado(s) de 99991002 (Caixinha, Repique — Sintetica) ' +
        'para 99991006 ("Transferência de Valores entre Contas"). ' +
        'Ids: ' +
        (trocados.join(',').slice(0, 800) || '(nenhum — nada a trocar)') +
        '.',
      status: 'Ativa',
      origem: 'v0.0.1529, refinamento /faturas do Fábio 01/11/2026',
      filial: '',
    })
    db.save(record)
  },
  (db) => {
    // down: remove o registro de idempotência (a troca de rubrica é mantida).
    try {
      const rec = db.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Migracoes',
          titulo: 'Migração 0348 — troca 99991002 → 99991006 nos pares de transferência',
        },
      )
      if (rec) db.delete(rec)
    } catch (_) {}
  },
)
