import type { RecordModel } from 'pocketbase'
import type { Template, Ambiente } from '@/types/ambientes-templates'
import type { Usuario } from '@/types/usuario'
import type { SKU } from '@/types/inventory'

export type UnidadeContagem = 'Santo Disco' | 'Spazio Santo Disco' | 'BSide'
export type TipoContagem = 'Semanal' | 'Mensal'
export type StatusContagem = 'Em andamento' | 'Finalizada' | 'Conferida'

export interface Contagem extends RecordModel {
  data: string
  unidade: UnidadeContagem
  tipo: TipoContagem
  status: StatusContagem
  responsavel: string
  total_itens: number
  itens_conferidos: number
  templateId?: string | null
  contadorId?: string | null
  dataContagem?: string | null
  gestorValidadorId?: string | null
  dataValidacao?: string | null
  ambienteCount?: number | null
  /** Filial da contagem, pelo id do cadastro Filiais (fase 2, 14/12/2026). */
  filial?: string | null
  expand?: {
    templateId?: Template | null
    contadorId?: Usuario | null
    gestorValidadorId?: Usuario | null
  }
  expand_templateId?: Template | null
  expand_contadorId?: Usuario | null
  expand_gestorValidadorId?: Usuario | null
  created: string
  updated: string
}

export interface ContagemItem extends RecordModel {
  contagem: string
  sku: string
  codigo: string
  item: string
  categoria: string
  unidade_medida: string
  estoque_sistema: number | null
  processado: number | null
  estoque_fisico: number | null
  contagem_parciais?: number[] | null
  divergencia: number | null
  observacao: string
  conferido: boolean
  ambienteId?: string | null
  ordem?: number | null
  expand?: {
    sku?: SKU | null
    ambienteId?: Ambiente | null
  }
  expand_ambienteId?: Ambiente | null
  created: string
  updated: string
}

export interface ContagemProgress {
  conferidos: number
  total: number
  percentage: number
}

export interface ContagemSummary {
  totalItens: number
  itensConferidos: number
  divergenciaTotal: number
  itensComDivergencia: number
}

export interface ContagemCreateInput {
  data: string
  /** Legado: o backend preenche a partir de filiais.unidade_legado. */
  unidade?: UnidadeContagem
  /** Filial pelo id do cadastro Filiais. Obrigatória quando não há template. */
  filialId?: string | null
  tipo: TipoContagem
  responsavel?: string
  status?: StatusContagem
  total_itens?: number
  itens_conferidos?: number
  templateId?: string | null
  contadorId?: string | null
  dataContagem?: string | null
  gestorValidadorId?: string | null
  dataValidacao?: string | null
  ambienteCount?: number | null
}

export type ContagemUpdateInput = Partial<ContagemCreateInput>

export interface ContagemItemCreateInput {
  contagem: string
  sku: string
  codigo: string
  item: string
  categoria: string
  unidade_medida: string
  estoque_sistema: number | null
  processado: number | null
  estoque_fisico: number | null
  contagem_parciais?: number[] | null
  divergencia: number | null
  observacao?: string
  conferido: boolean
  ambienteId?: string | null
  ordem?: number | null
}

export type ContagemItemUpdateInput = Partial<Omit<ContagemItemCreateInput, 'contagem' | 'sku'>>

export interface ContagemLinkResponse {
  success: boolean
  token: string
  ativo: boolean
  contagemId: string
  reused?: boolean
}

export interface ContagemLinkRevokeResponse {
  success: boolean
  contagemId: string
  revokedCount: number
  message: string
}

export interface PublicContagemData {
  id: string
  data: string
  unidade: UnidadeContagem
  tipo: TipoContagem
  status: StatusContagem
  responsavel?: string
  total_itens: number
  itens_conferidos: number
  templateId?: string | null
}

export interface PublicContagemItem {
  id: string
  contagem: string
  sku: string
  skuId?: string
  codigo: string
  item: string
  categoria: string
  unidade_medida: string
  estoque_sistema: number | null
  estoque_fisico: number | null
  divergencia: number | null
  conferido: boolean
  contagem_parciais: number[] | null
  ambienteId: string | null
  ambienteNome: string
  ordem: number
}

export interface PublicContagemPayload {
  contagem: PublicContagemData
  itens: PublicContagemItem[]
}

export interface PublicItemUpdateInput {
  token: string
  itemId: string
  estoque_fisico: number | null
  contagem_parciais: number[] | null
  conferido: boolean
}
