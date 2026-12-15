/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0287: Permissões default completas para novos usuários e sincronização CERBERO.
 *
 * 1. Completa as permissões padrão para o usuário Fábio - Edge (id: 5d29lljbjodd0un)
 *    e quaisquer usuários existentes que possuam permissões parciais nos 6 módulos
 *    (financeiro, administracao_central, estoque, consumo_diario, caixa_diario, entregadores).
 * 2. Registra a regra CERBERO na coleção regras_negocio (DADO/QUANDO/ENTÃO) garantindo
 *    que todo usuário criado receba permissões em todos os 6 módulos do sistema
 *    segundo seu papel (Admin, Gestor ou Estoque) e exibição resiliente na lista.
 */

migrate(
  (app) => {
    const modulos = [
      'financeiro',
      'administracao_central',
      'estoque',
      'consumo_diario',
      'caixa_diario',
      'entregadores',
    ]

    const permissoesCol = app.findCollectionByNameOrId('permissoes')
    const usersCol = app.findCollectionByNameOrId('users')

    // Obter todos os usuários para garantir que todos tenham suas 6 permissões
    const users = app.findRecordsByFilter(usersCol, 'id != ""', 'created', 0, 0)

    for (const u of users) {
      const userId = u.id
      const role = (u.getString('role') || '').trim()

      for (const modulo of modulos) {
        let existing = null
        try {
          existing = app.findFirstRecordByFilter(permissoesCol, 'user = {:u} && modulo = {:m}', {
            u: userId,
            m: modulo,
          })
        } catch (_) {
          existing = null
        }

        if (!existing) {
          let nivel = 'sem_acesso'
          if (role === 'Admin') {
            nivel = 'admin'
          } else if (role === 'Gestor') {
            nivel =
              modulo === 'financeiro' || modulo === 'administracao_central' ? 'edicao' : 'consulta'
          } else {
            // Estoque / outros
            nivel =
              modulo === 'financeiro' || modulo === 'administracao_central'
                ? 'sem_acesso'
                : 'consulta'
          }

          const permRec = new Record(permissoesCol)
          permRec.set('user', userId)
          permRec.set('modulo', modulo)
          permRec.set('nivel', nivel)
          app.save(permRec)
          console.log(
            '[0287_permissoes_default_and_cerbero] Criada permissão ausente: user=' +
              userId +
              ' modulo=' +
              modulo +
              ' nivel=' +
              nivel,
          )
        }
      }
    }

    // Sincronização da regra CERBERO
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'AdministracaoCentral'
    const tituloRegra = 'Criação resiliente de usuários e permissões modulares completas'
    const statusRegra = 'Ativa'
    const origemRegra = '0.0.1248'
    const textoRegra =
      'DADO a criação de um novo usuário no sistema administrativo, QUANDO o formulário é submetido com sucesso pelo perfil Admin, ENTÃO o registro é persistido na coleção users, imediatamente inserido no estado local da lista com fallback de refetch e recebendo via hook de banco permissões ativas em todos os 6 módulos do sistema (financeiro, administracao_central, estoque, consumo_diario, caixa_diario, entregadores) em conformidade estrita com o papel atribuído (Admin com nível admin; Gestor com edição em financeiro/administração central e consulta nos demais; Estoque com consulta em estoque/consumo/caixa/entregadores e sem acesso nos demais).'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'modulo = {:m} && titulo = {:t}', {
        m: moduloRegra,
        t: tituloRegra,
      })
    } catch (_) {
      try {
        regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
          t: tituloRegra,
        })
      } catch (__) {
        regraExistente = null
      }
    }

    if (!regraExistente) {
      regraExistente = new Record(colRegras)
      regraExistente.set('modulo', moduloRegra)
      regraExistente.set('titulo', tituloRegra)
      regraExistente.set('filial', '')
    }

    regraExistente.set('status', statusRegra)
    regraExistente.set('origem', origemRegra)
    regraExistente.set('regra', textoRegra)

    app.save(regraExistente)
    console.log(
      '[0287_permissoes_default_and_cerbero] Regra CERBERO sincronizada: "' +
        tituloRegra +
        '" (id: ' +
        regraExistente.id +
        ').',
    )
  },
  (app) => {
    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Criação resiliente de usuários e permissões modulares completas',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
  },
)
