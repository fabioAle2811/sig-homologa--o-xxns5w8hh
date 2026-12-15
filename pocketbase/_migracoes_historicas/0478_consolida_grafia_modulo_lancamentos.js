/// <reference path="../pb_data/types.d.ts" />

// 0478_consolida_grafia_modulo_lancamentos.js
//
// GOVERNANÇA DO REINO DE HADES — correção de grafia de módulo.
//
// PROBLEMA MEDIDO (08/12/2026):
//   A coleção regras_negocio tem o MESMO módulo em duas grafias:
//     "Lancamentos"  -> 31 regras
//     "Lançamentos"  ->  3 regras
//   Total real: 34. Qualquer busca/filtro por módulo feito na grafia "errada"
//   perde regras — inclusive a checagem "existe regra para este módulo?" que o
//   fluxo de blindagem faz antes de criar uma nova (risco de duplicar regra).
//
// DECISÃO: consolidar em "Lancamentos" (sem acento), que é a grafia das outras
//   31 regras e a usada pelos demais módulos do registro (Conciliacao, Migracoes,
//   Governanca — todos sem acento).
//
// PADRÃO CARONTE: isto NÃO revoga nem reescreve o texto de nenhuma regra.
//   É normalização de METADADO (o campo `modulo`), necessária porque a chave
//   natural do seed é (modulo + titulo). O título e o texto DADO/QUANDO/ENTÃO
//   ficam intactos, e a linhagem é preservada no campo `origem`.
//
// DISCIPLINA (uma base só, sem ambiente de teste):
//   1. Idempotente — rodar 2x não muda nada (o filtro já não acha nada na 2ª).
//   2. Filtro que só toca o que é dela (modulo = "Lançamentos" exato).
//   3. Δ0 provado — contagem e composição antes/depois.
//   4. Aborta sem alterar nada se o pré-requisito não existir.

migrate(
  (app) => {
    const COL = 'regras_negocio'

    // ---- Pré-requisito: a coleção e o campo `modulo` têm de existir ----
    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error('[0478] Abortado: coleção ' + COL + ' não existe.')
    }
    const campoModulo = col.fields.getByName('modulo')
    if (!campoModulo) {
      throw new Error('[0478] Abortado: campo "modulo" não existe em ' + COL + '.')
    }
    if (!col.fields.getByName('origem')) {
      throw new Error('[0478] Abortado: campo "origem" não existe em ' + COL + '.')
    }

    const ERRADA = 'Lançamentos'
    const CERTA = 'Lancamentos'

    // ---- Medição ANTES ----
    const antes = app.findRecordsByFilter(COL, 'modulo = {:m}', '', 0, 0, { m: ERRADA })
    const antesTotal = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    const antesCerta = app.findRecordsByFilter(COL, 'modulo = {:m}', '', 0, 0, { m: CERTA }).length
    const n = antes ? antes.length : 0

    console.log(
      '[0478] ANTES: total=' +
        antesTotal +
        ' | "' +
        ERRADA +
        '"=' +
        n +
        ' | "' +
        CERTA +
        '"=' +
        antesCerta,
    )

    // ---- Nada a fazer: idempotência ----
    if (n === 0) {
      console.log('[0478] Nada a normalizar (idempotente). Nenhum registro alterado.')
      return
    }

    // ---- Normalização ----
    let alterados = 0
    for (let i = 0; i < antes.length; i++) {
      const rec = antes[i]
      const origemAtual = String(rec.get('origem') || '')
      rec.set('modulo', CERTA)
      // Linhagem: registra que o módulo foi normalizado, sem tocar titulo/regra.
      rec.set(
        'origem',
        origemAtual
          ? origemAtual + ' | 0478: modulo normalizado de "' + ERRADA + '" para "' + CERTA + '"'
          : '0478: modulo normalizado de "' + ERRADA + '" para "' + CERTA + '"',
      )
      app.save(rec)
      alterados++
    }

    // ---- Medição DEPOIS ----
    const depoisTotal = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    const depoisCerta = app.findRecordsByFilter(COL, 'modulo = {:m}', '', 0, 0, { m: CERTA }).length
    const depoisErrada = app.findRecordsByFilter(COL, 'modulo = {:m}', '', 0, 0, {
      m: ERRADA,
    }).length

    console.log(
      '[0478] DEPOIS: total=' +
        depoisTotal +
        ' | "' +
        CERTA +
        '"=' +
        depoisCerta +
        ' | "' +
        ERRADA +
        '"=' +
        depoisErrada +
        ' | alterados=' +
        alterados,
    )

    // ---- Δ0 das invariantes ----
    if (depoisTotal !== antesTotal) {
      throw new Error('[0478] Δ TOTAL violado: ' + antesTotal + ' -> ' + depoisTotal)
    }
    if (depoisErrada !== 0) {
      throw new Error('[0478] Sobraram ' + depoisErrada + ' registros na grafia errada.')
    }
    if (depoisCerta !== antesCerta + n) {
      throw new Error(
        '[0478] Soma não fecha: antes ' +
          antesCerta +
          ' + ' +
          n +
          ' = ' +
          (antesCerta + n) +
          ', depois ' +
          depoisCerta,
      )
    }
  },
  (app) => {
    // Reverter NÃO é automático: a grafia consolidada é a correta.
    // Se um dia for necessário desfazer, a linhagem está no campo origem.
    console.log('[0478] revert: no-op intencional (normalização de metadado não é destrutiva).')
  },
)
