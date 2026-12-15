import pb from '@/lib/pocketbase/client'
import type { Permissao, Modulo, Nivel } from '@/types/permissoes'

/**
 * Busca as permissões do usuário logado na coleção `permissoes`.
 * A regra da coleção permite ao usuário listar apenas seus próprios registros.
 */
export async function fetchMinhasPermissoes(userId: string): Promise<Permissao[]> {
  try {
    return await pb.collection('permissoes').getFullList<Permissao>({
      filter: `user = "${userId}"`,
      requestKey: null,
    })
  } catch (err) {
    console.error('[permissoesService] Erro ao buscar permissões do usuário logado', err)
    throw err
  }
}

/**
 * Busca as permissões de um usuário específico (apenas Admin pode ler registros de outros).
 */
export async function fetchPermissoesUsuario(userId: string): Promise<Permissao[]> {
  try {
    return await pb.collection('permissoes').getFullList<Permissao>({
      filter: `user = "${userId}"`,
      requestKey: null,
    })
  } catch (err) {
    console.error(`[permissoesService] Erro ao buscar permissões do usuário ${userId}`, err)
    throw err
  }
}

/**
 * Atualiza o nível de um registro de permissão existente, ou cria o registro caso ainda não exista.
 */
export async function updatePermissaoNivel(id: string, nivel: Nivel): Promise<Permissao> {
  try {
    return await pb.collection('permissoes').update<Permissao>(id, { nivel }, { requestKey: null })
  } catch (err) {
    console.error(`[permissoesService] Erro ao atualizar permissão ${id}`, err)
    throw err
  }
}

/**
 * Salva ou cria uma permissão para um par (userId, modulo).
 */
export async function upsertPermissao(
  userId: string,
  modulo: Modulo,
  nivel: Nivel,
  existingId?: string,
): Promise<Permissao> {
  try {
    if (existingId) {
      return await pb
        .collection('permissoes')
        .update<Permissao>(existingId, { nivel }, { requestKey: null })
    }

    // Tentar localizar existente antes de criar para garantir idempotência
    try {
      const existing = await pb
        .collection('permissoes')
        .getFirstListItem<Permissao>(`user = "${userId}" && modulo = "${modulo}"`, {
          requestKey: null,
        })
      if (existing) {
        return await pb
          .collection('permissoes')
          .update<Permissao>(existing.id, { nivel }, { requestKey: null })
      }
    } catch (_) {
      // Not found, proceed to create
    }

    return await pb.collection('permissoes').create<Permissao>(
      {
        user: userId,
        modulo,
        nivel,
      },
      { requestKey: null },
    )
  } catch (err) {
    console.error(`[permissoesService] Erro ao salvar permissão para ${userId} - ${modulo}`, err)
    throw err
  }
}

/**
 * Retorna as permissões padrão baseadas na role do usuário (EMPTY state / fallback).
 * Admin: admin em todos os 6 módulos
 * Gestor: edicao em financeiro e administracao_central; consulta nos outros 4
 * Estoque: consulta em estoque, consumo_diario, caixa_diario, entregadores; sem_acesso em financeiro e administracao_central
 */
export function getDefaultPermissoes(role?: string): Record<Modulo, Nivel> {
  if (role === 'Admin') {
    return {
      financeiro: 'admin',
      administracao_central: 'admin',
      estoque: 'admin',
      consumo_diario: 'admin',
      caixa_diario: 'admin',
      entregadores: 'admin',
    }
  }

  if (role === 'Gestor') {
    return {
      financeiro: 'edicao',
      administracao_central: 'edicao',
      estoque: 'consulta',
      consumo_diario: 'consulta',
      caixa_diario: 'consulta',
      entregadores: 'consulta',
    }
  }

  // Padrão Estoque ou qualquer role não identificada
  return {
    financeiro: 'sem_acesso',
    administracao_central: 'sem_acesso',
    estoque: 'consulta',
    consumo_diario: 'consulta',
    caixa_diario: 'consulta',
    entregadores: 'consulta',
  }
}
