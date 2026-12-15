import type { RecordModel } from 'pocketbase'
import type { Filial, SKU } from '@/types/inventory'

export interface Ambiente extends RecordModel {
  nome: string
  filialId: string
  descricao?: string
  ativo: boolean
  created: string
  updated: string
  expand?: {
    filialId?: Filial
  }
}

export interface AmbienteInput {
  nome: string
  filialId: string
  descricao?: string
  ativo?: boolean
}

export interface TemplateUserSummary {
  id: string
  name?: string
  email?: string
}

export interface Template extends RecordModel {
  nome: string
  filialId: string
  ambienteId?: string
  createdBy?: string
  descricao?: string
  ativo: boolean
  created: string
  updated: string
  expand?: {
    filialId?: Filial
    ambienteId?: Ambiente
    createdBy?: TemplateUserSummary
  }
}

export interface TemplateInput {
  nome: string
  filialId: string
  ambienteId?: string | null
  createdBy?: string | null
  descricao?: string
  ativo?: boolean
}

export interface TemplateItem extends RecordModel {
  templateId: string
  skuId: string
  ambienteId?: string
  ordem?: number
  created: string
  updated: string
  expand?: {
    skuId?: SKU
    ambienteId?: Ambiente
    templateId?: Template
  }
}

export interface TemplateItemInput {
  templateId: string
  skuId: string
  ambienteId?: string
  ordem?: number
}
