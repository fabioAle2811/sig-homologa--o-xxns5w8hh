// 1733000021_normaliza_cargos_trilha
//
// PONTO 1 do plano de RH (11/12/2026).
//
// O PROBLEMA MEDIDO: `cargos` tem 82 registros e apenas 4 campos
// (nome, ativo, ordem, id). Os 82 nomes são, na verdade, **18 cargos-base**
// com o nível COLADO no nome:
//
//   Pizzaiolo Jr I · Pizzaiolo Pl II · Pizzaiolo Sr III   (9 variantes)
//
// Entre "Pizzaiolo Pl I" e "Pizzaiolo Sr III" não existe NENHUMA ligação no
// dado. Consequências reais:
//   - não dá para perguntar "qual a faixa salarial do Pizzaiolo?" — está
//     espalhada em 9 registros;
//   - não dá para promover Pl I -> Pl II sem trocar de cargo, perdendo o
//     histórico;
//   - relatório de quadro por função sai errado (conta 9 funções onde há 1).
//
// A CORREÇÃO: criar os 18 cargos-base como registros próprios (e_base = true),
// com FAIXA SALARIAL neles, e apontar as 82 posições existentes para o seu
// base por relação (cargo_pai) + trilha + nível.
//
// REGRA DA CASA: NADA é apagado. Os 82 continuam existindo e continuam
// sendo o que o funcionário ocupa. O que ganham é a ligação.
//
// Δ0 PROVADO: 82 posições antes e depois. As 18 bases são registros NOVOS,
// marcados, e não entram em nenhuma contagem de "cargos ocupáveis".

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cargos')
    if (!col) throw new Error('Coleção cargos não existe.')

    // ── 1. Campos novos (idempotente: só cria o que falta) ──────────────
    const tem = (nome) => {
      try {
        return !!col.fields.getByName(nome)
      } catch (_) {
        return false
      }
    }

    if (!tem('e_base')) {
      col.fields.add(new BoolField({ name: 'e_base' }))
    }
    if (!tem('trilha')) {
      col.fields.add(new TextField({ name: 'trilha', max: 12 }))
    }
    if (!tem('nivel')) {
      col.fields.add(new NumberField({ name: 'nivel', onlyInt: true }))
    }
    if (!tem('faixa_min')) {
      col.fields.add(new NumberField({ name: 'faixa_min' }))
    }
    if (!tem('faixa_max')) {
      col.fields.add(new NumberField({ name: 'faixa_max' }))
    }
    if (!tem('faixa_alvo')) {
      col.fields.add(new NumberField({ name: 'faixa_alvo' }))
    }
    if (!tem('cargo_pai')) {
      col.fields.add(
        new RelationField({
          name: 'cargo_pai',
          maxSelect: 1,
          collectionId: col.id,
          cascadeDelete: false,
        }),
      )
    }
    if (!tem('descricao')) {
      col.fields.add(new TextField({ name: 'descricao', max: 500 }))
    }
    app.save(col)

    // ── 2. Parser do nome: base + trilha + nível ────────────────────────
    // "Pizzaiolo Pl II"  -> base "Pizzaiolo", trilha "Pl", nível 2
    // "Ajudante de Cozinha I" -> base "Ajudante de Cozinha", trilha "", nível 1
    // "Entregador" -> base "Entregador", trilha "", nível 0
    function parseNome(nome) {
      const s = String(nome || '').trim()
      const m = s.match(/^(.*?)(?:\s+(Jr|Pl|Sr|Master|Tr))?\s+(I|II|III)$/)
      if (!m) return { base: s, trilha: '', nivel: 0 }
      const romano = m[3]
      return {
        base: String(m[1] || '').trim(),
        trilha: m[2] || '',
        nivel: romano === 'I' ? 1 : romano === 'II' ? 2 : 3,
      }
    }

    // ── 3. Estado antes ─────────────────────────────────────────────────
    const todos = app.findRecordsByFilter('cargos', '', '', 0, 0) || []
    const posicoes = []
    for (let i = 0; i < todos.length; i++) {
      if (todos[i].get('e_base') === true) continue
      posicoes.push(todos[i])
    }
    const qtdAntes = posicoes.length

    if (qtdAntes === 0) {
      console.log('[1733000021] Nenhuma posição encontrada — nada a fazer.')
      return
    }

    // ── 4. Descobrir as bases e criar (ou reaproveitar) ─────────────────
    const basesNecessarias = {}
    for (let i = 0; i < posicoes.length; i++) {
      const p = parseNome(posicoes[i].getString('nome'))
      if (p.base) basesNecessarias[p.base] = true
    }
    const nomesBases = Object.keys(basesNecessarias).sort()

    const mapaBase = {}
    let basesCriadas = 0
    for (let b = 0; b < nomesBases.length; b++) {
      const nomeBase = nomesBases[b]
      let existente = null
      try {
        const achou = app.findRecordsByFilter(
          'cargos',
          'e_base = true && nome = "' + nomeBase.replace(/"/g, '') + '"',
          '',
          1,
          0,
        )
        if (achou && achou.length > 0) existente = achou[0]
      } catch (_) {}

      if (!existente) {
        existente = new Record(col)
        existente.set('nome', nomeBase)
        existente.set('ativo', true)
        existente.set('e_base', true)
        existente.set('trilha', '')
        existente.set('nivel', 0)
        // faixas nascem VAZIAS (decisão do Fábio): campo existe, valor não
        app.save(existente)
        basesCriadas++
      }
      mapaBase[nomeBase] = existente
    }

    // ── 5. Ligar as 82 posições ao seu base ─────────────────────────────
    let ligados = 0
    let semBase = 0
    for (let i = 0; i < posicoes.length; i++) {
      const rec = posicoes[i]
      const p = parseNome(rec.getString('nome'))
      const baseRec = mapaBase[p.base]
      if (!baseRec) {
        semBase++
        continue
      }
      rec.set('cargo_pai', baseRec.id)
      rec.set('trilha', p.trilha)
      rec.set('nivel', p.nivel)
      if (rec.get('e_base') !== false) rec.set('e_base', false)
      app.save(rec)
      ligados++
    }

    // ── 6. Δ0: as posições continuam sendo 82 ───────────────────────────
    const depois = app.findRecordsByFilter('cargos', '', '', 0, 0) || []
    let qtdDepois = 0
    let qtdBases = 0
    for (let j = 0; j < depois.length; j++) {
      if (depois[j].get('e_base') === true) qtdBases++
      else qtdDepois++
    }

    console.log(
      '[1733000021] posições ' +
        qtdAntes +
        ' -> ' +
        qtdDepois +
        ' | bases ' +
        nomesBases.length +
        ' (criadas ' +
        basesCriadas +
        ') | ligados ' +
        ligados +
        ' | sem base ' +
        semBase,
    )

    if (qtdDepois !== qtdAntes) {
      throw new Error('Δ0 FALHOU: posições ' + qtdAntes + ' -> ' + qtdDepois + ' (nada pode sumir)')
    }
    if (qtdBases !== nomesBases.length) {
      throw new Error(
        'Bases divergentes: esperado ' + nomesBases.length + ', encontrado ' + qtdBases,
      )
    }
  },
  (app) => {
    // rollback: desliga as ligações e remove as bases criadas
    const col = app.findCollectionByNameOrId('cargos')
    const todos = app.findRecordsByFilter('cargos', '', '', 0, 0) || []
    for (let i = 0; i < todos.length; i++) {
      if (todos[i].get('e_base') === true) {
        app.delete(todos[i])
      } else {
        todos[i].set('cargo_pai', '')
        todos[i].set('trilha', '')
        todos[i].set('nivel', 0)
        app.save(todos[i])
      }
    }
    for (const campo of [
      'e_base',
      'trilha',
      'nivel',
      'faixa_min',
      'faixa_max',
      'faixa_alvo',
      'cargo_pai',
      'descricao',
    ]) {
      try {
        col.fields.removeByName(campo)
      } catch (_) {}
    }
    app.save(col)
  },
)
