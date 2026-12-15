import type { RecordModel } from 'pocketbase'

export type TipoOpcaoCadastro = 'tipo_operacao' | 'modalidade' | 'bandeira' | 'canal'

export interface CadastroGeralItem extends RecordModel {
  tipo: TipoOpcaoCadastro
  nome: string
  ativo: boolean
}

export type CadastroGeralCreateInput = {
  tipo: TipoOpcaoCadastro
  nome: string
  ativo?: boolean
}

export type CadastroGeralUpdateInput = {
  nome?: string
  ativo?: boolean
}
