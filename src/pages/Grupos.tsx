import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Download,
  Layers,
  Search,
  ArrowRight,
  Info,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  X,
  Pencil,
  Trash2,
  Loader2,
  Plus,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import useRealtime from '@/hooks/use-realtime'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { fetchGruposWithCounts, updateGrupo, deleteGrupo, createGrupo } from '@/services/grupos'
import type { GrupoWithCount } from '@/types/inventory'

export default function Grupos() {
  const navigate = useNavigate()
  const { toast } = useToast()

  const [grupos, setGrupos] = useState<GrupoWithCount[]>([])
  const [loading, setLoading] = useState(true)

  // Filters
  const [search, setSearch] = useState('')
  const [chaveFilter, setChaveFilter] = useState('TODOS')

  // Sorting
  const [sortField, setSortField] = useState<keyof GrupoWithCount>('cod_grupo')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')

  // Pagination (client-side)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(50)

  // Edit dialog state
  const [editingGrupo, setEditingGrupo] = useState<GrupoWithCount | null>(null)
  const [editNome, setEditNome] = useState('')
  const [editItensDe, setEditItensDe] = useState<string>('')
  const [editItensAte, setEditItensAte] = useState<string>('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Delete dialog state
  const [deletingGrupo, setDeletingGrupo] = useState<GrupoWithCount | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Novo Grupo dialog state
  const [isNovoGrupoOpen, setIsNovoGrupoOpen] = useState(false)
  const [novoCodChave, setNovoCodChave] = useState<string>('')
  const [novoChave, setNovoChave] = useState<string>('')
  const [novoCodGrupo, setNovoCodGrupo] = useState<string>('')
  const [novoItensDe, setNovoItensDe] = useState<string>('')
  const [novoGrupo, setNovoGrupo] = useState<string>('')
  const [novoItensAte, setNovoItensAte] = useState<string>('')
  const [novoLimiteItens, setNovoLimiteItens] = useState<string>('')
  const [isNovoSubmitting, setIsNovoSubmitting] = useState(false)

  // Novo Grupo validation touched & errors state
  const [novoCodGrupoError, setNovoCodGrupoError] = useState<string | null>(null)
  const [novoItensAteError, setNovoItensAteError] = useState<string | null>(null)
  const [novoOverlapError, setNovoOverlapError] = useState<string | null>(null)

  // Distinct distinct chaves list from loaded grupos
  const distinctChaves = useMemo(() => {
    const map = new Map<number, string>()
    for (const g of grupos) {
      if (g.cod_chave !== undefined && g.cod_chave !== null && !map.has(Number(g.cod_chave))) {
        map.set(Number(g.cod_chave), g.chave || '')
      }
    }
    const result: { cod_chave: number; chave: string }[] = []
    map.forEach((chave, cod_chave) => {
      result.push({ cod_chave, chave })
    })
    return result.sort((a, b) => a.cod_chave - b.cod_chave)
  }, [grupos])

  // Helper to calculate auto-suggestion for itens_ate
  const calculateAutoItensAte = useCallback(
    (codGrupoNum: number, codChaveNum: number) => {
      // find next group in loaded list with smallest cod_grupo > codGrupoNum and same cod_chave
      const sameChaveGrupos = grupos
        .filter((g) => Number(g.cod_chave) === codChaveNum && !isNaN(Number(g.cod_grupo)))
        .map((g) => Number(g.cod_grupo))
        .filter((cg) => cg > codGrupoNum)
        .sort((a, b) => a - b)

      if (sameChaveGrupos.length > 0) {
        return sameChaveGrupos[0] - 1
      } else {
        // First digit of cod_chave concatenated with six 9s (e.g. 3000 -> 3999999, 4000 -> 4999999)
        const firstDigit = String(codChaveNum).charAt(0)
        return Number(`${firstDigit}999999`)
      }
    },
    [grupos],
  )

  // Validate cod_grupo
  const validateCodGrupo = useCallback(
    (val: string, selectedCodChave: number) => {
      if (!val.trim()) {
        setNovoCodGrupoError(null)
        return false
      }
      const num = Number(val)
      if (isNaN(num) || !Number.isInteger(num) || num <= 0) {
        setNovoCodGrupoError('O código do grupo deve ser um número inteiro positivo.')
        return false
      }
      const exists = grupos.some((g) => Number(g.cod_grupo) === num)
      if (exists) {
        setNovoCodGrupoError('Este código de grupo já existe.')
        return false
      }
      const firstDigitChave = String(selectedCodChave).charAt(0)
      const firstDigitGrupo = String(val).trim().charAt(0)
      if (firstDigitChave !== firstDigitGrupo) {
        setNovoCodGrupoError(
          'O código do grupo deve começar com o mesmo dígito da chave contábil selecionada.',
        )
        return false
      }
      setNovoCodGrupoError(null)
      return true
    },
    [grupos],
  )

  // Validate overlap
  const checkOverlap = useCallback(
    (itensDeVal: number, itensAteVal: number, selectedCodChave: number) => {
      if (isNaN(itensDeVal) || isNaN(itensAteVal)) {
        setNovoOverlapError(null)
        return false
      }
      const colliding = grupos.find((existing) => {
        if (Number(existing.cod_chave) !== selectedCodChave) return false
        const exDe = Number(existing.itens_de)
        const exAte = Number(existing.itens_ate)
        if (isNaN(exDe) || isNaN(exAte)) return false
        return itensDeVal <= exAte && itensAteVal >= exDe
      })
      if (colliding) {
        const msg = `A faixa informada invade o grupo ${colliding.grupo} (faixa de ${colliding.itens_de} a ${colliding.itens_ate}). Ajuste o código do grupo ou o fim da faixa.`
        setNovoOverlapError(msg)
        return true
      }
      setNovoOverlapError(null)
      return false
    },
    [grupos],
  )

  // Validate itens_ate
  const validateItensAte = useCallback(
    (ateVal: string, deVal: string, selectedCodChave: number) => {
      if (!ateVal.trim()) {
        setNovoItensAteError(null)
        setNovoOverlapError(null)
        return false
      }
      const ateNum = Number(ateVal)
      const deNum = Number(deVal)
      if (isNaN(ateNum) || !Number.isInteger(ateNum) || ateNum <= 0) {
        setNovoItensAteError('O fim da faixa deve ser um número inteiro positivo.')
        setNovoOverlapError(null)
        return false
      }
      if (!isNaN(deNum) && ateNum <= deNum) {
        setNovoItensAteError('O fim da faixa deve ser maior que o início.')
        setNovoOverlapError(null)
        return false
      }
      setNovoItensAteError(null)

      if (!isNaN(deNum)) {
        checkOverlap(deNum, ateNum, selectedCodChave)
      }
      return true
    },
    [checkOverlap],
  )

  const handleOpenNovoGrupo = () => {
    if (distinctChaves.length > 0) {
      const first = distinctChaves[0]
      setNovoCodChave(String(first.cod_chave))
      setNovoChave(first.chave)
    } else {
      setNovoCodChave('')
      setNovoChave('')
    }
    setNovoCodGrupo('')
    setNovoItensDe('')
    setNovoGrupo('')
    setNovoItensAte('')
    setNovoLimiteItens('')
    setNovoCodGrupoError(null)
    setNovoItensAteError(null)
    setNovoOverlapError(null)
    setIsNovoSubmitting(false)
    setIsNovoGrupoOpen(true)
  }

  const handleChaveSelectChange = (newCodChaveStr: string) => {
    setNovoCodChave(newCodChaveStr)
    const found = distinctChaves.find((c) => String(c.cod_chave) === newCodChaveStr)
    setNovoChave(found ? found.chave : '')
    // Clear dependent fields
    setNovoCodGrupo('')
    setNovoItensDe('')
    setNovoItensAte('')
    setNovoLimiteItens('')
    setNovoCodGrupoError(null)
    setNovoItensAteError(null)
    setNovoOverlapError(null)
  }

  const handleCodGrupoChange = (val: string) => {
    setNovoCodGrupo(val)
    if (!val.trim()) {
      setNovoItensDe('')
      setNovoItensAte('')
      setNovoLimiteItens('')
      setNovoCodGrupoError(null)
      setNovoItensAteError(null)
      setNovoOverlapError(null)
      return
    }
    const num = Number(val)
    const curChaveNum = Number(novoCodChave)
    const firstDigitChave = String(curChaveNum).charAt(0)
    const firstDigitGrupo = String(val).trim().charAt(0)
    const isValid =
      !isNaN(num) &&
      Number.isInteger(num) &&
      num > 0 &&
      !grupos.some((g) => Number(g.cod_grupo) === num) &&
      firstDigitChave === firstDigitGrupo

    if (isValid) {
      const calculatedDe = num + 1
      const suggestedAte = calculateAutoItensAte(num, curChaveNum)
      const calculatedLimit = suggestedAte - calculatedDe + 1
      setNovoItensDe(String(calculatedDe))
      setNovoItensAte(String(suggestedAte))
      setNovoLimiteItens(String(calculatedLimit))
      setNovoCodGrupoError(null)
      setNovoItensAteError(null)
      checkOverlap(calculatedDe, suggestedAte, curChaveNum)
    } else {
      setNovoItensDe('')
      setNovoItensAte('')
      setNovoLimiteItens('')
      setNovoOverlapError(null)
    }
  }

  const handleCodGrupoBlur = () => {
    if (novoCodChave) {
      validateCodGrupo(novoCodGrupo, Number(novoCodChave))
    }
  }

  const handleItensAteChange = (val: string) => {
    setNovoItensAte(val)
    if (!val.trim()) {
      setNovoLimiteItens('')
      setNovoItensAteError(null)
      setNovoOverlapError(null)
      return
    }
    const ateNum = Number(val)
    const deNum = Number(novoItensDe)
    if (!isNaN(ateNum) && !isNaN(deNum) && ateNum > deNum) {
      setNovoLimiteItens(String(ateNum - deNum + 1))
      setNovoItensAteError(null)
      if (novoCodChave) {
        checkOverlap(deNum, ateNum, Number(novoCodChave))
      }
    } else {
      setNovoLimiteItens('')
      if (!isNaN(ateNum) && !isNaN(deNum) && ateNum <= deNum) {
        setNovoItensAteError('O fim da faixa deve ser maior que o início.')
        setNovoOverlapError(null)
      }
    }
  }

  const handleItensAteBlur = () => {
    if (novoCodChave) {
      validateItensAte(novoItensAte, novoItensDe, Number(novoCodChave))
    }
  }

  const isNovoFormValid = useMemo(() => {
    if (isNovoSubmitting) return false
    if (!novoCodChave || !novoChave.trim() || !novoCodGrupo.trim() || !novoGrupo.trim()) {
      return false
    }
    if (!novoItensDe.trim() || !novoItensAte.trim() || !novoLimiteItens.trim()) {
      return false
    }
    if (novoCodGrupoError || novoItensAteError || novoOverlapError) {
      return false
    }
    const codGrupoNum = Number(novoCodGrupo)
    const deNum = Number(novoItensDe)
    const ateNum = Number(novoItensAte)
    const limitNum = Number(novoLimiteItens)
    if (isNaN(codGrupoNum) || isNaN(deNum) || isNaN(ateNum) || isNaN(limitNum)) {
      return false
    }
    if (ateNum <= deNum) {
      return false
    }
    return true
  }, [
    isNovoSubmitting,
    novoCodChave,
    novoChave,
    novoCodGrupo,
    novoGrupo,
    novoItensDe,
    novoItensAte,
    novoLimiteItens,
    novoCodGrupoError,
    novoItensAteError,
    novoOverlapError,
  ])

  const handleCreateNovoGrupo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!novoCodChave) return
    const curCodChaveNum = Number(novoCodChave)
    const isCodGrupoValid = validateCodGrupo(novoCodGrupo, curCodChaveNum)
    if (!isCodGrupoValid) return

    const deNum = Number(novoItensDe)
    const isAteValid = validateItensAte(novoItensAte, novoItensDe, curCodChaveNum)
    if (!isAteValid) return

    const hasOverlap = checkOverlap(deNum, Number(novoItensAte), curCodChaveNum)
    if (hasOverlap) return

    if (!novoGrupo.trim()) return

    setIsNovoSubmitting(true)
    try {
      const payload = {
        cod_chave: curCodChaveNum,
        chave: novoChave.trim(),
        cod_grupo: Number(novoCodGrupo),
        grupo: novoGrupo.trim(),
        itens_de: deNum,
        itens_ate: Number(novoItensAte),
        limite_itens: Number(novoLimiteItens) || Number(novoItensAte) - deNum + 1,
      }

      await createGrupo(payload)
      toast({
        title: 'Grupo criado com sucesso.',
      })
      setIsNovoGrupoOpen(false)
      // reset form to initial empty state
      setNovoCodChave('')
      setNovoChave('')
      setNovoCodGrupo('')
      setNovoItensDe('')
      setNovoGrupo('')
      setNovoItensAte('')
      setNovoLimiteItens('')
      setNovoCodGrupoError(null)
      setNovoItensAteError(null)
      setNovoOverlapError(null)
    } catch (err) {
      console.error('Erro ao criar grupo:', err)
      toast({
        title: 'Não foi possível criar o grupo. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setIsNovoSubmitting(false)
    }
  }

  const loadData = async () => {
    setLoading(true)
    try {
      const data = await fetchGruposWithCounts()
      setGrupos(data)
    } catch (e) {
      console.error('Error fetching grupos', e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Realtime updates
  useRealtime(
    'mogo_tabela',
    useCallback(() => {
      loadData()
    }, []),
  )
  useRealtime(
    'skus',
    useCallback(() => {
      loadData()
    }, []),
  )

  const handleSort = (field: keyof GrupoWithCount) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const filteredGrupos = useMemo(() => {
    return grupos
      .filter((g) => {
        const matchesSearch =
          !search ||
          g.grupo?.toLowerCase().includes(search.toLowerCase()) ||
          String(g.cod_grupo).includes(search)
        const matchesChave =
          chaveFilter === 'TODOS' ||
          g.chave?.toUpperCase().includes(chaveFilter) ||
          (chaveFilter === '3000' && Number(g.cod_chave) === 3000) ||
          (chaveFilter === '4000' && Number(g.cod_chave) === 4000)
        return matchesSearch && matchesChave
      })
      .sort((a, b) => {
        const valA = a[sortField]
        const valB = b[sortField]
        if (typeof valA === 'number' && typeof valB === 'number') {
          return sortOrder === 'asc' ? valA - valB : valB - valA
        }
        const strA = String(valA || '')
        const strB = String(valB || '')
        return sortOrder === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA)
      })
  }, [grupos, search, chaveFilter, sortField, sortOrder])

  // Reset to first page whenever filters/sort/pageSize change
  useEffect(() => {
    setPage(1)
  }, [search, chaveFilter, sortField, sortOrder, perPage])

  const totalFiltered = filteredGrupos.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / perPage))
  const currentPage = Math.min(page, totalPages)
  const pagedGrupos = filteredGrupos.slice((currentPage - 1) * perPage, currentPage * perPage)

  const renderSortCaret = (field: keyof GrupoWithCount) => {
    if (sortField !== field) {
      return (
        <ArrowUpDown className="w-3 h-3 text-[#A8A29E] opacity-0 group-hover:opacity-100 transition-opacity ml-1" />
      )
    }
    return sortOrder === 'asc' ? (
      <ChevronUp className="w-3.5 h-3.5 text-primary ml-1" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 text-primary ml-1" />
    )
  }

  function downloadGruposCSV(gruposData: GrupoWithCount[]) {
    const csvEscape = (value: unknown): string => {
      if (value === null || value === undefined) return ''
      const str = String(value)
      if (/[",;\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`
      }
      return str
    }

    const columns: { label: string; getValue: (g: GrupoWithCount) => unknown }[] = [
      { label: 'CODChave', getValue: (g) => g.cod_chave },
      { label: 'Chave', getValue: (g) => g.chave },
      { label: 'CODGrupo', getValue: (g) => g.cod_grupo },
      { label: 'Grupo', getValue: (g) => g.grupo },
      { label: 'Itens de', getValue: (g) => g.itens_de },
      { label: 'Itens até', getValue: (g) => g.itens_ate },
      { label: 'Limite', getValue: (g) => g.limite_itens },
      { label: 'Itens Cadastrados', getValue: (g) => g.itemCount || 0 },
    ]

    const header = columns.map((c) => c.label).join(',')
    const body = gruposData
      .map((row) => columns.map((c) => csvEscape(c.getValue(row))).join(','))
      .join('\n')
    const csv = `${header}\n${body}`
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'grupos_faixas_export.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const handleExport = useCallback(() => {
    downloadGruposCSV(filteredGrupos)
  }, [filteredGrupos])

  // Handlers for Edit
  const handleOpenEdit = (e: React.MouseEvent, g: GrupoWithCount) => {
    e.stopPropagation()
    setEditingGrupo(g)
    setEditNome(g.grupo || '')
    setEditItensDe(g.itens_de !== undefined && g.itens_de !== null ? String(g.itens_de) : '')
    setEditItensAte(g.itens_ate !== undefined && g.itens_ate !== null ? String(g.itens_ate) : '')
  }

  const editNumDe = editItensDe !== '' ? Number(editItensDe) : NaN
  const editNumAte = editItensAte !== '' ? Number(editItensAte) : NaN
  const isDeValidNumber = !isNaN(editNumDe) && editNumDe >= 0
  const isAteValidNumber = !isNaN(editNumAte) && editNumAte >= 0

  const calculatedLimite =
    isDeValidNumber && isAteValidNumber && editNumAte >= editNumDe
      ? editNumAte - editNumDe + 1
      : null

  // Validações
  const editValidationErrors = useMemo(() => {
    if (!editingGrupo) return []
    const errors: string[] = []

    if (!editNome.trim()) {
      errors.push('O nome do grupo é obrigatório.')
    }

    if (!editItensDe.trim()) {
      errors.push('O início da faixa (Itens de) é obrigatório.')
    } else if (!isDeValidNumber) {
      errors.push('O início da faixa deve ser um número válido.')
    }

    if (!editItensAte.trim()) {
      errors.push('O fim da faixa (Itens até) é obrigatório.')
    } else if (!isAteValidNumber) {
      errors.push('O fim da faixa deve ser um número válido.')
    }

    if (
      isDeValidNumber &&
      editingGrupo.cod_grupo !== undefined &&
      editingGrupo.cod_grupo !== null
    ) {
      const expectedItensDe = Number(editingGrupo.cod_grupo) + 1
      if (editNumDe !== expectedItensDe) {
        errors.push(
          `O início da faixa (Itens de) deve ser exatamente o código do grupo + 1 (esperado: ${expectedItensDe}).`,
        )
      }
    }

    if (isDeValidNumber && isAteValidNumber) {
      if (editNumAte <= editNumDe) {
        errors.push('O fim da faixa (Itens até) deve ser maior que o início (Itens de).')
      }

      const currentCodGrupo = Number(editingGrupo.cod_grupo)
      const currentCodChave = Number(editingGrupo.cod_chave)

      // Validação de colisão com o código identificador (cod_grupo) de grupos seguintes
      const collidingCodGrupo = grupos.find((g) => {
        if (g.id === editingGrupo.id) return false
        if (Number(g.cod_chave) !== currentCodChave) return false
        const otherCodGrupo = Number(g.cod_grupo)
        if (isNaN(otherCodGrupo)) return false
        return otherCodGrupo > currentCodGrupo && editNumAte >= otherCodGrupo
      })

      if (collidingCodGrupo) {
        errors.push(
          `O fim da faixa invadiu o código identificador do grupo seguinte ${collidingCodGrupo.grupo}. O limite deve ser ${Number(collidingCodGrupo.cod_grupo) - 1}.`,
        )
      }

      // Validação de colisão/sobreposição de faixas de itens com outros grupos
      const collidingGroup = grupos.find((g) => {
        if (g.id === editingGrupo.id) return false
        if (Number(g.cod_chave) !== currentCodChave) return false
        const otherDe = Number(g.itens_de)
        const otherAte = Number(g.itens_ate)
        if (isNaN(otherDe) || isNaN(otherAte)) return false
        // Verifica se há sobreposição entre [editNumDe, editNumAte] e [otherDe, otherAte]
        return Math.max(editNumDe, otherDe) <= Math.min(editNumAte, otherAte)
      })

      if (collidingGroup) {
        errors.push(
          `A faixa informada [${editNumDe} - ${editNumAte}] colide com o grupo "${collidingGroup.grupo}" (${collidingGroup.cod_grupo}) [${collidingGroup.itens_de} - ${collidingGroup.itens_ate}].`,
        )
      }
    }

    return errors
  }, [
    editingGrupo,
    editNome,
    editItensDe,
    editItensAte,
    isDeValidNumber,
    isAteValidNumber,
    editNumDe,
    editNumAte,
    grupos,
  ])

  const hasEditChanges = useMemo(() => {
    if (!editingGrupo) return false
    const nomeChanged = editNome.trim() !== (editingGrupo.grupo || '').trim()
    const deChanged = isDeValidNumber && editNumDe !== editingGrupo.itens_de
    const ateChanged = isAteValidNumber && editNumAte !== editingGrupo.itens_ate
    return nomeChanged || deChanged || ateChanged
  }, [editingGrupo, editNome, isDeValidNumber, isAteValidNumber, editNumDe, editNumAte])

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingGrupo) return
    if (editValidationErrors.length > 0 || !hasEditChanges) return

    setSavingEdit(true)
    let timeoutFired = false
    const timer = window.setTimeout(() => {
      timeoutFired = true
      setSavingEdit(false)
      toast({
        title: 'A operação está demorando mais que o esperado.',
        description: 'Verifique o resultado na tabela.',
      })
    }, 15000)

    try {
      const payload: {
        grupo: string
        itens_de: number
        itens_ate: number
        limite_itens: number
      } = {
        grupo: editNome.trim(),
        itens_de: editNumDe,
        itens_ate: editNumAte,
        limite_itens: calculatedLimite !== null ? calculatedLimite : editNumAte - editNumDe + 1,
      }

      await updateGrupo(editingGrupo.id, payload)
      window.clearTimeout(timer)
      if (!timeoutFired) {
        toast({
          title: 'Grupo atualizado com sucesso.',
        })
        setEditingGrupo(null)
      }
      await loadData()
    } catch (err: unknown) {
      window.clearTimeout(timer)
      if (!timeoutFired) {
        console.error('Erro ao atualizar grupo:', err)
        let message = 'Erro ao atualizar grupo.'
        if (err && typeof err === 'object') {
          const pbErr = err as {
            message?: string
            response?: { message?: string; data?: Record<string, { message?: string } | string> }
          }
          if (pbErr.response?.data) {
            const dataErrors = Object.values(pbErr.response.data)
              .map((val) => (typeof val === 'string' ? val : val?.message))
              .filter(Boolean)
            if (dataErrors.length > 0) {
              message = dataErrors.join(' ')
            } else if (pbErr.response.message) {
              message = pbErr.response.message
            }
          } else if (pbErr.response?.message) {
            message = pbErr.response.message
          } else if (pbErr.message) {
            message = pbErr.message
          }
        }
        toast({
          title: 'Erro ao atualizar grupo.',
          description: message,
          variant: 'destructive',
        })
      }
    } finally {
      setSavingEdit(false)
    }
  }

  // Handlers for Delete
  const handleOpenDelete = (e: React.MouseEvent, g: GrupoWithCount) => {
    e.stopPropagation()
    if ((g.itemCount || 0) > 0) return
    setDeletingGrupo(g)
  }

  const handleConfirmDelete = async () => {
    if (!deletingGrupo) return
    setDeleting(true)
    try {
      await deleteGrupo(deletingGrupo.id)
      toast({
        title: 'Grupo excluído com sucesso.',
      })
      setDeletingGrupo(null)
      await loadData()
    } catch (err) {
      console.error('Erro ao excluir grupo:', err)
      toast({
        title: 'Erro ao excluir grupo.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7E5E4] pb-5">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[#1C1917]">
            Grupos & Faixas de Código
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Estrutura do plano de contas, capacidade e faixas de códigos reservadas
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={handleOpenNovoGrupo}
            className="h-10 rounded-lg gap-2 bg-primary hover:bg-[#731e34] text-primary-foreground"
          >
            <Plus className="w-4 h-4" /> Novo Grupo
          </Button>
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={loading}
            className="h-10 rounded-lg gap-2 border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4]"
          >
            <Download className="w-4 h-4" /> Exportar
          </Button>
        </div>
      </div>

      {/* Info Banner */}
      <div className="p-4 rounded-xl bg-primary/10 border border-primary/20 flex items-start gap-3">
        <Info className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <div className="text-xs text-primary leading-relaxed">
          <strong className="font-bold block text-sm text-[#1C1917] mb-0.5">
            Faixas de código por grupo (Aba Tabela)
          </strong>
          Cada grupo possui um intervalo delimitado de códigos (
          <code className="font-mono bg-white/60 px-1 py-0.5 rounded">Itens de</code> até{' '}
          <code className="font-mono bg-white/60 px-1 py-0.5 rounded">Itens até</code>) e um limite
          máximo de itens. Novos insumos cadastrados recebem automaticamente o próximo código vago
          dentro da faixa do grupo correspondente.
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-[#E7E5E4] shadow-2xs flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A29E]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por grupo ou código…"
            className="pl-9 bg-[#FAFAF9] border-[#E7E5E4]"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A8A29E] hover:text-[#1C1917]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="w-full sm:w-[220px]">
          <Select value={chaveFilter} onValueChange={setChaveFilter}>
            <SelectTrigger className="bg-[#FAFAF9] border-[#E7E5E4] text-xs">
              <SelectValue placeholder="Todas as Chaves" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">TODAS AS CHAVES</SelectItem>
              <SelectItem value="CUSTOS VARIAVEIS">CUSTOS VARIAVEIS (3000)</SelectItem>
              <SelectItem value="DESPESAS FIXAS">DESPESAS FIXAS (4000)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Spreadsheet Grid Table */}
      <div className="bg-white rounded-xl border border-[#E7E5E4] shadow-2xs overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          {/* Cabecalho no padrao Grafite (tinta + Papel). Antes era uma faixa
              #F5F5F4 com texto #78716C — cinza sobre cinza, e as cores estavam
              escritas em hexadecimal na mao, fora dos tokens do tema. */}
          <table className="w-full text-left border-collapse grafite-head grupos-tabela">
            <thead>
              <tr className="select-none">
                <th
                  onClick={() => handleSort('cod_chave')}
                  className="py-3 px-4 w-[100px] text-right cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center justify-end">
                    CODChave {renderSortCaret('cod_chave')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('chave')}
                  className="py-3 px-4 w-[180px] cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center">Chave {renderSortCaret('chave')}</div>
                </th>
                <th
                  onClick={() => handleSort('cod_grupo')}
                  className="py-3 px-4 w-[110px] text-right cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center justify-end">
                    CODGrupo {renderSortCaret('cod_grupo')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('grupo')}
                  className="py-3 px-4 cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center">Grupo {renderSortCaret('grupo')}</div>
                </th>
                <th
                  onClick={() => handleSort('itens_de')}
                  className="py-3 px-4 w-[110px] text-right cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center justify-end">
                    Itens de {renderSortCaret('itens_de')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('itens_ate')}
                  className="py-3 px-4 w-[110px] text-right cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center justify-end">
                    Itens até {renderSortCaret('itens_ate')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('limite_itens')}
                  className="py-3 px-4 w-[120px] text-right cursor-pointer hover:bg-[#E7E5E4]/60 group"
                >
                  <div className="flex items-center justify-end">
                    Limite {renderSortCaret('limite_itens')}
                  </div>
                </th>
                <th className="py-3 px-4 w-[200px] text-left">Itens Cadastrados</th>
                <th className="py-3 px-4 w-[110px] text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={9} className="py-4 px-4">
                      <div className="h-4 bg-[#E7E5E4]/50 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredGrupos.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-sm text-[#78716C]">
                    Nenhum grupo encontrado com os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredGrupos.map((g, idx) => {
                  const limit = g.limite_itens || 100
                  const count = g.itemCount || 0
                  const pct = Math.min(Math.round((count / limit) * 100), 100)
                  const isWarning = pct >= 80

                  return (
                    <tr
                      key={g.id}
                      onClick={() => navigate(`/insumos?grupo=${encodeURIComponent(g.grupo)}`)}
                      className={`h-[48px] cursor-pointer transition-colors duration-120 text-xs text-[#1C1917] ${
                        idx % 2 === 1 ? 'bg-[#FAFAF9]' : 'bg-white'
                      } hover:bg-primary/10 group`}
                    >
                      <td className="py-2.5 px-4 font-mono text-right text-[#78716C] tabular-nums">
                        {g.cod_chave}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#78716C] truncate max-w-[180px]">
                        {g.chave}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-right text-[#1C1917] tabular-nums">
                        {g.cod_grupo}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-[#1C1917]">{g.grupo}</td>
                      <td className="py-2.5 px-4 font-mono text-right text-[#78716C] tabular-nums">
                        {g.itens_de}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right text-[#78716C] tabular-nums">
                        {g.itens_ate}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-right text-[#78716C] tabular-nums font-medium">
                        {g.limite_itens}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-bold tabular-nums ${
                                isWarning ? 'text-[#C2410C]' : 'text-[#15803D]'
                              }`}
                            >
                              {count} insumos
                            </span>
                            <span className="text-[10px] font-mono text-[#78716C]">{pct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-[#E7E5E4] rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                isWarning ? 'bg-[#C2410C]' : 'bg-[#15803D]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={(e) => handleOpenEdit(e, g)}
                            className="h-8 w-8 p-0 text-[#78716C] hover:text-primary hover:bg-primary/10"
                            title="Editar grupo"
                            aria-label={`Editar grupo ${g.grupo}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                          {count === 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={(e) => handleOpenDelete(e, g)}
                              className="h-8 w-8 p-0 text-[#78716C] hover:text-destructive hover:bg-destructive/10"
                              title="Excluir grupo"
                              aria-label={`Excluir grupo ${g.grupo}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              navigate(`/insumos?grupo=${encodeURIComponent(g.grupo)}`)
                            }
                            className="h-8 w-8 p-0 text-[#A8A29E] hover:text-primary hover:bg-primary/10"
                            title="Ver insumos"
                            aria-label={`Ver insumos do grupo ${g.grupo}`}
                          >
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Rodape no padrao do sistema (PaginadorGrafite).
            Antes eram 4 botoes escritos a mao com cores em hexadecimal, e o
            rodape ainda carregava uma dica ("Clique em qualquer linha...") que
            sumia no mobile. O componente entrega os 4 controles, o seletor de
            itens por pagina, aria-label e a trava de duplo clique. */}
        <PaginadorGrafite
          page={currentPage}
          totalPages={totalPages}
          totalItems={filteredGrupos.length}
          shown={pagedGrupos.length}
          perPage={perPage}
          onPageChange={setPage}
          onPerPageChange={(novo) => {
            setPerPage(novo)
            setPage(1)
          }}
          itemLabel="grupos"
          loading={loading}
          idSuffix="grupos"
        />
      </div>

      {/* Dialog Editar Grupo */}
      <Dialog open={!!editingGrupo} onOpenChange={(open) => !open && setEditingGrupo(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Editar grupo</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingGrupo && (
                <span>
                  Código do Grupo: <strong>{editingGrupo.cod_grupo}</strong> • Chave:{' '}
                  <strong>{editingGrupo.chave}</strong>
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="nome-grupo" className="text-sm font-medium">
                Nome do grupo
              </Label>
              <Input
                id="nome-grupo"
                value={editNome}
                onChange={(e) => setEditNome(e.target.value)}
                placeholder="Digite o nome do grupo"
                autoFocus
                disabled={savingEdit}
                className="w-full bg-[#FAFAF9]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="itens-de" className="text-sm font-medium">
                  Início da Faixa (Itens de)
                </Label>
                <Input
                  id="itens-de"
                  type="number"
                  value={editItensDe}
                  onChange={(e) => setEditItensDe(e.target.value)}
                  placeholder="Ex: 3014801"
                  disabled={savingEdit}
                  className="w-full font-mono bg-[#FAFAF9]"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="itens-ate" className="text-sm font-medium">
                  Fim da Faixa (Itens até)
                </Label>
                <Input
                  id="itens-ate"
                  type="number"
                  value={editItensAte}
                  onChange={(e) => setEditItensAte(e.target.value)}
                  placeholder="Ex: 3999999"
                  disabled={savingEdit}
                  className="w-full font-mono bg-[#FAFAF9]"
                />
              </div>
            </div>

            {/* Limite de itens calculado em tempo real */}
            <div className="rounded-lg border border-[#E7E5E4] bg-[#F5F5F4]/60 p-3 flex items-center justify-between text-xs">
              <span className="text-[#78716C] font-medium">Limite de itens (calculado):</span>
              <span className="font-mono font-bold text-sm text-[#1C1917]">
                {calculatedLimite !== null && calculatedLimite > 0
                  ? calculatedLimite.toLocaleString('pt-BR')
                  : '—'}
              </span>
            </div>

            {/* Mensagens de erro de validação */}
            {editValidationErrors.length > 0 && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 space-y-1">
                {editValidationErrors.map((err, i) => (
                  <p key={i} className="text-xs text-red-600 font-medium leading-relaxed">
                    • {err}
                  </p>
                ))}
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingGrupo(null)}
                disabled={savingEdit}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingEdit || editValidationErrors.length > 0 || !hasEditChanges}
              >
                {savingEdit ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  'Salvar alterações'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Excluir Grupo */}
      <Dialog open={!!deletingGrupo} onOpenChange={(open) => !open && setDeletingGrupo(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Excluir grupo?</DialogTitle>
            <DialogDescription className="pt-2 text-sm text-muted-foreground leading-relaxed">
              O grupo &apos;{deletingGrupo?.grupo}&apos; será permanentemente removido. Esta ação
              não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingGrupo(null)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Novo Grupo */}
      <Dialog
        open={isNovoGrupoOpen}
        onOpenChange={(open) => {
          if (!isNovoSubmitting) {
            setIsNovoGrupoOpen(open)
          }
        }}
      >
        <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Adicionar Grupo ao Plano de Contas</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateNovoGrupo} className="space-y-4 py-2">
            {/* Row 1: cod_chave (Select) & chave (Input read-only) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="novo-cod-chave" className="text-sm font-medium">
                  Chave Contábil
                </Label>
                <Select
                  value={novoCodChave}
                  onValueChange={handleChaveSelectChange}
                  disabled={isNovoSubmitting}
                >
                  <SelectTrigger
                    id="novo-cod-chave"
                    className="w-full bg-[#FAFAF9] border-[#E7E5E4] min-h-[44px]"
                    autoFocus
                  >
                    <SelectValue placeholder="Selecione uma chave" />
                  </SelectTrigger>
                  <SelectContent>
                    {distinctChaves.map((c) => (
                      <SelectItem key={c.cod_chave} value={String(c.cod_chave)}>
                        {c.cod_chave} — {c.chave}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="novo-chave" className="text-sm font-medium">
                  Nome da Chave
                </Label>
                <Input
                  id="novo-chave"
                  value={novoChave}
                  readOnly
                  disabled
                  placeholder="Nome da chave contábil"
                  className="w-full bg-muted/60 text-muted-foreground min-h-[44px] cursor-not-allowed"
                />
              </div>
            </div>

            {/* Row 2: cod_grupo (Input) & itens_de (Display read-only) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="novo-cod-grupo" className="text-sm font-medium">
                  Código do Grupo
                </Label>
                <Input
                  id="novo-cod-grupo"
                  type="number"
                  value={novoCodGrupo}
                  onChange={(e) => handleCodGrupoChange(e.target.value)}
                  onBlur={handleCodGrupoBlur}
                  disabled={isNovoSubmitting}
                  placeholder="Ex: 3014900"
                  className={`w-full font-mono bg-[#FAFAF9] min-h-[44px] ${
                    novoCodGrupoError ? 'border-destructive focus-visible:ring-destructive' : ''
                  }`}
                />
                {novoCodGrupoError && (
                  <p role="alert" className="text-xs text-destructive font-medium leading-tight">
                    {novoCodGrupoError}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="novo-itens-de" className="text-sm font-medium">
                  Início da Faixa
                </Label>
                <Input
                  id="novo-itens-de"
                  value={
                    novoItensDe !== ''
                      ? Number(novoItensDe).toLocaleString('pt-BR', { useGrouping: false })
                      : ''
                  }
                  readOnly
                  disabled
                  placeholder="Auto-calculado (código + 1)"
                  className="w-full font-mono bg-muted/60 text-muted-foreground min-h-[44px] cursor-not-allowed"
                />
              </div>
            </div>

            {/* Row 3: grupo (Input text) */}
            <div className="space-y-2">
              <Label htmlFor="novo-grupo-nome" className="text-sm font-medium">
                Nome do Grupo
              </Label>
              <Input
                id="novo-grupo-nome"
                value={novoGrupo}
                onChange={(e) => setNovoGrupo(e.target.value)}
                maxLength={100}
                disabled={isNovoSubmitting}
                placeholder="Ex: MPP BEBIDAS"
                className="w-full bg-[#FAFAF9] min-h-[44px]"
              />
            </div>

            {/* Row 4: itens_ate (Input number) & limite_itens (Display read-only) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="novo-itens-ate" className="text-sm font-medium">
                  Fim da Faixa
                </Label>
                <Input
                  id="novo-itens-ate"
                  type="number"
                  value={novoItensAte}
                  onChange={(e) => handleItensAteChange(e.target.value)}
                  onBlur={handleItensAteBlur}
                  disabled={isNovoSubmitting}
                  placeholder="Ex: 3999999"
                  className={`w-full font-mono bg-[#FAFAF9] min-h-[44px] ${
                    novoItensAteError || novoOverlapError
                      ? 'border-destructive focus-visible:ring-destructive'
                      : ''
                  }`}
                />
                {novoItensAteError && (
                  <p role="alert" className="text-xs text-destructive font-medium leading-tight">
                    {novoItensAteError}
                  </p>
                )}
                {novoOverlapError && (
                  <p role="alert" className="text-xs text-destructive font-medium leading-tight">
                    {novoOverlapError}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="novo-limite-itens" className="text-sm font-medium">
                  Total de Itens
                </Label>
                <Input
                  id="novo-limite-itens"
                  value={
                    novoLimiteItens !== '' ? Number(novoLimiteItens).toLocaleString('pt-BR') : ''
                  }
                  readOnly
                  disabled
                  placeholder="Auto-calculado"
                  className="w-full font-mono bg-muted/60 text-muted-foreground min-h-[44px] cursor-not-allowed"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-4">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setIsNovoGrupoOpen(false)}
                className="min-h-[44px]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!isNovoFormValid || isNovoSubmitting}
                className="min-h-[44px] bg-primary hover:bg-[#731e34] text-primary-foreground"
              >
                {isNovoSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Adicionando...
                  </>
                ) : (
                  'Adicionar Grupo'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
