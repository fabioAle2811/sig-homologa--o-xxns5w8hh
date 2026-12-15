import pb from '@/lib/pocketbase/client'
import type {
  Usuario,
  UsuarioCreateInput,
  UsuarioUpdateInput,
  AlterarEmailResponse,
  AlterarSenhaResponse,
} from '@/types/usuario'

/**
 * Lista todos os usuários do sistema (requer que o solicitante seja Admin —
 * garantido pelas regras de acesso da coleção `users`).
 */
export async function listUsuarios(): Promise<Usuario[]> {
  try {
    return await pb.collection('users').getFullList<Usuario>({
      sort: 'name',
      requestKey: null,
    })
  } catch (err) {
    console.error('[usuariosService] Erro ao listar usuários', err)
    throw err
  }
}

/**
 * Cria um novo usuário de autenticação.
 */
export async function createUsuario(data: UsuarioCreateInput): Promise<Usuario> {
  try {
    const payload: Record<string, unknown> = {
      name: data.name,
      email: data.email,
      emailVisibility: true,
      password: data.password,
      passwordConfirm: data.password,
      role: data.role,
      filial: Array.isArray(data.filial) ? data.filial : data.filial ? [data.filial] : [],
      ativo: data.ativo,
    }
    return await pb.collection('users').create<Usuario>(payload)
  } catch (err) {
    console.error('[usuariosService] Erro ao criar usuário', err)
    throw err
  }
}

/**
 * Atualiza campos de um usuário existente.
 * ATENÇÃO: NÃO envia o campo `email` no PATCH normal, pois `email` é campo protegido
 * de autenticação no PocketBase e é rejeitado em atualizações por usuários comuns (mesmo Admin).
 * Para alterar e-mail, use a função `alterarEmailUsuario`.
 * Para alterar senha, use a função `alterarSenhaUsuario` (evita exigência de oldPassword do PocketBase).
 */
export async function updateUsuario(id: string, data: UsuarioUpdateInput): Promise<Usuario> {
  try {
    const payload: Record<string, unknown> = {}
    if (typeof data.name === 'string') {
      payload.name = data.name.trim()
    }
    if (typeof data.role === 'string') {
      payload.role = data.role
    }
    if (data.filial !== undefined) {
      payload.filial = Array.isArray(data.filial) ? data.filial : data.filial ? [data.filial] : []
    }
    if (typeof data.ativo === 'boolean') {
      payload.ativo = data.ativo
    }
    // GARANTIA: Em NENHUM caso enviar email, password ou passwordConfirm no PATCH normal.
    // O PATCH conterá estritamente: name, role, filial e ativo.
    delete (payload as Record<string, unknown>).email
    delete (payload as Record<string, unknown>).password
    delete (payload as Record<string, unknown>).passwordConfirm
    delete (payload as Record<string, unknown>).oldPassword

    return await pb.collection('users').update<Usuario>(id, payload)
  } catch (err) {
    console.error('[usuariosService] Erro ao atualizar usuário', err)
    throw err
  }
}

/**
 * Altera a senha de um usuário através do hook seguro no backend
 * (POST /backend/v1/usuarios/senha), que executa com privilégio de sistema
 * sem exigir oldPassword.
 */
export async function alterarSenhaUsuario(
  userId: string,
  novaSenha: string,
): Promise<AlterarSenhaResponse> {
  try {
    return await pb.send<AlterarSenhaResponse>('/backend/v1/usuarios/senha', {
      method: 'POST',
      body: {
        userId,
        novaSenha,
      },
    })
  } catch (err) {
    console.error('[usuariosService] Erro ao alterar senha do usuário', err)
    throw err
  }
}

/**
 * Altera o e-mail de um usuário através do hook seguro no backend
 * (POST /backend/v1/usuarios/email), que executa com privilégio de sistema.
 */
export async function alterarEmailUsuario(
  userId: string,
  novoEmail: string,
): Promise<AlterarEmailResponse> {
  try {
    return await pb.send<AlterarEmailResponse>('/backend/v1/usuarios/email', {
      method: 'POST',
      body: {
        userId,
        novoEmail: novoEmail.trim(),
      },
    })
  } catch (err) {
    console.error('[usuariosService] Erro ao alterar e-mail do usuário', err)
    throw err
  }
}

/**
 * Exclui um usuário (apenas Admin, garantido pelas regras de acesso).
 */
export async function deleteUsuario(id: string): Promise<void> {
  try {
    await pb.collection('users').delete(id, { requestKey: null })
  } catch (err) {
    console.error('[usuariosService] Erro ao excluir usuário', err)
    throw err
  }
}
