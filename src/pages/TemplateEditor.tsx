import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Loader2,
  Plus,
  Trash2,
  Search,
  RefreshCw,
  AlertTriangle,
  X,
  Package,
  Building2,
  MapPin,
  Calendar,
  User,
  Pencil,
  Check,
  Copy,
  GripVertical,
  ChevronUp,
  ChevronDown,
  Download,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogOverlay,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import { useAuth } from '@/context/AuthContext'
import { fetchFiliais } from '@/services/filiais'
import { fetchAmbientes } from '@/services/ambientes'
import { fetchGrupos } from '@/services/grupos-cadastros'
import {
  fetchTemplateById,
  fetchTemplateItens,
  createTemplate,
  updateTemplate,
  syncTemplateItens,
  cloneTemplate,
} from '@/services/templates'
import pb from '@/lib/pocketbase/client'
import type { Filial, SKU } from '@/types/inventory'
import type { Ambiente, Template, TemplateItem } from '@/types/ambientes-templates'
import type { Grupo } from '@/types/cadastros'

interface LocalTemplateItem {
  id?: string // existing pb record id if any
  skuId: string
  skuNome: string
  codigo: string | number
  unidade: string
  ambienteId?: string
  ordem: number
}

function formatDate(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== 'string') return '—'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return '—'
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const year = d.getFullYear()
    return `${day}/${month}/${year}`
  } catch {
    return '—'
  }
}

function resolveUserDisplayName(userObj: any): string | null {
  if (!userObj) return null
  try {
    if (typeof userObj === 'string') {
      const trimmed = userObj.trim()
      return trimmed.length > 0 ? trimmed : null
    }
    if (typeof userObj === 'object') {
      if (userObj.name && typeof userObj.name === 'string' && userObj.name.trim()) {
        return userObj.name.trim()
      }
      if (userObj.email && typeof userObj.email === 'string' && userObj.email.trim()) {
        return userObj.email.trim()
      }
      if (userObj.username && typeof userObj.username === 'string' && userObj.username.trim()) {
        return userObj.username.trim()
      }
    }
  } catch {
    return null
  }
  return null
}

export default function TemplateEditor() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEditMode = Boolean(id && id !== 'new')
  const { toast } = useToast()
  const { user } = useAuth()

  // Loaded template (for display in edit mode banner)
  const [templateRecord, setTemplateRecord] = useState<Template | null>(null)

  // In edit mode: is the header currently being edited?
  // (In create mode, it is always editable form)
  const [isEditingHeader, setIsEditingHeader] = useState(false)

  // Form states
  const [nome, setNome] = useState('')
  const [filialId, setFilialId] = useState('')
  const [ambienteId, setAmbienteId] = useState<string>('NONE')
  const [descricao, setDescricao] = useState('')

  // Itens state
  const [itens, setItens] = useState<LocalTemplateItem[]>([])
  const [initialItensCount, setInitialItensCount] = useState(0)

  /* Paginacao da lista de itens.
     Motivo: um template real tem 95 linhas e a tabela nao paginava — a pagina
     chegava a 6.460px de rolagem. Paginar mexe com a REORDENACAO (drag and
     drop), que trabalha com indices da lista inteira: por isso o indice usado
     no arrastar/soltar e o indice GLOBAL (offset + posicao na pagina), nunca o
     indice da linha visivel. Trocar de pagina NAO altera a ordem. */
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(50)

  // Drag and drop state
  const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null)
  const [dragOverItemIndex, setDragOverItemIndex] = useState<number | null>(null)
  const [dropPosition, setDropPosition] = useState<'above' | 'below' | null>(null)

  // Catalogs
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [ambientes, setAmbientes] = useState<Ambiente[]>([])
  const [loadingAmbientes, setLoadingAmbientes] = useState(false)

  // Loading & error
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [touched, setTouched] = useState({ nome: false, filialId: false })

  // Trava de concorrência e controle de ciclo de vida (prevenção de race conditions com useRealtime)
  const isMountedRef = useRef(true)
  const isLoadingRef = useRef(false)
  const isSavingRef = useRef(false)

  // Modal dialog "Adicionar Insumos"
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalSearch, setModalSearch] = useState('')
  const [modalSearchTerm, setModalSearchTerm] = useState('')
  const [modalGrupoFilter, setModalGrupoFilter] = useState<string>('ALL')
  const [availableGrupos, setAvailableGrupos] = useState<Grupo[]>([])
  const [allEligibleSkus, setAllEligibleSkus] = useState<SKU[]>([])
  const [loadingSkus, setLoadingSkus] = useState(false)
  const [selectedSkuIds, setSelectedSkuIds] = useState<Set<string>>(new Set())

  // Delete item dialog
  const [itemToDeleteIndex, setItemToDeleteIndex] = useState<number | null>(null)

  // Clone template state
  const [cloneModalOpen, setCloneModalOpen] = useState(false)
  const [cloneName, setCloneName] = useState('')
  const [cloning, setCloning] = useState(false)

  // Debounce modal search
  useEffect(() => {
    const handler = setTimeout(() => {
      setModalSearchTerm(modalSearch.trim())
    }, 300)
    return () => clearTimeout(handler)
  }, [modalSearch])

  // Lifecycle tracking
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  // Keep isSavingRef in sync
  useEffect(() => {
    isSavingRef.current = saving
  }, [saving])

  // Helper to safely load active ambientes for a filial
  const loadAmbientesForFilial = useCallback(async (targetFilialId: string) => {
    if (!targetFilialId) {
      if (isMountedRef.current) setAmbientes([])
      return []
    }
    try {
      if (isMountedRef.current) setLoadingAmbientes(true)
      const list = await fetchAmbientes(targetFilialId)
      if (!isMountedRef.current) return []
      const safeList = Array.isArray(list) ? list : []
      const activeOnly = safeList.filter((a) => a && a.ativo !== false)
      setAmbientes(activeOnly)
      return activeOnly
    } catch (err) {
      console.error('[TemplateEditor] Erro ao buscar ambientes:', err)
      if (isMountedRef.current) setAmbientes([])
      return []
    } finally {
      if (isMountedRef.current) setLoadingAmbientes(false)
    }
  }, [])

  // Load initial template & filial data com trava isLoadingRef
  const loadData = useCallback(async () => {
    if (isLoadingRef.current) {
      return
    }

    try {
      isLoadingRef.current = true
      if (isMountedRef.current) {
        setLoading(true)
        setLoadError(false)
      }

      let filiaisList: Filial[] = []
      try {
        const rawFiliais = await fetchFiliais()
        filiaisList = Array.isArray(rawFiliais) ? rawFiliais : []
      } catch (filialErr) {
        console.error('[TemplateEditor] Erro ao buscar filiais:', filialErr)
        filiaisList = []
      }
      if (!isMountedRef.current) return
      setFiliais(filiaisList)

      if (isEditMode && id && id !== 'new') {
        let tmpl: Template | null = null
        try {
          tmpl = await fetchTemplateById(id)
        } catch (tmplErr) {
          console.error('[TemplateEditor] Erro ao buscar template:', tmplErr)
          throw tmplErr
        }

        if (!isMountedRef.current) return

        setTemplateRecord(tmpl)
        setNome(tmpl?.nome || '')
        setFilialId(tmpl?.filialId || '')
        setAmbienteId(tmpl?.ambienteId || 'NONE')
        setDescricao(tmpl?.descricao || '')

        // Load itens safely
        let rawItens: TemplateItem[] = []
        try {
          rawItens = await fetchTemplateItens(id)
        } catch (itemErr) {
          console.error('[TemplateEditor] Erro ao buscar itens do template:', itemErr)
          rawItens = []
        }
        if (!isMountedRef.current) return

        const safeRawItens = Array.isArray(rawItens) ? rawItens : []
        setInitialItensCount(safeRawItens.length)

        const mapped: LocalTemplateItem[] = []
        for (let i = 0; i < safeRawItens.length; i++) {
          const item = safeRawItens[i]
          if (!item) continue
          try {
            const skuObj = item.expand && typeof item.expand === 'object' ? item.expand.skuId : null
            const skuNome =
              skuObj &&
              typeof skuObj === 'object' &&
              typeof skuObj.item === 'string' &&
              skuObj.item.trim()
                ? skuObj.item.trim()
                : 'Insumo não identificado'
            const codigo =
              skuObj &&
              typeof skuObj === 'object' &&
              skuObj.codigo != null &&
              String(skuObj.codigo).trim() !== ''
                ? String(skuObj.codigo)
                : '—'
            const unidade =
              skuObj && typeof skuObj === 'object'
                ? skuObj.unidade_contagem || skuObj.unidade_consumo || skuObj.unidade_compra || 'UN'
                : 'UN'
            const ordemVal =
              typeof item.ordem === 'number' && !isNaN(item.ordem) ? item.ordem : i + 1

            mapped.push({
              id: item.id || undefined,
              skuId: item.skuId || (skuObj && typeof skuObj === 'object' ? skuObj.id : '') || '',
              skuNome,
              codigo,
              unidade: typeof unidade === 'string' ? unidade : 'UN',
              ambienteId: item.ambienteId || undefined,
              ordem: ordemVal,
            })
          } catch (mapErr) {
            console.error('[TemplateEditor] Erro ao mapear item individual:', mapErr)
            mapped.push({
              id: item.id || undefined,
              skuId: item.skuId || '',
              skuNome: 'Insumo não identificado',
              codigo: '—',
              unidade: 'UN',
              ambienteId: item.ambienteId || undefined,
              ordem: i + 1,
            })
          }
        }
        if (!isMountedRef.current) return
        setItens(mapped)

        // Load ambientes for this template's filial
        if (tmpl?.filialId) {
          try {
            await loadAmbientesForFilial(tmpl.filialId)
          } catch (ambErr) {
            console.error('[TemplateEditor] Erro ao carregar ambientes da filial:', ambErr)
          }
        }
      } else {
        // Create mode: start with editable form, default to first filial if available
        if (!isMountedRef.current) return
        setTemplateRecord(null)
        setIsEditingHeader(true)
        if (filiaisList.length > 0) {
          const firstFilialId = filiaisList[0]?.id || ''
          setFilialId(firstFilialId)
          setAmbienteId('NONE')
          if (firstFilialId) {
            try {
              await loadAmbientesForFilial(firstFilialId)
            } catch (ambErr) {
              console.error('[TemplateEditor] Erro ao carregar ambientes da filial padrão:', ambErr)
            }
          }
        }
      }
    } catch (err) {
      console.error('[TemplateEditor] Erro ao inicializar dados:', err)
      if (isMountedRef.current) {
        setLoadError(true)
        toast({
          title: 'Não foi possível carregar os dados do template',
          description: 'Tente novamente.',
          variant: 'destructive',
        })
      }
    } finally {
      isLoadingRef.current = false
      if (isMountedRef.current) {
        setLoading(false)
      }
    }
  }, [id, isEditMode, loadAmbientesForFilial, toast])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Realtime subscription na coleção 'templates': ignora eventos durante loadData ou save
  useRealtime<Template>(
    'templates',
    useCallback(
      (e) => {
        try {
          if (!isMountedRef.current) return
          if (isLoadingRef.current || isSavingRef.current) {
            return
          }
          if (!isEditMode || !id || id === 'new') return
          if (e.record && e.record.id === id) {
            if (e.action === 'update' || e.action === 'delete') {
              loadData()
            }
          }
        } catch (realtimeErr) {
          console.warn(
            '[TemplateEditor] Erro ao processar evento realtime de templates:',
            realtimeErr,
          )
        }
      },
      [id, isEditMode, loadData],
    ),
    isEditMode && Boolean(id && id !== 'new'),
  )

  // Realtime subscription na coleção 'template_itens': ignora eventos durante loadData ou save
  useRealtime<TemplateItem>(
    'template_itens',
    useCallback(
      (e) => {
        try {
          if (!isMountedRef.current) return
          if (isLoadingRef.current || isSavingRef.current) {
            return
          }
          if (!isEditMode || !id || id === 'new') return
          // Apenas reage a itens vinculados a este template específico
          if (e.record && e.record.templateId === id) {
            loadData()
          }
        } catch (realtimeErr) {
          console.warn(
            '[TemplateEditor] Erro ao processar evento realtime de template_itens:',
            realtimeErr,
          )
        }
      },
      [id, isEditMode, loadData],
    ),
    isEditMode && Boolean(id && id !== 'new'),
  )

  // Reload ambientes when filial changes
  const handleFilialChange = async (newFilialId: string) => {
    setFilialId(newFilialId)
    setTouched((prev) => ({ ...prev, filialId: true }))
    setAmbienteId('NONE')
    await loadAmbientesForFilial(newFilialId)
  }

  // Load eligible skus when opening modal
  const openAddInsumosModal = async () => {
    setIsModalOpen(true)
    setModalSearch('')
    setModalSearchTerm('')
    setModalGrupoFilter('ALL')
    setSelectedSkuIds(new Set())
    try {
      setLoadingSkus(true)
      const [rawSkus, gruposList] = await Promise.all([
        pb
          .collection('skus')
          .getFullList<SKU>({
            filter: 'ativo = true && conta_estoque = true',
            sort: 'item',
            requestKey: null,
          })
          .catch((err) => {
            console.error('[TemplateEditor] Erro ao buscar skus:', err)
            return [] as SKU[]
          }),
        fetchGrupos().catch((err) => {
          console.error('[TemplateEditor] Erro ao buscar grupos cadastros:', err)
          return [] as Grupo[]
        }),
      ])

      const skus = Array.isArray(rawSkus) ? rawSkus : []
      setAvailableGrupos(Array.isArray(gruposList) ? gruposList : [])

      // Get current template filial name
      const currentFilial = (Array.isArray(filiais) ? filiais : []).find(
        (f) => f && f.id === filialId,
      )
      const filialNome = currentFilial?.nome?.trim()

      // Filter SKUs by template filial destino
      const filteredByDestino = skus.filter((sku) => {
        if (!sku) return false
        if (!filialNome && !filialId) return true

        const rawDestino = sku.destino
        if (rawDestino === null || rawDestino === undefined) return true

        let destinoArray: string[] = []
        if (Array.isArray(rawDestino)) {
          destinoArray = rawDestino
        } else if (typeof rawDestino === 'string') {
          if (rawDestino.trim() === '') return true
          destinoArray = rawDestino
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        } else {
          return true
        }

        if (destinoArray.length === 0) return true

        return destinoArray.some((d) => {
          if (typeof d !== 'string') return false
          const trimmed = d.trim()
          if (
            filialNome &&
            (trimmed === filialNome || trimmed.toLowerCase() === filialNome.toLowerCase())
          ) {
            return true
          }
          if (filialId && trimmed === filialId) {
            return true
          }
          if (
            trimmed === 'Ambas' ||
            trimmed === 'TODAS' ||
            trimmed.toLowerCase() === 'ambas' ||
            trimmed.toLowerCase() === 'todas'
          ) {
            return true
          }
          return false
        })
      })

      setAllEligibleSkus(filteredByDestino)
    } catch (err) {
      console.error('[TemplateEditor] Erro ao carregar insumos:', err)
      toast({
        title: 'Não foi possível carregar os insumos',
        variant: 'destructive',
      })
    } finally {
      setLoadingSkus(false)
    }
  }

  // Set of already added SKU ids
  const existingSkuIds = useMemo(() => {
    try {
      if (!Array.isArray(itens)) return new Set<string>()
      return new Set(itens.map((i) => (i && i.skuId ? i.skuId : '')).filter(Boolean))
    } catch (err) {
      console.error('[TemplateEditor] Erro em existingSkuIds useMemo:', err)
      return new Set<string>()
    }
  }, [itens])

  // Filtered skus for modal (Search + Group filter)
  const filteredSkus = useMemo(() => {
    try {
      const term = (modalSearchTerm || '').toLowerCase()
      const grupo = modalGrupoFilter || 'ALL'
      return (allEligibleSkus || []).filter((sku) => {
        if (!sku) return false

        // Group filter match
        if (grupo !== 'ALL') {
          const skuGrupo = (sku.grupo || '').trim()
          if (skuGrupo.toLowerCase() !== grupo.toLowerCase()) {
            return false
          }
        }

        // Text search match
        if (term) {
          const nomeMatch = (sku.item || '').toLowerCase().includes(term)
          const codMatch = String(sku.codigo != null ? sku.codigo : '')
            .toLowerCase()
            .includes(term)
          const grupoMatch = (sku.grupo || '').toLowerCase().includes(term)
          return nomeMatch || codMatch || grupoMatch
        }

        return true
      })
    } catch (err) {
      console.error('[TemplateEditor] Erro em filteredSkus useMemo:', err)
      return []
    }
  }, [allEligibleSkus, modalSearchTerm, modalGrupoFilter])

  // Items visible in the modal that are selectable (not already in template)
  const selectableVisibleSkus = useMemo(() => {
    try {
      return (filteredSkus || []).filter((sku) => sku && sku.id && !existingSkuIds.has(sku.id))
    } catch {
      return []
    }
  }, [filteredSkus, existingSkuIds])

  // Check if all selectable visible skus are currently selected
  const areAllVisibleSelected = useMemo(() => {
    try {
      if (!selectableVisibleSkus || selectableVisibleSkus.length === 0) return false
      return selectableVisibleSkus.every((sku) => sku && sku.id && selectedSkuIds.has(sku.id))
    } catch {
      return false
    }
  }, [selectableVisibleSkus, selectedSkuIds])

  // Check if some (but not all) selectable visible skus are selected
  const isSomeVisibleSelected = useMemo(() => {
    try {
      if (!selectableVisibleSkus || selectableVisibleSkus.length === 0 || areAllVisibleSelected)
        return false
      return selectableVisibleSkus.some((sku) => sku && sku.id && selectedSkuIds.has(sku.id))
    } catch {
      return false
    }
  }, [selectableVisibleSkus, selectedSkuIds, areAllVisibleSelected])

  // Toggle select all visible items
  const handleToggleSelectAllVisible = () => {
    setSelectedSkuIds((prev) => {
      const next = new Set(prev)
      if (areAllVisibleSelected) {
        // Deselect all selectable visible skus
        selectableVisibleSkus.forEach((s) => {
          if (s && s.id) next.delete(s.id)
        })
      } else {
        // Select all selectable visible skus
        selectableVisibleSkus.forEach((s) => {
          if (s && s.id) next.add(s.id)
        })
      }
      return next
    })
  }

  // Pre-calculate count of eligible items per group for the current filial
  const grupoItemCounts = useMemo(() => {
    try {
      const counts = new Map<string, number>()
      const safeEligible = Array.isArray(allEligibleSkus) ? allEligibleSkus : []
      for (const sku of safeEligible) {
        if (!sku) continue
        const rawGrupo = typeof sku.grupo === 'string' ? sku.grupo.trim() : ''
        if (rawGrupo && rawGrupo !== 'ALL') {
          const lowerKey = rawGrupo.toLowerCase()
          counts.set(lowerKey, (counts.get(lowerKey) || 0) + 1)
        }
      }
      return counts
    } catch {
      return new Map<string, number>()
    }
  }, [allEligibleSkus])

  // Group options: only include groups that have at least 1 eligible item for this filial (count > 0)
  const grupoOptions = useMemo(() => {
    try {
      const map = new Map<string, string>() // normalized lower -> canonical display name
      const safeEligible = Array.isArray(allEligibleSkus) ? allEligibleSkus : []

      // 1. Groups from eligible skus
      for (const s of safeEligible) {
        if (s && typeof s.grupo === 'string' && s.grupo.trim() && s.grupo.trim() !== 'ALL') {
          const trimmed = s.grupo.trim()
          const lower = trimmed.toLowerCase()
          if (!map.has(lower)) {
            map.set(lower, trimmed)
          }
        }
      }

      // 2. Also consider groups from 'grupos' collection only if they have items in allEligibleSkus
      if (Array.isArray(availableGrupos)) {
        for (const g of availableGrupos) {
          if (g && typeof g.nome === 'string' && g.nome.trim() && g.nome.trim() !== 'ALL') {
            const trimmed = g.nome.trim()
            const lower = trimmed.toLowerCase()
            const count = grupoItemCounts.get(lower) || 0
            if (count > 0 && !map.has(lower)) {
              map.set(lower, trimmed)
            }
          }
        }
      }

      // Filter out any groups that have 0 eligible items and sort
      const validGroups: string[] = []
      for (const [lowerKey, displayName] of map.entries()) {
        const count = grupoItemCounts.get(lowerKey) || 0
        if (count > 0) {
          validGroups.push(displayName)
        }
      }

      return validGroups.sort((a, b) => a.localeCompare(b, 'pt-BR'))
    } catch {
      return []
    }
  }, [availableGrupos, allEligibleSkus, grupoItemCounts])

  const toggleSkuSelection = (skuId: string) => {
    if (!skuId) return
    setSelectedSkuIds((prev) => {
      const next = new Set(prev)
      if (next.has(skuId)) {
        next.delete(skuId)
      } else {
        next.add(skuId)
      }
      return next
    })
  }

  const handleAddSelectedSkus = () => {
    const newItems: LocalTemplateItem[] = []
    let nextOrdem = Array.isArray(itens) ? itens.length : 0

    const safeSkus = Array.isArray(allEligibleSkus) ? allEligibleSkus : []
    for (const sku of safeSkus) {
      if (!sku || !sku.id) continue
      if (selectedSkuIds.has(sku.id) && !existingSkuIds.has(sku.id)) {
        nextOrdem += 1
        newItems.push({
          skuId: sku.id,
          skuNome: sku.item || 'Insumo sem nome',
          codigo: sku.codigo != null ? sku.codigo : '—',
          unidade: sku.unidade_contagem || sku.unidade_consumo || sku.unidade_compra || 'UN',
          ordem: nextOrdem,
          ambienteId: ambienteId === 'NONE' ? undefined : ambienteId,
        })
      }
    }

    setItens((prev) => {
      const combined = [...(Array.isArray(prev) ? prev : []), ...newItems]
      // Re-index all sequentially 1, 2, 3...
      return combined.map((it, idx) => ({ ...it, ordem: idx + 1 }))
    })
    setIsModalOpen(false)
  }

  const handleRemoveItem = (index: number) => {
    setItens((prev) => {
      const filtered = (Array.isArray(prev) ? prev : []).filter((_, idx) => idx !== index)
      // Recalculate ordem sequentially
      return filtered.map((it, idx) => ({ ...it, ordem: idx + 1 }))
    })
    setItemToDeleteIndex(null)
  }

  const handleItemOrdemChange = (index: number, val: number) => {
    setItens((prev) => {
      const copy = [...(Array.isArray(prev) ? prev : [])]
      if (!copy[index]) return prev
      copy[index] = {
        ...copy[index],
        ordem: isNaN(val) ? 0 : val,
      }
      return copy
    })
  }

  // Drag and drop handlers
  const handleDragStart = (e: React.DragEvent<HTMLElement>, index: number) => {
    setDraggedItemIndex(index)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(index))
  }

  const handleDragOver = (e: React.DragEvent<HTMLElement>, index: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    const targetRect = e.currentTarget.getBoundingClientRect()
    const relativeY = e.clientY - targetRect.top
    const isAbove = relativeY < targetRect.height / 2

    setDragOverItemIndex(index)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleDragLeave = (_e: React.DragEvent<HTMLElement>) => {
    // Only reset if we actually left the target area
  }

  const handleDrop = (e: React.DragEvent<HTMLElement>, targetIndex: number) => {
    e.preventDefault()
    if (draggedItemIndex === null || draggedItemIndex === undefined) {
      setDraggedItemIndex(null)
      setDragOverItemIndex(null)
      setDropPosition(null)
      return
    }

    const sourceIndex = draggedItemIndex
    if (sourceIndex === targetIndex) {
      setDraggedItemIndex(null)
      setDragOverItemIndex(null)
      setDropPosition(null)
      return
    }

    setItens((prev) => {
      const list = [...(Array.isArray(prev) ? prev : [])]
      const [movedItem] = list.splice(sourceIndex, 1)
      if (!movedItem) return prev

      // Calculate new target index based on drop position
      let insertIndex = targetIndex
      if (sourceIndex < targetIndex) {
        // If moving down and dropped below target, targetIndex already shifted by -1 due to splice
        insertIndex = dropPosition === 'above' ? targetIndex - 1 : targetIndex
      } else {
        // If moving up and dropped below target
        insertIndex = dropPosition === 'below' ? targetIndex + 1 : targetIndex
      }

      insertIndex = Math.max(0, Math.min(insertIndex, list.length))
      list.splice(insertIndex, 0, movedItem)

      // Re-assign ordem sequentially 1, 2, 3...
      return list.map((it, idx) => ({
        ...it,
        ordem: idx + 1,
      }))
    })

    setDraggedItemIndex(null)
    setDragOverItemIndex(null)
    setDropPosition(null)
  }

  const handleDragEnd = () => {
    setDraggedItemIndex(null)
    setDragOverItemIndex(null)
    setDropPosition(null)
  }

  // Keyboard reordering accessibility helper
  const handleMoveItem = (fromIndex: number, direction: 'up' | 'down') => {
    const toIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1
    if (toIndex < 0 || toIndex >= itens.length) return

    setItens((prev) => {
      const list = [...(Array.isArray(prev) ? prev : [])]
      const [movedItem] = list.splice(fromIndex, 1)
      if (!movedItem) return prev
      list.splice(toIndex, 0, movedItem)
      return list.map((it, idx) => ({
        ...it,
        ordem: idx + 1,
      }))
    })
  }

  // Form validation
  const nomeValid = (nome || '').trim().length >= 2
  const filialValid = Boolean(filialId && filialId.trim())
  const isFormValid = nomeValid && filialValid

  // Constraint: if template has existing items (saved or locally added), disable Filial in edit mode
  const hasItemsAdded = (Array.isArray(itens) ? itens.length : 0) > 0 || initialItensCount > 0
  const isFilialDisabled = isEditMode && hasItemsAdded
  const isAmbienteDisabled = (Array.isArray(ambientes) ? ambientes.length : 0) === 0

  // Cancel edit header in edit mode
  const handleCancelHeaderEdit = () => {
    if (templateRecord) {
      setNome(templateRecord.nome || '')
      setFilialId(templateRecord.filialId || '')
      setAmbienteId(templateRecord.ambienteId || 'NONE')
      setDescricao(templateRecord.descricao || '')
    }
    setIsEditingHeader(false)
  }

  // Open clone dialog in edit mode
  const handleOpenClone = () => {
    const baseName = templateRecord?.nome || nome || 'Template'
    setCloneName(`${baseName} (cópia)`)
    setCloneModalOpen(true)
  }

  // Confirm clone
  const handleConfirmClone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!id || id === 'new' || !cloneName.trim() || cloneName.trim().length < 2 || cloning) return

    try {
      setCloning(true)
      const cloned = await cloneTemplate(id, cloneName.trim(), user?.id || null)
      toast({
        title: 'Template clonado com sucesso',
      })
      setCloneModalOpen(false)
      navigate(`/templates/${cloned.id}`)
    } catch (err) {
      console.error('[TemplateEditor] Erro ao clonar template:', err)
      toast({
        title: 'Não foi possível clonar o template',
        description: 'Tente novamente.',
        variant: 'destructive',
      })
      setCloning(false)
    }
  }

  const isCloneNameValid = (cloneName || '').trim().length >= 2

  // Save full template (header + items)
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setTouched({ nome: true, filialId: true })

    if (!isFormValid || saving) return

    try {
      setSaving(true)
      let targetTemplateId = id
      const finalAmbienteId = ambienteId && ambienteId !== 'NONE' ? ambienteId : null

      if (isEditMode && id) {
        // Edit mode: save template (do NOT modify createdBy)
        await updateTemplate(id, {
          nome: (nome || '').trim(),
          filialId,
          ambienteId: finalAmbienteId,
          descricao: (descricao || '').trim() || undefined,
        })
      } else {
        // Create mode: save template with createdBy set to authenticated user id
        const currentUserId = user?.id || null
        const created = await createTemplate({
          nome: (nome || '').trim(),
          filialId,
          ambienteId: finalAmbienteId,
          createdBy: currentUserId,
          descricao: (descricao || '').trim() || undefined,
          ativo: true,
        })
        targetTemplateId = created.id
      }

      if (targetTemplateId) {
        // Sync items: auto-propagate template's ambienteId to each template_itens record
        const safeItemsToSave = Array.isArray(itens) ? itens : []
        await syncTemplateItens(
          targetTemplateId,
          safeItemsToSave.map((it, idx) => ({
            id: it.id,
            skuId: it.skuId,
            ambienteId: finalAmbienteId || undefined,
            ordem: typeof it.ordem === 'number' && !isNaN(it.ordem) ? it.ordem : idx + 1,
          })),
        )
      }

      toast({
        title: 'Template salvo com sucesso',
      })
      navigate('/templates')
    } catch (err: unknown) {
      console.error('[TemplateEditor] Erro ao salvar template:', err)
      let desc = 'Verifique os campos e tente novamente.'
      if (err && typeof err === 'object') {
        const errorObj = err as Record<string, unknown>
        if (errorObj.status === 429) {
          desc = 'Muitas requisições simultâneas. Aguarde alguns segundos e tente novamente.'
        } else if (typeof errorObj.message === 'string' && errorObj.message) {
          desc = errorObj.message
        }
      }
      toast({
        title: 'Não foi possível salvar o template',
        description: desc,
        variant: 'destructive',
      })
      setSaving(false)
    }
  }

  // Exportar template para XLSX
  const [exportingXlsx, setExportingXlsx] = useState(false)

  const handleExportXlsx = useCallback(() => {
    try {
      setExportingXlsx(true)
      const safeList = Array.isArray(itens) ? itens : []
      if (safeList.length === 0) {
        toast({
          title: 'Template sem itens para exportar',
          description: 'Adicione pelo menos um insumo ao template antes de exportar.',
          variant: 'destructive',
        })
        return
      }

      // Ordenar itens por ordem crescente
      const sortedItens = [...safeList].sort((a, b) => {
        const orderA = typeof a.ordem === 'number' && !isNaN(a.ordem) ? a.ordem : 0
        const orderB = typeof b.ordem === 'number' && !isNaN(b.ordem) ? b.ordem : 0
        return orderA - orderB
      })

      // Resolver nome do ambiente do item ou do template
      const getAmbienteName = (itemAmbId?: string) => {
        const targetAmbId =
          itemAmbId ||
          templateRecord?.ambienteId ||
          (ambienteId !== 'NONE' ? ambienteId : undefined)
        if (!targetAmbId) return 'Sem ambiente'
        const found = (Array.isArray(ambientes) ? ambientes : []).find(
          (a) => a && a.id === targetAmbId,
        )
        return found?.nome || 'Sem ambiente'
      }

      const rows = sortedItens.map((item, idx) => ({
        Ordem: typeof item.ordem === 'number' && !isNaN(item.ordem) ? item.ordem : idx + 1,
        Código:
          item.codigo != null && String(item.codigo).trim() !== '' ? String(item.codigo) : '—',
        Insumo: item.skuNome || 'Insumo sem nome',
        Unidade: item.unidade || 'UN',
        Ambiente: getAmbienteName(item.ambienteId),
      }))

      const worksheet = XLSX.utils.json_to_sheet(rows)
      worksheet['!cols'] = [
        { wch: 10 }, // Ordem
        { wch: 16 }, // Código
        { wch: 38 }, // Insumo
        { wch: 12 }, // Unidade
        { wch: 24 }, // Ambiente
      ]

      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Itens do Template')

      // Gerar nome do arquivo: template-<nome-sanitizado>-<YYYY-MM-DD>.xlsx
      const rawName = (templateRecord?.nome || nome || 'template').trim()
      const sanitizedName = rawName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // remove acentos
        .replace(/[^a-z0-9]+/g, '-') // substitui caracteres especiais e espaços por traço
        .replace(/^-+|-+$/g, '') // remove traços no início e fim
      const now = new Date()
      const year = now.getFullYear()
      const month = String(now.getMonth() + 1).padStart(2, '0')
      const day = String(now.getDate()).padStart(2, '0')
      const dateSuffix = `${year}-${month}-${day}`
      const filename = `${sanitizedName || 'template'}-${dateSuffix}.xlsx`

      XLSX.writeFile(workbook, filename)

      toast({
        title: 'Planilha exportada com sucesso',
        description: `O arquivo "${filename}" foi baixado.`,
      })
    } catch (err) {
      console.error('[TemplateEditor] Erro ao exportar XLSX:', err)
      toast({
        title: 'Erro ao exportar planilha',
        description: 'Não foi possível gerar o arquivo XLSX. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setExportingXlsx(false)
    }
  }, [itens, templateRecord, nome, ambienteId, ambientes, toast])

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  // Safe array references
  const safeItens = Array.isArray(itens) ? itens : []

  /* Recorte visivel da lista. `offsetItens` e o indice GLOBAL da primeira
     linha da pagina — e ele que alimenta o drag and drop, para que mover uma
     linha na pagina 2 mova o item certo da lista inteira. */
  const totalItensPaginas = Math.max(1, Math.ceil(safeItens.length / perPage))
  const paginaItensAtual = Math.min(Math.max(1, page), totalItensPaginas)
  const offsetItens = (paginaItensAtual - 1) * perPage
  const itensDaPagina = safeItens.slice(offsetItens, offsetItens + perPage)
  const safeFiliais = Array.isArray(filiais) ? filiais : []
  const safeAmbientes = Array.isArray(ambientes) ? ambientes : []

  // Resolve banner display values for edit mode with robust useMemo + try/catch
  const displayFilialNome = useMemo(() => {
    try {
      if (
        templateRecord?.expand?.filialId &&
        typeof templateRecord.expand.filialId === 'object' &&
        typeof templateRecord.expand.filialId.nome === 'string' &&
        templateRecord.expand.filialId.nome.trim()
      ) {
        return templateRecord.expand.filialId.nome.trim()
      }
      const targetId = templateRecord?.filialId || filialId
      if (targetId) {
        const match = (Array.isArray(filiais) ? filiais : []).find((f) => f && f.id === targetId)
        if (match?.nome && typeof match.nome === 'string') {
          return match.nome
        }
      }
      return '—'
    } catch (err) {
      console.error('[TemplateEditor] Erro em displayFilialNome:', err)
      return '—'
    }
  }, [templateRecord, filiais, filialId])

  const displayAmbienteNome = useMemo(() => {
    try {
      if (
        templateRecord?.expand?.ambienteId &&
        typeof templateRecord.expand.ambienteId === 'object' &&
        typeof templateRecord.expand.ambienteId.nome === 'string' &&
        templateRecord.expand.ambienteId.nome.trim()
      ) {
        return templateRecord.expand.ambienteId.nome.trim()
      }
      const currentAmbId = templateRecord?.ambienteId || (ambienteId !== 'NONE' ? ambienteId : null)
      if (!currentAmbId) return null
      const match = (Array.isArray(ambientes) ? ambientes : []).find(
        (a) => a && a.id === currentAmbId,
      )
      if (match?.nome && typeof match.nome === 'string') {
        return match.nome
      }
      return null
    } catch (err) {
      console.error('[TemplateEditor] Erro em displayAmbienteNome:', err)
      return null
    }
  }, [templateRecord, ambienteId, ambientes])

  const displayCreatedByNome = useMemo(() => {
    try {
      if (templateRecord?.expand?.createdBy) {
        const expandedName = resolveUserDisplayName(templateRecord.expand.createdBy)
        if (expandedName) return expandedName
      }
      // If template was just created or createdBy is current user
      if (templateRecord?.createdBy) {
        if (user && user.id === templateRecord.createdBy) {
          const uName = resolveUserDisplayName(user)
          if (uName) return uName
        }
      }
      return null
    } catch (err) {
      console.error('[TemplateEditor] Erro em displayCreatedByNome:', err)
      return null
    }
  }, [templateRecord, user])

  const displayCreatedAt = useMemo(() => {
    try {
      return formatDate(templateRecord?.created)
    } catch (err) {
      console.error('[TemplateEditor] Erro em displayCreatedAt:', err)
      return '—'
    }
  }, [templateRecord])

  try {
    return (
      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-300 pb-20">
        {/* Page Header */}
        <div className="flex items-center gap-4 border-b border-border pb-5">
          <Button
            variant="outline"
            size="icon"
            onClick={() => navigate('/templates')}
            aria-label="Voltar para Templates"
            title="Voltar para Templates"
            className="h-8 w-8 rounded-sm border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {isEditMode ? 'Editar Template' : 'Novo Template'}
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {isEditMode
                ? 'Visualize ou edite as configurações e lista de insumos do template'
                : 'Defina a lista de insumos padronizada para contagens'}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="bg-card rounded-xl border border-border p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="h-12 bg-muted/60 rounded-lg animate-pulse" />
              <div className="h-12 bg-muted/60 rounded-lg animate-pulse" />
              <div className="h-12 bg-muted/60 rounded-lg animate-pulse" />
              <div className="h-12 bg-muted/60 rounded-lg animate-pulse" />
            </div>
            <div className="h-40 bg-muted/30 rounded-lg animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-border">
            <p className="text-sm text-muted-foreground">
              Ocorreu um erro ao carregar os dados do template.
            </p>
            <Button
              variant="outline"
              onClick={loadData}
              className="h-8 border-border text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Tentar novamente
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-8">
            {/* HEADER SECTION: READ-ONLY BANNER OR EDITABLE FORM */}
            {isEditMode && !isEditingHeader ? (
              /* EDIT MODE READ-ONLY BANNER */
              <div className="bg-card rounded-xl border border-border p-6 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
                      {templateRecord?.nome || nome || 'Template sem nome'}
                    </h2>
                    {templateRecord?.descricao ? (
                      <p className="text-sm text-muted-foreground">{templateRecord.descricao}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleExportXlsx}
                      aria-label="Exportar template para XLSX"
                      title="Exportar template para XLSX"
                      disabled={saving || cloning || exportingXlsx || safeItens.length === 0}
                      className="h-8 px-2.5 rounded-sm border-border gap-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {exportingXlsx ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>Exportar XLSX</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleOpenClone}
                      aria-label="Clonar template"
                      title="Clonar template"
                      disabled={saving || cloning}
                      className="h-8 px-2.5 rounded-sm border-border gap-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Copy className="w-4 h-4" />
                      <span>Clonar</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setIsEditingHeader(true)}
                      aria-label="Editar cabeçalho"
                      title="Editar cabeçalho"
                      disabled={saving || cloning}
                      className="h-8 px-2.5 rounded-sm border-border gap-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Pencil className="w-4 h-4" />
                      <span>Editar</span>
                    </Button>
                  </div>
                </div>

                {/* Badges / metadata info row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-border">
                  {/* Filial */}
                  <div className="flex items-center gap-2.5 text-sm text-foreground">
                    <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                        Filial
                      </span>
                      <span className="font-medium truncate block">{displayFilialNome}</span>
                    </div>
                  </div>

                  {/* Ambiente */}
                  <div className="flex items-center gap-2.5 text-sm text-foreground">
                    <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                        Ambiente
                      </span>
                      {displayAmbienteNome ? (
                        <span className="font-medium truncate block">{displayAmbienteNome}</span>
                      ) : (
                        <span className="text-muted-foreground italic block">Sem ambiente</span>
                      )}
                    </div>
                  </div>

                  {/* Data */}
                  <div className="flex items-center gap-2.5 text-sm text-foreground">
                    <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                        Data
                      </span>
                      <span className="font-medium truncate block">{displayCreatedAt}</span>
                    </div>
                  </div>

                  {/* Usuário */}
                  <div className="flex items-center gap-2.5 text-sm text-foreground">
                    <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                        Usuário
                      </span>
                      {displayCreatedByNome ? (
                        <span className="font-medium truncate block">{displayCreatedByNome}</span>
                      ) : (
                        <span className="text-muted-foreground italic block">Não identificado</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* EDITABLE HEADER FORM (CREATE MODE OR EDIT MODE SWITCHED) */
              <div className="bg-card rounded-xl border border-border p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <h2 className="text-lg font-bold text-foreground">
                    {isEditMode ? 'Editar Cabeçalho' : 'Informações do Template'}
                  </h2>
                  {isEditMode && isEditingHeader && (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleCancelHeaderEdit}
                        disabled={saving}
                        className="h-8 px-2.5 rounded-sm border-border text-xs"
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          if (nomeValid && filialValid) {
                            setIsEditingHeader(false)
                          } else {
                            setTouched({ nome: true, filialId: true })
                          }
                        }}
                        disabled={!isFormValid || saving}
                        className="h-8 px-2.5 rounded-sm text-xs font-medium gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" /> Salvar Cabeçalho
                      </Button>
                    </div>
                  )}
                </div>

                {/* Horizontal Row on Desktop / Stack on Mobile */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
                  {/* Filial */}
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="template-filial"
                      className="text-xs font-semibold text-foreground"
                    >
                      Filial <span className="text-destructive">*</span>
                    </Label>
                    {safeFiliais.length > 0 ? (
                      <Select
                        value={filialId || undefined}
                        onValueChange={handleFilialChange}
                        disabled={saving || isFilialDisabled}
                      >
                        <SelectTrigger
                          id="template-filial"
                          className={`h-8 rounded-sm border-border bg-card text-xs ${focusCls} ${
                            isFilialDisabled ? 'opacity-75 cursor-not-allowed' : ''
                          }`}
                          aria-invalid={touched.filialId && !filialValid}
                        >
                          <SelectValue placeholder="Selecione a filial" />
                        </SelectTrigger>
                        <SelectContent>
                          {safeFiliais.map((f) =>
                            f && f.id ? (
                              <SelectItem key={f.id} value={f.id}>
                                {f.nome || f.id}
                              </SelectItem>
                            ) : null,
                          )}
                        </SelectContent>
                      </Select>
                    ) : (
                      <div className="h-8 rounded-sm border border-border bg-muted/40 px-2.5 flex items-center text-sm text-muted-foreground">
                        Nenhuma filial disponível
                      </div>
                    )}
                    {touched.filialId && !filialValid && (
                      <p className="text-xs text-destructive">Selecione uma filial.</p>
                    )}
                  </div>

                  {/* Ambiente */}
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="template-ambiente"
                      className="text-xs font-semibold text-foreground"
                    >
                      Ambiente
                    </Label>
                    <Select
                      value={ambienteId || 'NONE'}
                      onValueChange={(val) => setAmbienteId(val)}
                      disabled={saving || isAmbienteDisabled || loadingAmbientes}
                    >
                      <SelectTrigger
                        id="template-ambiente"
                        className={`h-8 rounded-sm border-border bg-card text-xs ${focusCls} ${
                          isAmbienteDisabled ? 'opacity-75 cursor-not-allowed' : ''
                        }`}
                      >
                        <SelectValue placeholder="Sem ambiente" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Sem ambiente</SelectItem>
                        {safeAmbientes.map((amb) =>
                          amb && amb.id ? (
                            <SelectItem key={amb.id} value={amb.id}>
                              {amb.nome || amb.id}
                            </SelectItem>
                          ) : null,
                        )}
                      </SelectContent>
                    </Select>
                    {safeAmbientes.length === 0 && !loadingAmbientes && filialId && (
                      <p className="text-[11px] text-muted-foreground italic">
                        Nenhum ambiente cadastrado para esta filial
                      </p>
                    )}
                  </div>

                  {/* Nome */}
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="template-nome"
                      className="text-xs font-semibold text-foreground"
                    >
                      Nome <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="template-nome"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      onBlur={() => setTouched((prev) => ({ ...prev, nome: true }))}
                      placeholder="Ex: Contagem Semanal Cozinha"
                      disabled={saving}
                      className={`h-8 rounded-sm border-border text-sm ${focusCls}`}
                      aria-invalid={touched.nome && !nomeValid}
                    />
                    {touched.nome && !nomeValid && (
                      <p className="text-xs text-destructive">
                        Nome deve ter ao menos 2 caracteres.
                      </p>
                    )}
                  </div>

                  {/* Descricao */}
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="template-descricao"
                      className="text-xs font-semibold text-foreground"
                    >
                      Descrição
                    </Label>
                    <Input
                      id="template-descricao"
                      value={descricao}
                      onChange={(e) => setDescricao(e.target.value)}
                      placeholder="Ex: Contagem de insumos da cozinha"
                      disabled={saving}
                      className={`h-8 rounded-sm border-border text-sm ${focusCls}`}
                    />
                  </div>
                </div>

                {/* Constraint notice if filial is locked */}
                {isFilialDisabled && (
                  <p className="text-xs text-muted-foreground italic pt-2">
                    Filial não pode ser alterada com itens adicionados. Remova os itens para
                    alterar.
                  </p>
                )}
              </div>
            )}

            {/* TEMPLATE ITENS SECTION */}
            <div className="bg-card rounded-xl border border-border p-6 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-lg font-bold text-foreground">Itens do Template</h2>
                  <Badge
                    variant="secondary"
                    className="font-mono text-xs px-2.5 py-0.5 bg-muted text-foreground"
                  >
                    {safeItens.length} {safeItens.length === 1 ? 'item' : 'itens'}
                  </Badge>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleExportXlsx}
                    aria-label="Exportar itens do template para XLSX"
                    title="Exportar itens do template para XLSX"
                    disabled={saving || exportingXlsx || safeItens.length === 0}
                    className="h-8 px-2.5 rounded-sm border-border gap-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {exportingXlsx ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>Exportar XLSX</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={openAddInsumosModal}
                    disabled={saving || !filialId}
                    className="h-8 gap-1.5 rounded-sm text-xs font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar Insumos
                  </Button>
                </div>
              </div>

              {safeItens.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-12 px-4 text-center border border-dashed border-border rounded-xl bg-muted/20">
                  <Package className="w-10 h-10 text-muted-foreground" />
                  <p className="text-sm font-semibold text-foreground">
                    Nenhum insumo adicionado ao template
                  </p>
                  <p className="text-xs text-muted-foreground max-w-[340px]">
                    Clique em &quot;Adicionar Insumos&quot; para selecionar os itens que farão parte
                    deste template.
                  </p>
                </div>
              ) : (
                <div className="border border-border rounded-xl overflow-hidden">
                  {/* Desktop view */}
                  <div className="overflow-x-auto hidden md:block">
                    {/* Cabecalho no padrao Grafite (tinta + Papel). Antes era
                        bg-muted com text-muted-foreground: cinza sobre cinza.
                        Colunas em % com table-fixed (lei do design system). */}
                    <table className="w-full text-left border-collapse grafite-head itens-template-tabela">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="px-3 py-2 text-center" aria-label="Reordenar"></th>
                          <th className="px-4 py-2">INSUMO</th>
                          <th className="px-4 py-2">CÓDIGO</th>
                          <th className="px-4 py-2">UNIDADE</th>
                          <th className="px-4 py-2 text-center">ORDEM</th>
                          <th className="px-4 py-2 text-center"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {itensDaPagina.map((item, posPagina) => {
                          if (!item) return null
                          // Indice GLOBAL: a linha visivel e a posicao na pagina
                          // somada ao offset. Todo o drag and drop usa `idx`.
                          const idx = offsetItens + posPagina
                          try {
                            const isDraggingThis = draggedItemIndex === idx
                            const isOverThis = dragOverItemIndex === idx
                            const showTopBorder =
                              isOverThis && dropPosition === 'above' && !isDraggingThis
                            const showBottomBorder =
                              isOverThis && dropPosition === 'below' && !isDraggingThis

                            return (
                              <tr
                                key={`${item.skuId || 'sku'}-${idx}`}
                                draggable
                                onDragStart={(e) => handleDragStart(e, idx)}
                                onDragOver={(e) => handleDragOver(e, idx)}
                                onDragLeave={handleDragLeave}
                                onDrop={(e) => handleDrop(e, idx)}
                                onDragEnd={handleDragEnd}
                                className={`transition-colors motion-reduce:transition-none ${
                                  isDraggingThis ? 'opacity-40 bg-muted/60' : 'hover:bg-muted/30'
                                } ${
                                  showTopBorder
                                    ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.04)]'
                                    : ''
                                } ${
                                  showBottomBorder
                                    ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.04)]'
                                    : ''
                                }`}
                              >
                                {/* Drag handle */}
                                <td className="px-2 py-3 text-center w-[44px]">
                                  <div className="flex items-center justify-center">
                                    <button
                                      type="button"
                                      aria-label={`Arrastar para reordenar ${item.skuNome || 'item'}. Pressione as setas para mover.`}
                                      className="cursor-grab active:cursor-grabbing p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                                      onKeyDown={(e) => {
                                        if (e.key === 'ArrowUp') {
                                          e.preventDefault()
                                          handleMoveItem(idx, 'up')
                                        } else if (e.key === 'ArrowDown') {
                                          e.preventDefault()
                                          handleMoveItem(idx, 'down')
                                        }
                                      }}
                                    >
                                      <GripVertical className="w-4 h-4" />
                                    </button>
                                  </div>
                                </td>

                                <td className="px-4 py-3">
                                  <span className="font-bold text-sm text-foreground block truncate max-w-[320px]">
                                    {item.skuNome || 'Insumo sem nome'}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                                  {item.codigo != null ? item.codigo : '—'}
                                </td>
                                <td className="px-4 py-3 text-xs text-muted-foreground">
                                  {item.unidade || 'UN'}
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <Input
                                    type="number"
                                    value={item.ordem}
                                    onChange={(e) =>
                                      handleItemOrdemChange(idx, parseInt(e.target.value, 10))
                                    }
                                    disabled={saving}
                                    className={`h-8 w-16 mx-auto text-center font-mono text-xs rounded-sm border-border ${focusCls}`}
                                    aria-label={`Ordem de ${item.skuNome || 'item'}`}
                                  />
                                </td>
                                <td className="px-4 py-3 text-center">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setItemToDeleteIndex(idx)}
                                    aria-label="Remover item"
                                    title="Remover item"
                                    disabled={saving}
                                    className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                </td>
                              </tr>
                            )
                          } catch (renderRowErr) {
                            console.error(
                              '[TemplateEditor] Erro ao renderizar linha de item:',
                              renderRowErr,
                            )
                            return null
                          }
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile view */}
                  <div className="md:hidden divide-y divide-border p-2 space-y-1">
                    {itensDaPagina.map((item, posPagina) => {
                      if (!item) return null
                      const idx = offsetItens + posPagina
                      try {
                        const ordemInputId = `item-ordem-${item.skuId || idx}`
                        const isDraggingThis = draggedItemIndex === idx
                        const isOverThis = dragOverItemIndex === idx
                        const showTopBorder =
                          isOverThis && dropPosition === 'above' && !isDraggingThis
                        const showBottomBorder =
                          isOverThis && dropPosition === 'below' && !isDraggingThis

                        return (
                          <div
                            key={`${item.skuId || 'sku'}-${idx}`}
                            draggable
                            onDragStart={(e) => handleDragStart(e, idx)}
                            onDragOver={(e) => handleDragOver(e, idx)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) => handleDrop(e, idx)}
                            onDragEnd={handleDragEnd}
                            className={`p-3 space-y-3 bg-card rounded-lg transition-colors motion-reduce:transition-none ${
                              isDraggingThis ? 'opacity-40 bg-muted/60' : ''
                            } ${
                              showTopBorder
                                ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.04)]'
                                : ''
                            } ${
                              showBottomBorder
                                ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.04)]'
                                : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  aria-label={`Arrastar para reordenar ${item.skuNome || 'item'}`}
                                  className="cursor-grab active:cursor-grabbing p-1.5 -ml-1 text-muted-foreground hover:text-foreground shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </button>
                                <div className="min-w-0">
                                  <p className="font-bold text-sm text-foreground truncate">
                                    {item.skuNome || 'Insumo sem nome'}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    Cód: {item.codigo != null ? item.codigo : '—'} · Unid:{' '}
                                    {item.unidade || 'UN'}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setItemToDeleteIndex(idx)}
                                aria-label="Remover item"
                                className="h-8 w-8 text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive shrink-0"
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>

                            <div className="flex items-center justify-between pt-1 border-t border-border/50">
                              <div className="flex items-center gap-2">
                                <label
                                  htmlFor={ordemInputId}
                                  className="text-xs font-semibold text-muted-foreground"
                                >
                                  Ordem:
                                </label>
                                <Input
                                  id={ordemInputId}
                                  type="number"
                                  value={item.ordem}
                                  onChange={(e) =>
                                    handleItemOrdemChange(idx, parseInt(e.target.value, 10))
                                  }
                                  disabled={saving}
                                  className={`h-8 w-16 text-center font-mono text-xs rounded-sm border-border ${focusCls}`}
                                  aria-label={`Ordem de ${item.skuNome || 'item'}`}
                                />
                              </div>

                              {/* Mobile accessible up/down buttons */}
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={idx === 0 || saving}
                                  onClick={() => handleMoveItem(idx, 'up')}
                                  aria-label={`Mover ${item.skuNome || 'item'} para cima`}
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                >
                                  <ChevronUp className="w-4 h-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={idx === safeItens.length - 1 || saving}
                                  onClick={() => handleMoveItem(idx, 'down')}
                                  aria-label={`Mover ${item.skuNome || 'item'} para baixo`}
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                >
                                  <ChevronDown className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        )
                      } catch (renderMobileErr) {
                        console.error(
                          '[TemplateEditor] Erro ao renderizar item mobile:',
                          renderMobileErr,
                        )
                        return null
                      }
                    })}
                  </div>

                  {/* Paginacao dos itens. Fica DENTRO do cartao da lista
                      porque pertence a ela, nao a tela. */}
                  <PaginadorGrafite
                    page={paginaItensAtual}
                    totalPages={totalItensPaginas}
                    totalItems={safeItens.length}
                    shown={itensDaPagina.length}
                    perPage={perPage}
                    onPageChange={setPage}
                    onPerPageChange={(novo) => {
                      setPerPage(novo)
                      setPage(1)
                    }}
                    itemLabel="itens"
                    idSuffix="itens-template"
                  />
                </div>
              )}
            </div>

            {/* SAVE BUTTON SECTION */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/templates')}
                disabled={saving}
                className="h-8 px-3 rounded-sm border-border text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!isFormValid || saving}
                className="h-8 px-3.5 rounded-sm text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  'Salvar Template'
                )}
              </Button>
            </div>
          </form>
        )}

        {/* MODAL: Adicionar Insumos */}
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
          <DialogContent className="sm:max-w-[650px] max-h-[90vh] flex flex-col bg-card rounded-xl shadow-xl p-0 border border-border">
            <DialogHeader className="p-6 pb-4 border-b border-border">
              <DialogTitle className="text-lg font-bold text-foreground">
                Adicionar Insumos
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                Selecione os insumos ativos que farão parte deste template
              </DialogDescription>
            </DialogHeader>

            {/* Filter controls: Search and Group Filter */}
            <div className="p-4 border-b border-border bg-muted/20 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                {/* Search input */}
                <div className="sm:col-span-7 relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    placeholder="Buscar por nome ou código..."
                    className={`h-10 min-h-[40px] rounded-lg border-border pl-10 pr-10 text-sm ${focusCls} bg-background`}
                    autoFocus
                  />
                  {modalSearch && (
                    <button
                      type="button"
                      onClick={() => setModalSearch('')}
                      aria-label="Limpar busca"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-7 w-7 flex items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Group selector */}
                <div className="sm:col-span-5">
                  <Select
                    value={modalGrupoFilter}
                    onValueChange={(val) => setModalGrupoFilter(val)}
                  >
                    <SelectTrigger
                      aria-label="Filtrar por grupo"
                      className={`h-10 min-h-[40px] rounded-lg border-border bg-background text-sm ${focusCls}`}
                    >
                      <SelectValue placeholder="Todos os grupos" />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      <SelectItem value="ALL">
                        Todos os grupos ({(allEligibleSkus || []).length})
                      </SelectItem>
                      {grupoOptions.map((grp) => {
                        const count =
                          grupoItemCounts.get(grp.toLowerCase()) ??
                          (allEligibleSkus || []).filter(
                            (s) => (s?.grupo || '').trim().toLowerCase() === grp.toLowerCase(),
                          ).length
                        return (
                          <SelectItem key={grp} value={grp}>
                            {grp} ({count})
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Batch Actions Bar: Select all visible + count */}
              <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="select-all-visible"
                    checked={
                      areAllVisibleSelected ? true : isSomeVisibleSelected ? 'indeterminate' : false
                    }
                    disabled={selectableVisibleSkus.length === 0}
                    onCheckedChange={handleToggleSelectAllVisible}
                    aria-label="Selecionar todos os itens visíveis"
                    className="h-4 w-4 rounded border-border"
                  />
                  <Label
                    htmlFor="select-all-visible"
                    className={`cursor-pointer select-none font-medium text-xs ${
                      selectableVisibleSkus.length === 0
                        ? 'opacity-50 cursor-not-allowed'
                        : 'text-foreground hover:text-primary'
                    }`}
                  >
                    {areAllVisibleSelected
                      ? 'Desmarcar todos visíveis'
                      : `Selecionar todos visíveis (${selectableVisibleSkus.length})`}
                  </Label>
                </div>

                <span className="text-[11px] text-muted-foreground font-mono">
                  {filteredSkus.length}{' '}
                  {filteredSkus.length === 1 ? 'item exibido' : 'itens exibidos'}
                </span>
              </div>
            </div>

            {/* Scrollable list */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2 min-h-[260px] max-h-[380px]">
              {loadingSkus ? (
                <div className="flex flex-col items-center justify-center py-12 gap-3">
                  <Loader2 className="w-6 h-6 animate-spin text-[hsl(152_62%_38%)]" />
                  <p className="text-xs text-muted-foreground">Carregando insumos...</p>
                </div>
              ) : filteredSkus.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground space-y-1">
                  <Package className="w-8 h-8 opacity-50" />
                  <p className="text-sm font-semibold">Nenhum insumo encontrado</p>
                  <p className="text-xs">Tente ajustar o filtro de grupo ou busca.</p>
                </div>
              ) : (
                filteredSkus.map((sku) => {
                  if (!sku) return null
                  const isAlreadyInTemplate = existingSkuIds.has(sku.id)
                  const isChecked = selectedSkuIds.has(sku.id)
                  const unid =
                    sku.unidade_contagem || sku.unidade_consumo || sku.unidade_compra || 'UN'

                  return (
                    <div
                      key={sku.id}
                      onClick={() => {
                        if (!isAlreadyInTemplate) {
                          toggleSkuSelection(sku.id)
                        }
                      }}
                      className={`flex items-center justify-between p-3 rounded-lg border border-border transition-colors ${
                        isAlreadyInTemplate
                          ? 'opacity-60 bg-muted/50 cursor-not-allowed'
                          : isChecked
                            ? 'bg-primary/5 border-[hsl(152_62%_38%)] cursor-pointer'
                            : 'bg-card hover:bg-muted/30 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 pr-2">
                        <Checkbox
                          checked={isChecked || isAlreadyInTemplate}
                          disabled={isAlreadyInTemplate}
                          onCheckedChange={() => {
                            if (!isAlreadyInTemplate) {
                              toggleSkuSelection(sku.id)
                            }
                          }}
                          aria-label={`Selecionar ${sku.item || 'Insumo'}`}
                          className="h-5 w-5 min-h-[20px] min-w-[20px]"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {sku.item || 'Insumo sem nome'}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Cód: {sku.codigo != null ? sku.codigo : '—'} · Unid: {unid}
                            {sku.grupo ? ` · Grupo: ${sku.grupo}` : ''}
                          </p>
                        </div>
                      </div>

                      {isAlreadyInTemplate ? (
                        <Badge
                          variant="secondary"
                          className="text-xs bg-muted text-muted-foreground shrink-0"
                        >
                          Adicionado
                        </Badge>
                      ) : (
                        sku.grupo && (
                          <Badge
                            variant="outline"
                            className="text-[11px] font-normal border-border/80 text-muted-foreground shrink-0 hidden sm:inline-flex"
                          >
                            {sku.grupo}
                          </Badge>
                        )
                      )}
                    </div>
                  )
                })
              )}
            </div>

            <DialogFooter className="p-4 border-t border-border flex items-center justify-between gap-3 bg-card sm:justify-between">
              <span className="text-xs font-medium text-foreground">
                <span className="font-bold text-[hsl(152_62%_38%)] font-mono">
                  {selectedSkuIds.size}
                </span>{' '}
                de <span className="font-mono text-muted-foreground">{allEligibleSkus.length}</span>{' '}
                {allEligibleSkus.length === 1 ? 'insumo selecionado' : 'insumos selecionados'}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsModalOpen(false)}
                  className="h-8 px-3 rounded-sm border-border text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={handleAddSelectedSkus}
                  disabled={selectedSkuIds.size === 0}
                  className="h-8 px-3.5 rounded-sm text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Adicionar Selecionados ({selectedSkuIds.size})
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MODAL: Clonar Template */}
        <Dialog open={cloneModalOpen} onOpenChange={(open) => !cloning && setCloneModalOpen(open)}>
          <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
          <DialogContent className="sm:max-w-[480px] bg-card rounded-xl shadow-xl p-0 border border-border">
            <form onSubmit={handleConfirmClone}>
              <DialogHeader className="p-6 pb-4 border-b border-border">
                <DialogTitle className="text-lg font-bold text-foreground">
                  Clonar Template
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Cria uma cópia completa deste template com todos os seus insumos vinculados.
                </DialogDescription>
              </DialogHeader>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="clone-editor-nome"
                    className="text-xs font-semibold text-foreground"
                  >
                    Nome do novo template <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="clone-editor-nome"
                    value={cloneName}
                    onChange={(e) => setCloneName(e.target.value)}
                    placeholder="Nome do template"
                    disabled={cloning}
                    className={`h-8 rounded-sm border-border text-sm ${focusCls}`}
                    autoFocus
                  />
                  {!isCloneNameValid && cloneName.trim().length > 0 && (
                    <p className="text-xs text-destructive">
                      O nome deve ter pelo menos 2 caracteres.
                    </p>
                  )}
                  {cloneName.trim().length === 0 && (
                    <p className="text-xs text-destructive">O nome não pode estar vazio.</p>
                  )}
                </div>
              </div>

              <DialogFooter className="p-4 border-t border-border flex items-center justify-end gap-2 bg-card">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCloneModalOpen(false)}
                  disabled={cloning}
                  className="h-8 px-3 rounded-sm border-border text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={!isCloneNameValid || cloning}
                  className="h-8 px-3.5 rounded-sm text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {cloning ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Clonando...
                    </>
                  ) : (
                    'Clonar'
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* ALERT DIALOG: Confirmação de Remoção de Item */}
        <AlertDialog
          open={itemToDeleteIndex !== null}
          onOpenChange={(open) => !open && setItemToDeleteIndex(null)}
        >
          <AlertDialogContent className="max-w-[400px] bg-card rounded-xl p-6 border border-border text-center">
            <AlertDialogHeader className="items-center text-center">
              <div className="flex justify-center mb-2">
                <AlertTriangle className="w-10 h-10 text-destructive" />
              </div>
              <AlertDialogTitle className="text-lg font-bold text-foreground">
                Remover este insumo do template?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-muted-foreground mt-2">
                {itemToDeleteIndex !== null && itens[itemToDeleteIndex]
                  ? `O insumo "${itens[itemToDeleteIndex].skuNome}" será retirado da lista.`
                  : 'Esta ação removerá o insumo selecionado do template.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="mt-4 flex gap-2 justify-center sm:justify-center">
              <AlertDialogCancel className="h-8 border-border text-xs flex-1">
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (itemToDeleteIndex !== null) {
                    handleRemoveItem(itemToDeleteIndex)
                  }
                }}
                className="h-8 bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs flex-1"
              >
                Remover
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    )
  } catch (renderCatchErr) {
    console.error('[TemplateEditor render catch]', renderCatchErr)
    return (
      <div className="max-w-4xl mx-auto py-12 px-4 text-center bg-card rounded-xl border border-border space-y-4">
        <p className="text-base font-semibold text-foreground">
          Ocorreu um erro ao renderizar o editor de templates.
        </p>
        <p className="text-xs text-muted-foreground">
          Tente recarregar a página ou voltar para a lista de templates.
        </p>
        <Button
          variant="outline"
          onClick={() => navigate('/templates')}
          className="h-8 border-border text-xs"
        >
          <ArrowLeft className="w-3.5 h-3.5 mr-1.5" /> Voltar para Templates
        </Button>
      </div>
    )
  }
}
