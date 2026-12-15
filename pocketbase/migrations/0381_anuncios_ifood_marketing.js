/// <reference path="../pb_data/types.d.ts" />

// 0381 — Variante A: migrar Anúncios iFood para o MARKETING (decisão do Fábio 07/11/2026)
//
// 2101117 "Anúncios iFood" (N3, DEDUÇÕES, chave 2000) sai da árvore de deduções e vira
// a N4 4900024 "Anúncios iFood" sob 4900018 Mídia Paga Digital (Performance), chave 4900.
// O código 2101117 não pode entrar na árvore 49 (Cérbero: 1º dígito = chave), então:
//   1. cria a N4 4900024 sob 4900018 (Analitica, habilita_lancamentos=true)
//   2. re-aponta TODOS os lançamentos da 2101117 para a conta nova (relation por ID;
//      inclui o 1 inativo, para o histórico inteiro ficar na mesma conta)
//   3. desativa a 2101117 (nunca deletar)
//   4. trilha: 2 registros em audit_plano_contas (criação + desativação, usuario = Fábio)
//
// Efeito no DRE (lido no código de /lancamentos/dre): INVESTIMENTO não entra no resultado —
// deduções jan–set caem de 355.351,13 para 335.228,04 (Δ −20.123,09); resultado sobe o mesmo valor.
//
// Idempotente: se 4900024 já existe com os lançamentos já apontados e a 2101117 inativa, é no-op.
// Fail-fast: valida o estado antes do primeiro save.
// DOWN: devolve os lançamentos à 2101117, reativa-a e remove a 4900024 (se sem filhos).

migrate(
  (app) => {
    const MIG = '[0381_anuncios_ifood_marketing]'
    const AUDIT_USER = 'pmw0uuska8ljc2y' // Fábio Alessandre — autor da decisão
    const COD_ORIGEM = 2101117
    const COD_GRUPO = 4900018
    const COD_NOVA = 4900024
    const NOME_NOVA = 'Anúncios iFood'

    function findByCodigo(codigo) {
      const recs = app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
        c: Number(codigo),
      })
      return recs && recs.length > 0 ? recs[0] : null
    }

    // ---------- PASSO 1: validar ----------
    const origem = findByCodigo(COD_ORIGEM)
    const grupo = findByCodigo(COD_GRUPO)
    const nova = findByCodigo(COD_NOVA)

    if (!origem) throw new Error(MIG + ' 2101117 não encontrada.')
    if (!grupo) throw new Error(MIG + ' grupo 4900018 não encontrado.')
    if (
      Number(grupo.get('nivel')) !== 3 ||
      String(grupo.get('tipo')) !== 'Sintetica' ||
      grupo.getBool('ativo') !== true
    ) {
      throw new Error(MIG + ' grupo 4900018 em estado inesperado.')
    }

    const lancOrigem = app.findRecordsByFilter('lancamentos', 'conta = {:cid}', 'data', 0, 0, {
      cid: origem.id,
    })

    // idempotência: já aplicada?
    if (nova && origem.getBool('ativo') === false) {
      let jaApontados = 0
      for (let i = 0; i < lancOrigem.length; i++) {
        // lançamentos ainda na origem = não aplicado
        jaApontados++
      }
      if (jaApontados === 0) {
        console.log(MIG + ' nada a fazer (já aplicada).')
        return
      }
    }

    if (nova)
      throw new Error(MIG + ' 4900024 já existe mas o estado não é o esperado — inspecionar antes.')

    const filhosOrigem = app.findRecordsByFilter(
      'plano_contas_itens',
      'conta_pai = {:pid}',
      '',
      0,
      0,
      { pid: origem.id },
    )
    if (filhosOrigem && filhosOrigem.length > 0) {
      throw new Error(MIG + ' 2101117 possui ' + filhosOrigem.length + ' filho(s) — abortando.')
    }

    // ---------- PASSO 2: criar a N4 4900024 ----------
    const col = app.findCollectionByNameOrId('plano_contas_itens')
    const novaRec = new Record(col)
    novaRec.set('chave_contabil', 4900)
    novaRec.set('chave_nome', 'INVESTIMENTO')
    novaRec.set('codigo', COD_NOVA)
    novaRec.set('nome', NOME_NOVA)
    novaRec.set('nivel', 4)
    novaRec.set('tipo', 'Analitica')
    novaRec.set('natureza', 'Investimento')
    novaRec.set('grupo', 'INVESTIMENTO')
    novaRec.set('conta_pai', grupo.id)
    novaRec.set('conta_pai_codigo', COD_GRUPO)
    novaRec.set('conta_pai_nome', grupo.getString('nome'))
    novaRec.set('ordem', 1)
    novaRec.set('ativo', true)
    novaRec.set('unidade_padrao', 'kzc1v8iajckfcez')
    novaRec.set('galho', 'conta_contabil')
    novaRec.set('habilita_lancamentos', true)
    novaRec.set('comportamento_item', '')
    app.save(novaRec)

    // ---------- PASSO 3: re-apontar lançamentos ----------
    let movidos = 0
    for (let i = 0; i < lancOrigem.length; i++) {
      const l = lancOrigem[i]
      l.set('conta', novaRec.id)
      app.save(l)
      movidos++
    }

    // ---------- PASSO 4: desativar a origem ----------
    origem.set('ativo', false)
    app.save(origem)

    // ---------- PASSO 5: trilha de auditoria ----------
    try {
      const auditCol = app.findCollectionByNameOrId('audit_plano_contas')
      const a1 = new Record(auditCol)
      a1.set('item', novaRec.id)
      a1.set('usuario', AUDIT_USER)
      a1.set('campo', 'migracao_anuncios_ifood_criacao')
      a1.set('valor_anterior', '')
      a1.set('valor_novo', String(COD_NOVA))
      a1.set('valor_anterior_nome', '')
      a1.set('valor_novo_nome', 'N4 criada sob 4900018 Mídia Paga Digital (Performance)')
      app.save(a1)

      const a2 = new Record(auditCol)
      a2.set('item', origem.id)
      a2.set('usuario', AUDIT_USER)
      a2.set('campo', 'migracao_anuncios_ifood_desativacao')
      a2.set('valor_anterior', 'ativa')
      a2.set('valor_novo', 'inativa')
      a2.set('valor_anterior_nome', 'Anúncios iFood (2101117) — DEDUÇÕES')
      a2.set('valor_novo_nome', movidos + ' lançamento(s) re-apontado(s) para 4900024')
      app.save(a2)
    } catch (errAudit) {
      console.error(MIG + ' falha ao gravar auditoria', errAudit)
    }

    console.log(
      MIG +
        ' concluída: 4900024 criada sob 4900018 · ' +
        movidos +
        ' lançamento(s) re-apontado(s) · 2101117 desativada.',
    )
  },
  (app) => {
    // DOWN: desfaz tudo
    const MIG = '[0381_anuncios_ifood_marketing DOWN]'

    function findByCodigo(codigo) {
      const recs = app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
        c: Number(codigo),
      })
      return recs && recs.length > 0 ? recs[0] : null
    }

    const origem = findByCodigo(2101117)
    const nova = findByCodigo(4900024)
    if (!origem || !nova) {
      console.log(MIG + ' estado já reverso, nada a fazer.')
      return
    }

    const lancNova = app.findRecordsByFilter('lancamentos', 'conta = {:cid}', 'data', 0, 0, {
      cid: nova.id,
    })
    for (let i = 0; i < lancNova.length; i++) {
      lancNova[i].set('conta', origem.id)
      app.save(lancNova[i])
    }

    origem.set('ativo', true)
    app.save(origem)

    const filhosNova = app.findRecordsByFilter(
      'plano_contas_itens',
      'conta_pai = {:pid}',
      '',
      0,
      0,
      { pid: nova.id },
    )
    if (!filhosNova || filhosNova.length === 0) {
      app.delete(nova)
    } else {
      console.log(MIG + ' 4900024 tem filhos; não removida.')
    }

    console.log(MIG + ' concluído: ' + lancNova.length + ' lançamento(s) devolvido(s) à 2101117.')
  },
)
