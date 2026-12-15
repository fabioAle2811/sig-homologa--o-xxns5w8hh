import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import type {
  CadastroGeralItem,
  CadastroGeralCreateInput,
  CadastroGeralUpdateInput,
  TipoOpcaoCadastro,
} from '@/types/cadastrosGerais'
import * as cadastrosGeraisService from '@/services/cadastrosGerais'

export function useCadastrosGerais() {
  const [allItems, setAllItems] = useState<CadastroGeralItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await cadastrosGeraisService.fetchCadastrosGerais()
      setAllItems(data)
    } catch (e) {
      console.error('Erro ao carregar coleção cadastros:', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refetch()
  }, [refetch])

  // Realtime subscription na coleção 'cadastros'
  useRealtime<CadastroGeralItem>(
    'cadastros',
    useCallback((e: RecordSubscription<CadastroGeralItem>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setAllItems((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setAllItems((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) {
            const next = [record, ...prev]
            return next.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
          }
          const next = prev.slice()
          next[idx] = record
          return next.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
        })
      }
    }, []),
  )

  const createItem = useCallback(async (data: CadastroGeralCreateInput) => {
    const res = await cadastrosGeraisService.createCadastroGeral(data)
    setAllItems((prev) => {
      const next = [res, ...prev.filter((i) => i.id !== res.id)]
      return next.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
    })
    return res
  }, [])

  const updateItem = useCallback(async (id: string, data: CadastroGeralUpdateInput) => {
    const res = await cadastrosGeraisService.updateCadastroGeral(id, data)
    setAllItems((prev) => {
      const next = prev.map((i) => (i.id === id ? res : i))
      return next.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
    })
    return res
  }, [])

  const toggleAtivo = useCallback(
    async (item: CadastroGeralItem) => {
      return await updateItem(item.id, { ativo: !item.ativo })
    },
    [updateItem],
  )

  const tiposOperacao = useMemo(
    () => allItems.filter((it) => it.tipo === 'tipo_operacao'),
    [allItems],
  )
  const modalidades = useMemo(() => allItems.filter((it) => it.tipo === 'modalidade'), [allItems])
  const bandeiras = useMemo(() => allItems.filter((it) => it.tipo === 'bandeira'), [allItems])
  const canais = useMemo(() => allItems.filter((it) => it.tipo === 'canal'), [allItems])

  const counts = useMemo(
    () => ({
      tipo_operacao: tiposOperacao.filter((it) => it.ativo).length,
      modalidade: modalidades.filter((it) => it.ativo).length,
      bandeira: bandeiras.filter((it) => it.ativo).length,
      canal: canais.filter((it) => it.ativo).length,
    }),
    [tiposOperacao, modalidades, bandeiras, canais],
  )

  const getItemsByTipo = useCallback(
    (tipo: TipoOpcaoCadastro) => {
      if (tipo === 'tipo_operacao') return tiposOperacao
      if (tipo === 'modalidade') return modalidades
      if (tipo === 'bandeira') return bandeiras
      return canais
    },
    [tiposOperacao, modalidades, bandeiras, canais],
  )

  return {
    allItems,
    tiposOperacao,
    modalidades,
    bandeiras,
    canais,
    counts,
    loading,
    error,
    refetch,
    createItem,
    updateItem,
    toggleAtivo,
    getItemsByTipo,
  }
}
