import type { Fornecedor, SKU } from '@/types/inventory'

export interface GrupoOption {
  id: string
  nome: string
  cod_grupo?: number
}

export interface SubgrupoOption {
  id: string
  nome: string
  grupo_id?: string
}

export interface NaturezaOption {
  id: string
  nome: string
}

export interface SubNaturezaOption {
  id: string
  nome: string
  natureza_id?: string
}

export interface MarcaOption {
  id: string
  nome: string
}

export interface UnidadeMedidaOption {
  id: string
  sigla: string
  nome: string
}

export interface FilialOption {
  id: string
  nome: string
  cor_identificacao?: string
}

export interface InsumoVendaCanalEntry {
  canal_id: string
  habilitado: boolean
  preco: number
}

export interface InsumoFormState {
  // Tab 1 — Dados Gerais
  item: string
  codigo: number | ''
  natureza: string // relation ID or string name
  destino: string[]
  marca: string // relation ID or string name
  ativo: boolean

  // Tab 2 — Classificação
  grupo: string // relation ID or string name
  cod_grupo: number | ''
  subgrupo: string // relation ID or string name
  sub_natureza: string // relation ID or string name
  fornecedor: string // relation ID

  // Tab 3 — Estoque e Custos
  conta_estoque: boolean
  estoque_atual: number | ''
  estoque_minimo: number | ''
  custo: number | ''
  custo_fallback?: boolean
  unidade_contagem: string
  unidade_compra: string
  unidade_consumo: string

  // Tab 4 — Conversões e Derivação
  item_pai: string
  fator_conversao_compra: number | ''
  fator_correcao: number | ''
  fator_conversao_estoque: number | ''
  fator_transformacao: number | ''
  fator_derivacao: number | ''

  // Observações
  observacoes: string

  // Venda por Canal
  venda_canais: InsumoVendaCanalEntry[]
}

export interface FornecedorOption {
  id: string
  nome: string
}

export interface ItemPaiOption {
  id: string
  item: string
}

export type InsumoEditorTab = 'dados-gerais' | 'classificacao' | 'estoque' | 'conversoes'

/** Build the initial form state from a loaded SKU record. */
export function skuToFormState(sku: SKU | null | undefined): InsumoFormState {
  if (!sku) {
    return {
      item: '',
      codigo: '',
      natureza: '',
      destino: [],
      marca: '',
      ativo: true,
      grupo: '',
      cod_grupo: 0,
      subgrupo: '',
      sub_natureza: '',
      fornecedor: '',
      conta_estoque: false,
      estoque_atual: '',
      estoque_minimo: '',
      custo: '',
      custo_fallback: false,
      unidade_contagem: '',
      unidade_compra: '',
      unidade_consumo: '',
      item_pai: '',
      fator_conversao_compra: '',
      fator_correcao: '',
      fator_conversao_estoque: '',
      fator_transformacao: '',
      fator_derivacao: '',
      observacoes: '',
      venda_canais: [],
    }
  }

  let destinoArray: string[] = []
  if (Array.isArray(sku.destino)) {
    destinoArray = (sku.destino as unknown[]).filter((d): d is string => typeof d === 'string')
  } else if (typeof sku.destino === 'string' && sku.destino.trim() !== '') {
    if (sku.destino === 'Ambas') {
      destinoArray = ['Santo Disco', 'Spazio Santo Disco']
    } else {
      destinoArray = sku.destino
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  }

  // PocketBase expands relation fields into sku.expand if available (defensive guards against non-objects)
  const rawExpand = (sku as unknown as { expand?: Record<string, unknown> })?.expand
  const expand: Record<string, unknown> =
    rawExpand && typeof rawExpand === 'object' ? rawExpand : {}

  const getRecordId = (val: unknown): string => {
    if (val && typeof val === 'object' && 'id' in val) {
      const id = (val as { id?: unknown }).id
      return typeof id === 'string' ? id : ''
    }
    return ''
  }

  // Handle naturezas, sub_naturezas, marcas, fornecedor, item_pai IDs from relations or expanded
  const naturezaId =
    typeof sku.natureza === 'string' && sku.natureza ? sku.natureza : getRecordId(expand.natureza)

  const marcaId = typeof sku.marca === 'string' && sku.marca ? sku.marca : getRecordId(expand.marca)

  const subNaturezaId =
    typeof sku.sub_natureza === 'string' && sku.sub_natureza
      ? sku.sub_natureza
      : getRecordId(expand.sub_natureza)

  const rawFornecedor = sku.fornecedor
  let fornecedorId = ''
  if (Array.isArray(rawFornecedor) && rawFornecedor.length > 0) {
    const first = rawFornecedor[0]
    fornecedorId = typeof first === 'string' ? first : getRecordId(first)
  } else if (typeof rawFornecedor === 'string') {
    fornecedorId = rawFornecedor
  } else {
    fornecedorId = getRecordId(expand.fornecedor)
  }

  const rawItemPai = sku.item_pai
  const itemPaiId = typeof rawItemPai === 'string' ? rawItemPai : getRecordId(expand.item_pai)

  const rawVendaCanais = Array.isArray(sku.venda_canais) ? sku.venda_canais : []
  const initialVendaCanais: InsumoVendaCanalEntry[] = (
    rawVendaCanais as { canal_id: unknown; habilitado?: unknown; preco?: unknown }[]
  )
    .filter(
      (entry) =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof entry.canal_id === 'string' &&
        entry.canal_id.trim() !== '',
    )
    .map((entry) => ({
      canal_id: String(entry.canal_id),
      habilitado: Boolean(entry.habilitado),
      preco: typeof entry.preco === 'number' && !isNaN(entry.preco) ? entry.preco : 0,
    }))

  return {
    item: sku.item ?? '',
    codigo: sku.codigo ?? '',
    natureza: naturezaId ?? '',
    destino: destinoArray,
    marca: marcaId ?? '',
    ativo: !!sku.ativo,

    grupo: sku.grupo ?? '',
    cod_grupo: typeof sku.cod_grupo === 'number' ? sku.cod_grupo : 0,
    subgrupo: sku.subgrupo ?? '',
    sub_natureza: subNaturezaId ?? '',
    fornecedor: fornecedorId ?? '',

    conta_estoque: !!sku.conta_estoque,
    estoque_atual: sku.estoque_atual ?? '',
    estoque_minimo: sku.estoque_minimo ?? '',
    custo: sku.custo ?? '',
    custo_fallback: !!sku.custo_fallback,
    unidade_contagem: sku.unidade_contagem ?? '',
    unidade_compra: sku.unidade_compra ?? '',
    unidade_consumo: sku.unidade_consumo ?? '',

    item_pai: itemPaiId ?? '',
    fator_conversao_compra: sku.fator_conversao_compra ?? '',
    fator_correcao: sku.fator_correcao ?? '',
    fator_conversao_estoque: sku.fator_conversao_estoque ?? '',
    fator_transformacao: sku.fator_transformacao ?? '',
    fator_derivacao: sku.fator_derivacao ?? '',

    observacoes: typeof sku.observacoes === 'string' ? sku.observacoes : '',
    venda_canais: initialVendaCanais,
  }
}

/**
 * Build the PocketBase update payload from form state.
 */
export function formStateToUpdatePayload(form: InsumoFormState): Record<string, unknown> {
  const numOrNull = (v: number | ''): number | null =>
    v === '' || v === null || (typeof v === 'number' && isNaN(v)) ? null : v

  return {
    // NOME NÃO É MAIS GRAVADO AQUI (Fábio, 09/12/2026).
    // O campo da tela é somente-leitura e espelha a conta de mesmo código.
    // Enviar `item` recriaria a ilha que acabamos de eliminar.
    codigo: numOrNull(form.codigo) ?? 0,
    natureza: form.natureza || null,
    destino: form.destino ?? [],
    marca: form.marca || null,
    ativo: form.ativo,

    // `grupo` NAO e mais gravado pela tela (Fabio, 08/12/2026).
    // Era texto apelido escolhido no Select e dividia a verdade com `cod_grupo`.
    // A tela agora so EXIBE o nome da conta; o dado continua no banco, corrigido
    // para bater com o Plano. `cod_grupo` segue sendo a ancora.
    cod_grupo: numOrNull(form.cod_grupo) ?? 0,
    subgrupo: form.subgrupo.trim(),
    sub_natureza: form.sub_natureza || null,
    fornecedor: form.fornecedor ? [form.fornecedor] : [],

    conta_estoque: form.conta_estoque,
    estoque_atual: numOrNull(form.estoque_atual),
    estoque_minimo: numOrNull(form.estoque_minimo),
    custo: numOrNull(form.custo),
    unidade_contagem: form.unidade_contagem.trim(),
    unidade_compra: form.unidade_compra.trim(),
    unidade_consumo: form.unidade_consumo.trim(),

    item_pai: form.item_pai || null,
    fator_conversao_compra: numOrNull(form.fator_conversao_compra),
    fator_correcao: numOrNull(form.fator_correcao),
    fator_conversao_estoque: numOrNull(form.fator_conversao_estoque),
    fator_transformacao: numOrNull(form.fator_transformacao),
    fator_derivacao: numOrNull(form.fator_derivacao),

    observacoes: typeof form.observacoes === 'string' ? form.observacoes.slice(0, 150) : '',
    venda_canais: Array.isArray(form.venda_canais)
      ? form.venda_canais.map((v) => ({
          canal_id: String(v.canal_id || ''),
          habilitado: Boolean(v.habilitado),
          preco: typeof v.preco === 'number' && !isNaN(v.preco) ? v.preco : 0,
        }))
      : [],
  }
}

/** Compare two form states field-by-field for dirty tracking. */
export function formStatesEqual(a: InsumoFormState, b: InsumoFormState): boolean {
  const keys = Object.keys(a) as (keyof InsumoFormState)[]
  for (const k of keys) {
    const valA = a[k]
    const valB = b[k]
    if (k === 'venda_canais') {
      const listA = (Array.isArray(valA) ? valA : []) as InsumoVendaCanalEntry[]
      const listB = (Array.isArray(valB) ? valB : []) as InsumoVendaCanalEntry[]
      if (listA.length !== listB.length) return false
      for (let i = 0; i < listA.length; i++) {
        const itemA = listA[i]
        const itemB = listB[i]
        if (!itemA || !itemB) return false
        if (
          itemA.canal_id !== itemB.canal_id ||
          itemA.habilitado !== itemB.habilitado ||
          Number(itemA.preco) !== Number(itemB.preco)
        ) {
          return false
        }
      }
    } else if (Array.isArray(valA) && Array.isArray(valB)) {
      if (valA.length !== valB.length) return false
      for (let i = 0; i < valA.length; i++) {
        if (valA[i] !== valB[i]) return false
      }
    } else if (valA !== valB) {
      return false
    }
  }
  return true
}

export type { Fornecedor, SKU }
