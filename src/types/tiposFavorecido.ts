import type { RecordModel } from 'pocketbase'

export type CorFavorecido =
  | 'Verde'
  | 'Azul'
  | 'Roxo'
  | 'Laranja'
  | 'Vermelho'
  | 'Cinza'
  | 'Amarelo'
  | 'Rosa'

export const COR_FAVORECIDO_OPTIONS: CorFavorecido[] = [
  'Verde',
  'Azul',
  'Roxo',
  'Laranja',
  'Vermelho',
  'Cinza',
  'Amarelo',
  'Rosa',
]

export interface TipoFavorecido extends RecordModel {
  nome: string
  descricao: string | null
  cor: CorFavorecido
  ordem: number | null
  ativo: boolean
  created: string
  updated: string
}

export type TipoFavorecidoCreateInput = {
  nome: string
  descricao?: string
  cor: CorFavorecido
  ordem?: number | null
  ativo?: boolean
}

export type TipoFavorecidoUpdateInput = Partial<TipoFavorecidoCreateInput>
