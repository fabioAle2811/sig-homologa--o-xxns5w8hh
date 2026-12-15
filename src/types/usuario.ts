import type { RecordModel } from 'pocketbase'

export type UsuarioRole = 'Admin' | 'Gestor' | 'Estoque'
export type UsuarioFilial = 'Santo Disco' | 'Spazio' | 'BSide'

export interface Usuario extends RecordModel {
  name: string
  email: string
  role: UsuarioRole
  filial: UsuarioFilial[] | UsuarioFilial | null
  ativo: boolean
  avatar: string | null
  created: string
}

export interface UsuarioCreateInput {
  name: string
  email: string
  password: string
  role: UsuarioRole
  filial?: UsuarioFilial[] | null
  ativo: boolean
}

export interface UsuarioUpdateInput {
  name?: string
  role?: UsuarioRole
  filial?: UsuarioFilial[] | null
  ativo?: boolean
}

export interface AlterarEmailResponse {
  success: boolean
  id: string
  email: string
  name: string
  unchanged?: boolean
}

export interface AlterarSenhaResponse {
  success: boolean
  id: string
  message: string
}
