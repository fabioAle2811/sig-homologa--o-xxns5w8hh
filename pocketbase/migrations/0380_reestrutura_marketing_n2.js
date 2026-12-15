/// <reference path="../pb_data/types.d.ts" />

// 0380 — Reestruturação do N2 MARKETING (4900001) — decisão do Fábio 07/11/2026
//
// Migra 10 contas N3 (folhas) para N4 sob 4 grupos N3 novos (já existentes, criados para isto):
//   4900018 Mídia Paga Digital (Performance)     ← 4900002 Google Ads · 4900003 Meta Ads · 4900009 TikTok Ads
//   4900019 Conteúdo e Relacionamento (Orgânico) ← 4900010 Email Marketing
//   4900020 Mídia Tradicional e Branding (Offline) ← 4900006 Outdoor e OOH · 4900007 Revistas · 4900008 Materiais Gráficos · 4900011 Brindes Corporativos
//   4900021 Serviços de Terceiros                ← 4900004 Social Media · 4900005 Agência
//
// - A API de request recusa mudar nivel/tipo após a criação (Cérbero) — por isso é migração server-side.
// - IDs NÃO mudam: lançamentos (24 no total, apontando por relation) permanecem intactos.
// - Idempotente: folha já migrada (N4/Analitica sob o grupo certo) é pulada na reexecução.
// - Trilha: 1 registro em audit_plano_contas por conta movida (usuario = Fábio, decisão 07/11).
// - Fail-fast: valida o estado completo ANTES do primeiro save; se algo divergir, nada é alterado.

migrate(
  (app) => {
    const MIG = '[0380_reestrutura_marketing]'
    const AUDIT_USER = 'pmw0uuska8ljc2y' // Fábio Alessandre — autor da decisão

    const GRUPOS = {
      4900018: [4900002, 4900003, 4900009],
      4900019: [4900010],
      4900020: [4900006, 4900007, 4900008, 4900011],
      4900021: [4900004, 4900005],
    }
    const N2_CODIGO = 4900001

    function findByCodigo(codigo) {
      const recs = app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
        c: Number(codigo),
      })
      return recs && recs.length > 0 ? recs[0] : null
    }

    // ---------- PASSO 1: validar o estado inteiro antes de tocar em qualquer registro ----------
    const n2 = findByCodigo(N2_CODIGO)
    if (!n2) {
      throw new Error(MIG + ' N2 4900001 MARKETING não encontrado — abortando sem alterar nada.')
    }

    const problemas = []
    const pendentes = [] // [{ folha, grupo }]

    for (const codGrupo of Object.keys(GRUPOS)) {
      const grupo = findByCodigo(codGrupo)
      if (!grupo) {
        problemas.push('grupo ' + codGrupo + ' ausente')
        continue
      }
      if (Number(grupo.get('nivel')) !== 3) problemas.push('grupo ' + codGrupo + ' não é N3')
      if (String(grupo.get('tipo')) !== 'Sintetica')
        problemas.push('grupo ' + codGrupo + ' não é Sintetica')
      if (grupo.getBool('ativo') !== true) problemas.push('grupo ' + codGrupo + ' inativo')
      if (Number(grupo.get('conta_pai_codigo')) !== N2_CODIGO)
        problemas.push('grupo ' + codGrupo + ' não está sob o N2 4900001')

      for (const codFolha of GRUPOS[codGrupo]) {
        const folha = findByCodigo(codFolha)
        if (!folha) {
          problemas.push('folha ' + codFolha + ' ausente')
          continue
        }
        const nivel = Number(folha.get('nivel'))
        const tipo = String(folha.get('tipo'))
        const paiCod = Number(folha.get('conta_pai_codigo'))

        const jaMigrada = nivel === 4 && tipo === 'Analitica' && paiCod === Number(codGrupo)
        const aMigrar = nivel === 3 && tipo === 'Sintetica' && paiCod === N2_CODIGO

        if (jaMigrada) continue // idempotência: nada a fazer
        if (!aMigrar) {
          problemas.push(
            'folha ' +
              codFolha +
              ' em estado inesperado (nivel=' +
              nivel +
              ' tipo=' +
              tipo +
              ' pai=' +
              paiCod +
              ')',
          )
          continue
        }

        // folha não pode ter filhos (seria virar avó N4)
        const filhos = app.findRecordsByFilter(
          'plano_contas_itens',
          'conta_pai = {:pid}',
          '',
          0,
          0,
          { pid: folha.id },
        )
        if (filhos && filhos.length > 0) {
          problemas.push('folha ' + codFolha + ' já possui ' + filhos.length + ' conta(s) filha(s)')
          continue
        }

        pendentes.push({ folha: folha, grupo: grupo })
      }
    }

    if (problemas.length > 0) {
      throw new Error(MIG + ' estado inesperado, nada foi alterado: ' + problemas.join(' · '))
    }

    if (pendentes.length === 0) {
      console.log(MIG + ' nada a fazer (já aplicada).')
      return
    }

    // ---------- PASSO 2: executar ----------
    const auditCol = app.findCollectionByNameOrId('audit_plano_contas')
    const movidas = []

    for (const p of pendentes) {
      const folha = p.folha
      const grupo = p.grupo
      const paiAntigoId = String(folha.getString('conta_pai') || '')
      const paiAntigoNome = String(folha.getString('conta_pai_nome') || '')

      folha.set('nivel', 4)
      folha.set('tipo', 'Analitica')
      folha.set('conta_pai', grupo.id)
      folha.set('conta_pai_codigo', Number(grupo.get('codigo')))
      folha.set('conta_pai_nome', grupo.getString('nome'))
      app.save(folha)

      movidas.push(
        String(folha.get('codigo')) +
          ' ' +
          folha.getString('nome') +
          ' → ' +
          String(grupo.get('codigo')) +
          ' ' +
          grupo.getString('nome'),
      )

      // trilha de auditoria (mesma coleção usada pelo hook de conta_pai)
      try {
        const auditRec = new Record(auditCol)
        auditRec.set('item', folha.id)
        auditRec.set('usuario', AUDIT_USER)
        auditRec.set('campo', 'reestrutura_marketing')
        auditRec.set('valor_anterior', paiAntigoId)
        auditRec.set('valor_novo', grupo.id)
        auditRec.set('valor_anterior_nome', paiAntigoNome)
        auditRec.set('valor_novo_nome', grupo.getString('nome'))
        app.save(auditRec)
      } catch (errAudit) {
        console.error(
          MIG + ' falha ao gravar auditoria p/ ' + String(folha.get('codigo')),
          errAudit,
        )
      }
    }

    console.log(MIG + ' concluída: ' + movidas.length + ' contas N3→N4 · ' + movidas.join(' | '))
  },
  (app) => {
    // DOWN: devolve as 10 folhas a N3 Sintetica sob o N2 4900001
    const MIG = '[0380_reestrutura_marketing DOWN]'
    const FOLHAS = [
      4900002, 4900003, 4900009, 4900010, 4900006, 4900007, 4900008, 4900011, 4900004, 4900005,
    ]
    const N2_CODIGO = 4900001

    function findByCodigo(codigo) {
      const recs = app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
        c: Number(codigo),
      })
      return recs && recs.length > 0 ? recs[0] : null
    }

    const n2 = findByCodigo(N2_CODIGO)
    if (!n2) {
      throw new Error(MIG + ' N2 4900001 não encontrado.')
    }

    for (const cod of FOLHAS) {
      const folha = findByCodigo(cod)
      if (!folha) continue
      folha.set('nivel', 3)
      folha.set('tipo', 'Sintetica')
      folha.set('conta_pai', n2.id)
      folha.set('conta_pai_codigo', Number(N2_CODIGO))
      folha.set('conta_pai_nome', n2.getString('nome'))
      app.save(folha)
    }
    console.log(MIG + ' folhas devolvidas a N3 sob 4900001.')
  },
)
