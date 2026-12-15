import type { RecordModel } from 'pocketbase'

export type Modulo =
  | 'financeiro'
  | 'administracao_central'
  | 'estoque'
  | 'consumo_diario'
  | 'caixa_diario'
  | 'entregadores'

export type Nivel = 'sem_acesso' | 'consulta' | 'edicao' | 'admin'

export interface Permissao extends RecordModel {
  user: string
  modulo: Modulo
  nivel: Nivel
}

export const MODULOS: Modulo[] = [
  'financeiro',
  'administracao_central',
  'estoque',
  'consumo_diario',
  'caixa_diario',
  'entregadores',
]

export const NIVEIS: Nivel[] = ['sem_acesso', 'consulta', 'edicao', 'admin']

export const MODULO_LABELS: Record<Modulo, string> = {
  financeiro: 'Financeiro',
  administracao_central: 'Administração Central',
  estoque: 'Estoque',
  consumo_diario: 'Consumo Diário',
  caixa_diario: 'Caixa Diário',
  entregadores: 'Entregadores',
}

export const NIVEL_LABELS: Record<Nivel, string> = {
  sem_acesso: 'Sem acesso',
  consulta: 'Consulta',
  edicao: 'Edição',
  admin: 'Admin',
}
