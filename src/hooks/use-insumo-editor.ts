import { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams } from 'react-router-dom'
import type { SKU } from '@/types/inventory'
import type {
  InsumoFormState,
  FornecedorOption,
  ItemPaiOption,
  GrupoOption,
  SubgrupoOption,
  NaturezaOption,
  SubNaturezaOption,
  MarcaOption,
  UnidadeMedidaOption,
  FilialOption,
  InsumoEditorTab,
  InsumoVendaCanalEntry,
} from '@/types/insumo-editor'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'
import { fetchCanaisVendaAtivos } from '@/services/cadastrosGerais'
import { skuToFormState, formStatesEqual } from '@/types/insumo-editor'
import {
  fetchInsumoById,
  updateInsumo,
  fetchGruposOptions,
  fetchSubgruposOptions,
  fetchNaturezasOptions,
  fetchSubNaturezasOptions,
  fetchMarcasOptions,
  fetchUnidadesMedidaOptions,
  fetchFornecedores,
  fetchFilialOptions,
  fetchItemPaiOptions,
  NotFoundError,
} from '@/services/insumo-editor'
import { fetchGrupos as fetchGruposBase } from '@/services/grupos-cadastros'
import type { Grupo as GrupoBase } from '@/types/cadastros'

export interface UseInsumoEditorResult {
  sku: SKU | null
  formState: InsumoFormState | null
  activeTab: InsumoEditorTab
  setActiveTab: (tab: InsumoEditorTab) => void
  dirty: boolean
  loading: boolean
  saving: boolean
  notFound: boolean
  error: string | null
  updateField: <K extends keyof InsumoFormState>(key: K, value: InsumoFormState[K]) => void
  save: () => Promise<{ ok: true } | { ok: false; error?: string }>
  resetForm: () => void
  refetch: () => void
  grupos: GrupoOption[]
  subgrupos: SubgrupoOption[]
  filteredSubgrupos: SubgrupoOption[]
  naturezas: NaturezaOption[]
  subNaturezas: SubNaturezaOption[]
  filteredSubNaturezas: SubNaturezaOption[]
  marcas: MarcaOption[]
  unidadesMedida: UnidadeMedidaOption[]
  fornecedores: FornecedorOption[]
  filiais: FilialOption[]
  itemPaiOptions: ItemPaiOption[]
  canaisVenda: CadastroGeralItem[]
  canaisVendaLoading: boolean
  canaisVendaError: boolean
  refetchCanaisVenda: () => Promise<CadastroGeralItem[]>
  updateCanalVenda: (canalId: string, habilitado: boolean, preco?: number) => void
  applyPrecoTodosCanais: (preco: number) => void
}

export function useInsumoEditor(): UseInsumoEditorResult {
  const { id } = useParams<{ id: string }>()

  const [sku, setSku] = useState<SKU | null>(null)
  const [original, setOriginal] = useState<InsumoFormState | null>(null)
  const [formState, setFormState] = useState<InsumoFormState | null>(null)
  const [activeTab, setActiveTab] = useState<InsumoEditorTab>('dados-gerais')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Options loaded for selects
  const [grupos, setGrupos] = useState<GrupoOption[]>([])
  const [gruposBase, setGruposBase] = useState<GrupoBase[]>([])
  const [subgrupos, setSubgrupos] = useState<SubgrupoOption[]>([])
  const [naturezas, setNaturezas] = useState<NaturezaOption[]>([])
  const [subNaturezas, setSubNaturezas] = useState<SubNaturezaOption[]>([])
  const [marcas, setMarcas] = useState<MarcaOption[]>([])
  const [unidadesMedida, setUnidadesMedida] = useState<UnidadeMedidaOption[]>([])
  const [fornecedores, setFornecedores] = useState<FornecedorOption[]>([])
  const [filiais, setFiliais] = useState<FilialOption[]>([])
  const [itemPaiOptions, setItemPaiOptions] = useState<ItemPaiOption[]>([])

  // Sale channels from cadastros (tipo='canal' && ativo=true)
  const [canaisVenda, setCanaisVenda] = useState<CadastroGeralItem[]>([])
  const [canaisVendaLoading, setCanaisVendaLoading] = useState(true)
  const [canaisVendaError, setCanaisVendaError] = useState(false)

  const loadCanaisVenda = useCallback(async () => {
    setCanaisVendaLoading(true)
    setCanaisVendaError(false)
    try {
      const activeChannels = await fetchCanaisVendaAtivos()
      setCanaisVenda(activeChannels)
      return activeChannels
    } catch (err: unknown) {
      console.error('Erro ao carregar canais de venda:', err)
      setCanaisVendaError(true)
      return []
    } finally {
      setCanaisVendaLoading(false)
    }
  }, [])

  // Carrega canais de venda no mount
  useEffect(() => {
    void loadCanaisVenda()
  }, [loadCanaisVenda])

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setNotFound(false)
    setError(null)
    try {
      const [record, activeChannels] = await Promise.all([
        fetchInsumoById(id),
        fetchCanaisVendaAtivos().catch(() => [] as CadastroGeralItem[]),
      ])
      if (activeChannels.length > 0) {
        setCanaisVenda(activeChannels)
      }

      const form = skuToFormState(record)

      // Hydrate venda_canais with active channels:
      // - Keep existing entries
      // - For active channels missing in stored JSON, add row with habilitado: false, preco: 0
      // - Preserve stored entries for channels that are inactive in cadastros (keep in state, don't drop)
      const currentStored = form.venda_canais || []
      const storedMap = new Map<string, InsumoVendaCanalEntry>()
      for (const entry of currentStored) {
        if (entry && entry.canal_id) {
          storedMap.set(entry.canal_id, entry)
        }
      }

      const hydratedList: InsumoVendaCanalEntry[] = [...currentStored]
      for (const ch of activeChannels) {
        if (!storedMap.has(ch.id)) {
          const newEntry: InsumoVendaCanalEntry = {
            canal_id: ch.id,
            habilitado: false,
            preco: 0,
          }
          storedMap.set(ch.id, newEntry)
          hydratedList.push(newEntry)
        }
      }

      form.venda_canais = hydratedList

      setSku(record)
      setOriginal(JSON.parse(JSON.stringify(form)))
      setFormState(form)
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        ('isAbort' in err || (err as Record<string, unknown>).status === 0)
      ) {
        return
      }
      if (err instanceof NotFoundError) {
        setNotFound(true)
      } else if (err instanceof Error) {
        setError(err.message)
      } else {
        setError('Erro ao carregar insumo. Tente novamente.')
      }
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  // Options fetched in parallel once on mount
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [f, p, g, gb, sg, nat, snat, m, u, fil] = await Promise.all([
        fetchFornecedores(),
        fetchItemPaiOptions(),
        fetchGruposOptions(),
        fetchGruposBase().catch(() => [] as GrupoBase[]),
        fetchSubgruposOptions(),
        fetchNaturezasOptions(),
        fetchSubNaturezasOptions(),
        fetchMarcasOptions(),
        fetchUnidadesMedidaOptions(),
        fetchFilialOptions(),
      ])
      if (cancelled) return
      setFornecedores(f)
      setItemPaiOptions(p)
      setGrupos(g)
      setGruposBase(gb)
      setSubgrupos(sg)
      setNaturezas(nat)
      setSubNaturezas(snat)
      setMarcas(m)
      setUnidadesMedida(u)
      setFiliais(fil)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Derive cod_grupo fallback if SKU has grupo name but cod_grupo is 0 or empty
  useEffect(() => {
    if (!formState || !Array.isArray(grupos) || grupos.length === 0) return
    const numCodGrupo = typeof formState.cod_grupo === 'number' ? formState.cod_grupo : 0
    if (numCodGrupo === 0 && formState.grupo) {
      const normalize = (s?: string | null) =>
        (s || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim()
      const target = normalize(formState.grupo)
      if (!target) return
      const matched = grupos.find(
        (g) =>
          g &&
          (normalize(g?.nome) === target ||
            (typeof g?.cod_grupo === 'number' && String(g.cod_grupo) === formState.grupo)),
      )
      if (matched && typeof matched.cod_grupo === 'number' && matched.cod_grupo > 0) {
        setFormState((prev) => (prev ? { ...prev, cod_grupo: matched.cod_grupo! } : prev))
        setOriginal((prev) => (prev ? { ...prev, cod_grupo: matched.cod_grupo! } : prev))
      }
    }
  }, [formState?.grupo, formState?.cod_grupo, grupos])

  // Derive filtered subgrupos strictly based on currently selected grupo numeric code (no fallback to all)
  const selectedCodGrupo = typeof formState?.cod_grupo === 'number' ? formState.cod_grupo : 0
  const filteredSubgrupos = useMemo(() => {
    if (!selectedCodGrupo || selectedCodGrupo <= 0) return []

    // 1. Get the selected group's name from loaded GrupoOption list via cod_grupo
    const selectedGrupoOption = (grupos || []).find((g) => g && g?.cod_grupo === selectedCodGrupo)
    const grupoNome = selectedGrupoOption?.nome || formState?.grupo || ''
    if (!grupoNome || !grupoNome.trim()) return []

    const normalize = (s?: string | null) =>
      (s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()

    const normalizedSelected = normalize(grupoNome)

    // 2. Match that name (accent-insensitive) to a record in the 'grupos' base collection to get its id
    // Also try matching by removing "MPP " prefix if needed (e.g. "MPP UTILIDADES" -> "UTILIDADES")
    const matchedBaseGrupo = (gruposBase || []).find((gb) => {
      if (!gb) return false
      const normGb = normalize(gb?.nome)
      return (
        normGb === normalizedSelected ||
        normGb === normalizedSelected.replace(/^mpp\s+/, '') ||
        normalizedSelected === `mpp ${normGb}`
      )
    })

    // 3. Filter subgrupos by that grupo_id
    if (!matchedBaseGrupo || !matchedBaseGrupo.id) return []
    return (subgrupos || []).filter((sg) => sg && sg?.grupo_id === matchedBaseGrupo.id)
  }, [subgrupos, grupos, gruposBase, selectedCodGrupo, formState?.grupo])

  // Derive filtered sub_naturezas strictly based on currently selected natureza (only: Matéria-prima, Consumo interno, Intermediário)
  const allowedInsumoSubNaturezas = useMemo(
    () => ['matéria-prima', 'materia-prima', 'consumo interno', 'intermediário', 'intermediario'],
    [],
  )

  const selectedNaturezaValue = formState?.natureza || ''
  const filteredSubNaturezas = useMemo(() => {
    const list = (subNaturezas || []).filter(
      (sn) =>
        sn && allowedInsumoSubNaturezas.includes(((sn?.nome as string) || '').trim().toLowerCase()),
    )
    if (!selectedNaturezaValue || !selectedNaturezaValue.trim()) return list
    const selectedNatObj = (naturezas || []).find(
      (n) =>
        n &&
        (n.id === selectedNaturezaValue ||
          ((n?.nome as string) || '').trim().toLowerCase() ===
            selectedNaturezaValue.trim().toLowerCase()),
    )
    if (!selectedNatObj || !selectedNatObj.id) return list
    return list.filter((sn) => sn && (!sn.natureza_id || sn.natureza_id === selectedNatObj.id))
  }, [subNaturezas, naturezas, selectedNaturezaValue, allowedInsumoSubNaturezas])

  // Synchronous dirty computation without useEffect lag
  const dirty = original !== null && formState !== null && !formStatesEqual(formState, original)

  const updateField = useCallback(
    <K extends keyof InsumoFormState>(key: K, value: InsumoFormState[K]) => {
      setFormState((prev) => {
        if (!prev) return prev
        const updated = { ...prev, [key]: value }
        // If changing grupo, reset subgrupo and keep cod_grupo consistent
        if (key === 'grupo') {
          updated.subgrupo = ''
          const normalize = (s?: string | null) =>
            (s || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim()
          const grupoName = typeof value === 'string' ? normalize(value) : ''
          const matchedGrupo = (grupos || []).find(
            (g) =>
              g.id === value ||
              normalize(g?.nome) === grupoName ||
              (typeof g?.cod_grupo === 'number' && String(g.cod_grupo) === value),
          )
          if (matchedGrupo && typeof matchedGrupo.cod_grupo === 'number') {
            updated.cod_grupo = matchedGrupo.cod_grupo
            updated.grupo = matchedGrupo.nome || ''
          }
        }
        // If changing cod_grupo directly, reset subgrupo and update grupo name
        if (key === 'cod_grupo') {
          updated.subgrupo = ''
          const numVal = typeof value === 'number' ? value : Number(value)
          const matchedGrupo = grupos.find((g) => g.cod_grupo === numVal)
          if (matchedGrupo) {
            updated.cod_grupo = matchedGrupo.cod_grupo ?? (numVal || '')
            updated.grupo = matchedGrupo.nome
          }
        }
        // If changing natureza, reset sub_natureza
        if (key === 'natureza') {
          updated.sub_natureza = ''
        }
        return updated
      })
    },
    [grupos],
  )

  const resetForm = useCallback(() => {
    if (original) setFormState(original)
  }, [original])

  const save = useCallback(async (): Promise<{ ok: true } | { ok: false; error?: string }> => {
    if (!id || !formState) return { ok: false, error: 'Insumo inválido ou não carregado.' }
    setSaving(true)
    try {
      await updateInsumo(id, formState)
      const freshRecord = await fetchInsumoById(id)
      const freshForm = skuToFormState(freshRecord)

      // Re-hydrate with current active channels so state remains consistent
      const currentStored = freshForm.venda_canais || []
      const storedMap = new Map<string, InsumoVendaCanalEntry>()
      for (const entry of currentStored) {
        if (entry && entry.canal_id) storedMap.set(entry.canal_id, entry)
      }
      const hydratedList: InsumoVendaCanalEntry[] = [...currentStored]
      for (const ch of canaisVenda) {
        if (!storedMap.has(ch.id)) {
          const newEntry: InsumoVendaCanalEntry = {
            canal_id: ch.id,
            habilitado: false,
            preco: 0,
          }
          storedMap.set(ch.id, newEntry)
          hydratedList.push(newEntry)
        }
      }
      freshForm.venda_canais = hydratedList

      setSku(freshRecord)
      setOriginal(JSON.parse(JSON.stringify(freshForm)))
      setFormState(freshForm)
      return { ok: true }
    } catch (err: unknown) {
      console.error('Error saving insumo:', err)
      const message = err instanceof Error ? err.message : undefined
      return { ok: false, error: message }
    } finally {
      setSaving(false)
    }
  }, [id, formState])

  return {
    sku,
    formState,
    activeTab,
    setActiveTab,
    dirty,
    loading,
    saving,
    notFound,
    error,
    updateField,
    save,
    resetForm,
    refetch: () => void load(),
    canaisVenda,
    canaisVendaLoading,
    canaisVendaError,
    refetchCanaisVenda: loadCanaisVenda,
    updateCanalVenda: useCallback((canalId: string, habilitado: boolean, preco?: number) => {
      setFormState((prev) => {
        if (!prev) return prev
        const list = [...(prev.venda_canais || [])]
        const idx = list.findIndex((it) => it.canal_id === canalId)
        if (idx >= 0) {
          const current = list[idx]
          list[idx] = {
            ...current,
            habilitado,
            preco:
              preco !== undefined
                ? preco
                : habilitado && (current.preco === undefined || current.preco === null)
                  ? 0
                  : (current.preco ?? 0),
          }
        } else {
          list.push({
            canal_id: canalId,
            habilitado,
            preco: preco !== undefined ? preco : 0,
          })
        }
        return { ...prev, venda_canais: list }
      })
    }, []),
    applyPrecoTodosCanais: useCallback((novoPreco: number) => {
      setFormState((prev) => {
        if (!prev) return prev
        const list = (prev.venda_canais || []).map((entry) => {
          if (entry.habilitado) {
            return { ...entry, preco: novoPreco }
          }
          return entry
        })
        return { ...prev, venda_canais: list }
      })
    }, []),
    grupos,
    subgrupos,
    filteredSubgrupos,
    naturezas,
    subNaturezas,
    filteredSubNaturezas,
    marcas,
    unidadesMedida,
    fornecedores,
    filiais,
    itemPaiOptions,
  }
}
