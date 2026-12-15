// pocketbase/migrations/0347_fix_rubrica_transferencias.js
// Corrige a rubrica dos pares de transferência antigos (decisão do Fábio 01/11/2026).
//
// Contexto: o hook transferencia_conta.js resolvia a rubrica por NOME
// ("Transferencia entre Contas" / grupo TRANSITORIO / 9999) e o código correto
// é 99991006 — "Transferência de Valores entre Contas". Os pares criados antes
// do fix (v0.0.1525) nasceram com a rubrica errada (folha de 99991000).
//
// Estratégia idempotente:
// 1. Encontra a rubrica correta por chave_contabil = 99991006 (nome exato como
//    fallback).
// 2. Rubricas ERRADAS = folhas cuja chave começa com "9999100" exceto a própria
//    99991006 — só elas são trocadas.
// 3. Troca o campo `conta` nos pares de transferência que usam as erradas.
// 4. Idempotência: registro em regras_negocio (modulo 'Migracoes') — não refaz.
//
// NÃO apaga nada. Só troca o campo `conta` dos pares.

migrate(
  (db) => {
    const regrasCol = db.findCollectionByNameOrId('regras_negocio')
    const TITULO = 'Migração 0347 — rubrica das transferências corrigida p/ 99991006'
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

    const norm = (s) =>
      String(s || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .toUpperCase()

    // 1. Rubrica correta: 99991006. NOTA: chave_contabil é NUMBER (9999) e o
    // código de 7 dígitos vive em `codigo` — procurar por codigo = 99991006
    // (fallback: nome normalizado exato).
    const candidatas = db.findRecordsByFilter('plano_contas_itens', 'ativo = true', 'codigo', 0, 0)
    let rubricaOk = null
    for (const c of candidatas) {
      if (Number(c.get('codigo')) === 99991006) {
        rubricaOk = c
        break
      }
    }
    if (!rubricaOk) {
      for (const c of candidatas) {
        if (norm(c.get('nome')) === 'TRANSFERENCIA DE VALORES ENTRE CONTAS') {
          rubricaOk = c
          break
        }
      }
    }
    if (!rubricaOk) {
      throw new Error(
        'Migração 0347: rubrica 99991006 não encontrada no plano de contas — criar a rubrica antes de rodar.',
      )
    }

    // 2. Rubricas ERRADAS = folhas de 99991000 exceto a própria 99991006
    const erradas = []
    for (const c of candidatas) {
      const cod = Number(c.get('codigo'))
      if (cod >= 99991000 && cod <= 99991999 && cod !== 99991006 && c.get('tipo') === 'Analitica') {
        erradas.push(c)
      }
    }

    // 3. Pares de transferência com rubrica errada
    const trocados = []
    if (erradas.length > 0) {
      const idsErradas = new Set(erradas.map((c) => c.id))
      const todos = db.findRecordsByFilter('lancamentos', 'transferencia_id != ""', '-data', 0, 0)
      for (const l of todos) {
        const conta = String(l.get('conta') || '')
        if (conta && idsErradas.has(conta)) {
          l.set('conta', rubricaOk.id)
          db.save(l)
          trocados.push(l.id)
        }
      }
    }

    // 4. Marca a migração como executada (idempotência)
    const record = new Record(regrasCol, {
      modulo: 'Migracoes',
      titulo: TITULO,
      regra:
        'Correção da rubrica dos pares de transferência criados antes do fix do hook transferencia_conta: ' +
        trocados.length +
        ' lançamento(s) trocado(s) de rubrica 99991002 (Caixinha, Repique) para 99991006 ("Transferência de Valores entre Contas"). ' +
        'Ids: ' +
        (trocados.join(',').slice(0, 800) || '(nenhum — nada a trocar)') +
        '.',
      status: 'Ativa',
      origem: 'v0.0.1526, refinamento /faturas do Fábio 01/11/2026',
      filial: '',
    })
    db.save(record)
  },
  (db) => {
    // down: remover o registro de idempotência (a troca de rubrica é mantida —
    // reverter a troca restauraria o estado errado original).
    try {
      const rec = db.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Migracoes',
          titulo: 'Migração 0347 — rubrica das transferências corrigida p/ 99991006',
        },
      )
      if (rec) db.delete(rec)
    } catch (_) {}
  },
)
