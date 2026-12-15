import pb from '@/lib/pocketbase/client'
import type { Filial, TipoFilial } from '@/types/inventory'

export interface FilialInput {
  nome: string
  tipo: TipoFilial
  ativa: boolean
  razao_social?: string
  cnpj?: string
  cor_identificacao?: string
  conta_padrao?: string
  nome_fantasia?: string
  inscricao_estadual?: string
  inscricao_municipal?: string
  data_fundacao?: string
  endereco_logradouro?: string
  endereco_numero?: string
  endereco_complemento?: string
  endereco_bairro?: string
  endereco_cidade?: string
  endereco_uf?: string
  endereco_cep?: string
  telefone?: string
  telefone_fixo?: string
  celular?: string
  whatsapp?: string
  email?: string
  website?: string
  observacoes?: string
  grupo_economico?: string
  filial_pai?: string
  status?: 'Ativa' | 'Rascunho' | 'Inativa'
  logo?: File | null | string
  instagram?: string
  facebook?: string
  formatos_atendimento?: string[]
  regime_tributario?: string
  participacao_societaria?: { nome: string; percentual: number }[] | null
}
export type FilialListItem = Filial

export async function fetchFiliais(): Promise<Filial[]> {
  return await pb.collection('filiais').getFullList<Filial>({
    sort: 'nome',
    requestKey: null,
  })
}

export async function createFilial(data: FilialInput | FormData): Promise<Filial> {
  return await pb.collection('filiais').create<Filial>(data)
}

export async function updateFilial(
  id: string,
  data: Partial<FilialInput> | FormData,
): Promise<Filial> {
  return await pb.collection('filiais').update<Filial>(id, data)
}

export interface MigracaoEmpresasResult {
  success: boolean
  message: string
  criados: number
  ja_existentes: number
  ignorados: number
}

export async function migrarEmpresasFiliais(): Promise<MigracaoEmpresasResult> {
  return await pb.send<MigracaoEmpresasResult>('/backend/v1/migrar-empresas-filiais', {
    method: 'POST',
  })
}

export interface BuscarCepResult {
  cep: string
  logradouro: string
  bairro: string
  cidade: string
  uf: string
}

export async function buscarCep(cep: string): Promise<BuscarCepResult> {
  return await pb.send<BuscarCepResult>('/backend/v1/buscar-cep', {
    method: 'POST',
    body: { cep },
  })
}

export interface BuscarCnaeResult {
  codigo: string
  descricao: string
}

export async function buscarCnae(codigo: string): Promise<BuscarCnaeResult> {
  return await pb.send<BuscarCnaeResult>('/backend/v1/buscar-cnae', {
    method: 'POST',
    body: { codigo },
  })
}

export interface BuscarCnpjResult {
  cnpj: string
  razao_social: string
  nome_fantasia: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  municipio: string
  uf: string
  cep: string
  email: string
  telefone: string
  cnae_fiscal_descricao?: string
}

export async function buscarCnpj(cnpj: string): Promise<BuscarCnpjResult> {
  const cleanCnpj = (cnpj || '').replace(/\D/g, '')
  return await pb.send<BuscarCnpjResult>('/backend/v1/buscar-cnpj', {
    method: 'POST',
    body: { cnpj: cleanCnpj },
  })
}

export async function deleteFilial(id: string): Promise<void> {
  await pb.collection('filiais').delete(id)
}
