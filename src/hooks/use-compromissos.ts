import { useState, useEffect, useCallback, useRef } from 'react'
import type { RecordModel, RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  fetchCompromissos,
  fetchCompromissoById,
  createCompromisso,
  updateCompromisso,
  fetchFiliaisForSelect,
  fetchUsersForSelect,
  arquivarCompromisso,
  analyzeDocument,
  fetchPlanoContasForCompromissos,
  buildPlanoContaCaminho,
} from '@/services/compromissos'
import type {
  Compromisso,
  CreateCompromissoInput,
  UpdateCompromissoInput,
  FilialOption,
  UserOption,
  CompromissosFilterParams,
  CompromissosListResult,
  AnalyzeDocumentResponse,
  PlanoContaOption,
} from '@/types/compromissos'

// Tipos discriminados de máquina de estado assíncrona
export type AsyncStatus = 'idle' | 'loading' | 'success' | 'error'
export type SubmitStatus = 'idle' | 'submitting' | 'success' | 'error'

export interface UseCompromissosFilters {
  filialId: string | null
  setFilialId: (value: string | null) => void
  status: string | null
  setStatus: (value: string | null) => void
  search: string
  setSearch: (value: string) => void
}

export interface UseCompromissosResult {
  data: CompromissosListResult | null
  status: AsyncStatus
  error: string | null
  refetch: () => Promise<void>
  filters: UseCompromissosFilters
}

/**
 * useCompromissos:
 * Gerencia a lista de compromissos com união discriminada idle/loading/success/error;
 * Aplica debounce de 300ms na busca por título antes de refetch;
 * Escuta eventos realtime de INSERT e UPDATE na coleção "compromissos";
 * Retorna data, status, error, refetch e objeto filters com setters.
 */
export function useCompromissos(): UseCompromissosResult {
  const [data, setData] = useState<CompromissosListResult | null>(null)
  const [status, setStatus] = useState<AsyncStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const [filialId, setFilialId] = useState<string | null>(null)
  const [filterStatus, setFilterStatus] = useState<string | null>(null)
  const [search, setSearch] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')

  // Debounce de 300ms no termo de busca
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const loadCompromissos = useCallback(
    async (silent = false) => {
      if (!silent) {
        setStatus('loading')
      }
      setError(null)
      try {
        const result = await fetchCompromissos(1, {
          filial_id: filialId,
          status: filterStatus,
          search: debouncedSearch,
        })
        setData(result)
        setStatus('success')
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os compromissos. Tente novamente.'
        setError(msg)
        setStatus('error')
      }
    },
    [filialId, filterStatus, debouncedSearch],
  )

  useEffect(() => {
    loadCompromissos()
  }, [loadCompromissos])

  // Realtime: escuta eventos de INSERT e UPDATE na coleção 'compromissos'
  const handleRealtime = useCallback(
    (e: RecordSubscription<RecordModel>) => {
      if (e.action === 'create' || e.action === 'update' || e.action === 'delete') {
        // Atualiza a lista silenciosamente para manter paginação e filtros atualizados
        loadCompromissos(true)
      }
    },
    [loadCompromissos],
  )

  useRealtime<RecordModel>('compromissos', handleRealtime)

  return {
    data,
    status,
    error,
    refetch: () => loadCompromissos(false),
    filters: {
      filialId,
      setFilialId,
      status: filterStatus,
      setStatus: setFilterStatus,
      search,
      setSearch,
    },
  }
}

export interface UseCompromissoDetailResult {
  data: Compromisso | null
  status: AsyncStatus
  error: string | null
  refetch: () => Promise<void>
}

/**
 * useCompromissoDetail:
 * Gerencia o registro único por ID com máquina de estado idle/loading/success/error.
 */
export function useCompromissoDetail(id: string | undefined): UseCompromissoDetailResult {
  const [data, setData] = useState<Compromisso | null>(null)
  const [status, setStatus] = useState<AsyncStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const loadDetail = useCallback(async () => {
    if (!id) {
      setStatus('error')
      setError('ID de compromisso inválido.')
      return
    }

    setStatus('loading')
    setError(null)
    try {
      const record = await fetchCompromissoById(id)
      setData(record)
      setStatus('success')
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o compromisso. Tente novamente.'
      setError(msg)
      setStatus('error')
    }
  }, [id])

  useEffect(() => {
    loadDetail()
  }, [loadDetail])

  return {
    data,
    status,
    error,
    refetch: loadDetail,
  }
}

export interface UseCreateCompromissoResult {
  submit: (input: CreateCompromissoInput) => Promise<Compromisso | null>
  status: SubmitStatus
  error: string | null
  reset: () => void
}

/**
 * useCreateCompromisso:
 * Gerencia o submit (idle/submitting/success/error).
 * Em caso de sucesso NÃO redireciona automaticamente — a página cuida da navegação.
 */
export function useCreateCompromisso(): UseCreateCompromissoResult {
  const [status, setStatus] = useState<SubmitStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const submit = useCallback(async (input: CreateCompromissoInput): Promise<Compromisso | null> => {
    setStatus('submitting')
    setError(null)
    try {
      const created = await createCompromisso(input)
      setStatus('success')
      return created
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível criar o compromisso. Verifique os dados e tente novamente.'
      setError(msg)
      setStatus('error')
      return null
    }
  }, [])

  const reset = useCallback(() => {
    setStatus('idle')
    setError(null)
  }, [])

  return {
    submit,
    status,
    error,
    reset,
  }
}

export interface UseUpdateCompromissoResult {
  submit: (id: string, input: UpdateCompromissoInput) => Promise<Compromisso | null>
  status: SubmitStatus
  error: string | null
  reset: () => void
}

/**
 * useUpdateCompromisso:
 * Gerencia o update (idle/submitting/success/error).
 * Em caso de sucesso NÃO redireciona automaticamente — a página cuida da navegação.
 */
export function useUpdateCompromisso(): UseUpdateCompromissoResult {
  const [status, setStatus] = useState<SubmitStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  const submit = useCallback(
    async (id: string, input: UpdateCompromissoInput): Promise<Compromisso | null> => {
      setStatus('submitting')
      setError(null)
      try {
        const updated = await updateCompromisso(id, input)
        setStatus('success')
        return updated
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar o compromisso. Verifique os dados e tente novamente.'
        setError(msg)
        setStatus('error')
        return null
      }
    },
    [],
  )

  const reset = useCallback(() => {
    setStatus('idle')
    setError(null)
  }, [])

  return {
    submit,
    status,
    error,
    reset,
  }
}

/**
 * Hook utilitário para carregar filiais e usuários ativos para os selects
 */
export function useCompromissoFormOptions() {
  const [filiais, setFiliais] = useState<FilialOption[]>([])
  const [users, setUsers] = useState<UserOption[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  const loadOptions = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [filiaisList, usersList] = await Promise.all([
        fetchFiliaisForSelect(),
        fetchUsersForSelect(),
      ])
      setFiliais(filiaisList)
      setUsers(usersList)
    } catch (err: unknown) {
      setError('Não foi possível carregar as opções do formulário.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadOptions()
  }, [loadOptions])

  return {
    filiais,
    users,
    loading,
    error,
    refetch: loadOptions,
  }
}

export type AnalyzeDocumentStatus = 'idle' | 'analyzing' | 'success' | 'error'

export interface UseAnalyzeDocumentResult {
  analyze: (file: File) => Promise<AnalyzeDocumentResponse | null>
  status: AnalyzeDocumentStatus
  error: string | null
  result: AnalyzeDocumentResponse | null
  reset: () => void
}

/**
 * useAnalyzeDocument:
 * Gerencia o estado de análise de documento por IA com união discriminada: idle, analyzing, success, error.
 * Lê o arquivo via FileReader, converte para base64 e envia para a API /backend/v1/documents/analyze.
 */
export function useAnalyzeDocument(): UseAnalyzeDocumentResult {
  const [status, setStatus] = useState<AnalyzeDocumentStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<AnalyzeDocumentResponse | null>(null)

  const reset = useCallback((): void => {
    setResult(null)
    setError(null)
    setStatus('idle')
  }, [])

  const analyze = useCallback(async (file: File): Promise<AnalyzeDocumentResponse | null> => {
    setStatus('analyzing')
    setError(null)

    try {
      // Leitura do File como Data URL
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            resolve(reader.result)
          } else {
            reject(new Error('Erro ao ler o arquivo. Tente novamente.'))
          }
        }
        reader.onerror = () => {
          reject(new Error('Erro ao ler o arquivo. Tente novamente.'))
        }
        reader.readAsDataURL(file)
      })

      // Extrai prefixo e base64Data
      // Formato dataUrl: "data:<mimeType>;base64,<base64Data>"
      const commaIndex = dataUrl.indexOf(',')
      if (commaIndex === -1) {
        throw new Error('Erro ao ler o arquivo. Tente novamente.')
      }

      const prefix = dataUrl.substring(0, commaIndex)
      const base64Data = dataUrl.substring(commaIndex + 1)

      // Extrai mimeType do prefixo: "data:application/pdf;base64" -> "application/pdf"
      let mimeType = file.type
      const mimeMatch = prefix.match(/^data:([^;]+)/)
      if (mimeMatch && mimeMatch[1]) {
        mimeType = mimeMatch[1]
      }

      const data = await analyzeDocument(mimeType, base64Data)
      setResult(data)
      setStatus('success')
      return data
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'Nao foi possivel analisar o documento. Tente novamente.'
      setError(errorMsg)
      setStatus('error')
      return null
    }
  }, [])

  return {
    analyze,
    status,
    error,
    result,
    reset,
  }
}

export interface UsePlanoContasForCompromissosResult {
  options: PlanoContaOption[]
  status: AsyncStatus
  error: string | null
}

/**
 * usePlanoContasForCompromissos:
 * Chama fetchPlanoContasForCompromissos no mount.
 * Estado em união discriminada idle/loading/success/error.
 * Em success, filtra os itens para somente habilita_compromissos = true AND nivel = 4;
 * para cada item filtrado, chama buildPlanoContaCaminho com o array completo e o id do item
 * para construir caminho_completo.
 * Retorna array de PlanoContaOption ordenado alfabeticamente por caminho_completo.
 * Retorna: options (PlanoContaOption[]), status, error (string | null).
 */
export function usePlanoContasForCompromissos(): UsePlanoContasForCompromissosResult {
  const [options, setOptions] = useState<PlanoContaOption[]>([])
  const [status, setStatus] = useState<AsyncStatus>('idle')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    setStatus('loading')
    setError(null)

    fetchPlanoContasForCompromissos()
      .then((itens) => {
        if (!mounted) return
        // REGRA: Uma conta é "totalizadora" quando possui FILHOS ATIVOS, independentemente do nível.
        // Conta totalizadora NÃO pode receber valores nem compromissos.
        // Conta sem filhos ativos (folha) PODE receber valores e compromissos desde que habilita_compromissos === true.
        const parentIdsComFilhosAtivos = new Set<string>()
        for (const item of itens) {
          if (item.ativo && item.conta_pai) {
            parentIdsComFilhosAtivos.add(item.conta_pai)
          }
        }

        const filtered = itens.filter(
          (item) =>
            item.ativo === true &&
            item.habilita_compromissos === true &&
            !parentIdsComFilhosAtivos.has(item.id),
        )

        const mappedOptions: PlanoContaOption[] = filtered.map((item) => {
          const caminho = buildPlanoContaCaminho(itens, item.id)
          return {
            id: item.id,
            nome: item.nome,
            codigo: item.codigo,
            nivel: item.nivel,
            caminho_completo: caminho || item.nome,
          }
        })

        // Ordenado alfabeticamente por caminho_completo
        mappedOptions.sort((a, b) =>
          a.caminho_completo.localeCompare(b.caminho_completo, 'pt-BR', {
            sensitivity: 'base',
          }),
        )

        setOptions(mappedOptions)
        setStatus('success')
      })
      .catch((err: unknown) => {
        if (!mounted) return
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar o plano de contas. Tente novamente.'
        setError(msg)
        setStatus('error')
      })

    return () => {
      mounted = false
    }
  }, [])

  return {
    options,
    status,
    error,
  }
}
