// Hook AFTER-create na coleção "users"
// Cria permissões padrão por módulo ao cadastrar um usuário.
//
// Regras JSVM do PocketBase:
// - Toda a lógica auxiliar deve viver inline no callback (nenhuma função auxiliar top-level pode ser referenciada dentro do callback).
// - Atomicidade com $app.runInTransaction.
// - Logs com prefixo [permissoes-default].

onRecordCreate((e) => {
  const nextRes = e.next()

  try {
    const userRec = e.record
    if (!userRec) {
      return nextRes
    }

    const userId = userRec.id
    if (!userId) {
      return nextRes
    }

    const role = (userRec.getString('role') || '').trim()

    // Mapeamento de níveis padrão por módulo segundo o role global
    // 6 módulos: financeiro, administracao_central, estoque, consumo_diario, caixa_diario, entregadores
    // Admin: admin em todos os 6 módulos
    // Gestor: edicao em financeiro e administracao_central; consulta nos outros 4
    // Estoque: consulta em estoque, consumo_diario, caixa_diario, entregadores; sem_acesso em financeiro e administracao_central
    const modulosConfig = [
      {
        modulo: 'financeiro',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'edicao' : 'sem_acesso',
      },
      {
        modulo: 'administracao_central',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'edicao' : 'sem_acesso',
      },
      {
        modulo: 'estoque',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'consulta' : 'consulta',
      },
      {
        modulo: 'consumo_diario',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'consulta' : 'consulta',
      },
      {
        modulo: 'caixa_diario',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'consulta' : 'consulta',
      },
      {
        modulo: 'entregadores',
        nivel: role === 'Admin' ? 'admin' : role === 'Gestor' ? 'consulta' : 'consulta',
      },
    ]

    const permissoesCol = $app.findCollectionByNameOrId('permissoes')

    $app.runInTransaction((txApp) => {
      for (let i = 0; i < modulosConfig.length; i++) {
        const item = modulosConfig[i]

        // Verificar idempotência: se já existe permissão para este (user, modulo), não duplicar
        try {
          const existing = txApp.findFirstRecordByData(
            'permissoes',
            'user',
            userId,
            'modulo',
            item.modulo,
          )
          if (existing) {
            continue
          }
        } catch (_) {
          // Registro não existe, pode criar
        }

        const permRecord = new Record(permissoesCol)
        permRecord.set('user', userId)
        permRecord.set('modulo', item.modulo)
        permRecord.set('nivel', item.nivel)

        txApp.save(permRecord)
      }
    })

    console.log(
      '[permissoes-default] Permissões padrão criadas para o usuário id=' +
        userId +
        ' role=' +
        role,
    )
  } catch (err) {
    console.error('[permissoes-default] Erro ao criar permissões padrão:', err)
  }

  return nextRes
}, 'users')
