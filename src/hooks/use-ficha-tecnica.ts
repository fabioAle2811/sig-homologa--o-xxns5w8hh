import { useState, useEffect, useCallback } from 'react'
import type { RecordSubscription } from 'pocketbase'
import { fichaTecnicaService } from '@/services/ficha-tecnica'
import { filiaisDoProduto } from '@/lib/ficha-filiais'
import { useRealtime } from '@/hooks/use-realtime'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import type {
  ProdutoInsumo,
  ProdutoInsumoCreateInput,
  ProdutoInsumoUpdateInput,
  SkuSelectorItem,
  ProdutoComponenteSelectorItem,
} from '@/types/ficha-tecnica'
import type { Produto } from '@/types/produtos'

function sortComponentes(items: ProdutoInsumo[]): ProdutoInsumo[] {
  return [...items].sort((a, b) => {
    const ordemA = a.ordem !== null && a.ordem !== undefined ? Number(a.ordem) : Infinity
    const ordemB = b.ordem !== null && b.ordem !== undefined ? Number(b.ordem) : Infinity

    if (ordemA !== ordemB) {
      return ordemA - ordemB
    }

    const createdA = new Date(a.created || 0).getTime()
    const createdB = new Date(b.created || 0).getTime()
    return createdA - createdB
  })
}

export function useFichaTecnica(produtoId: string | undefined) {
  const [produto, setProduto] = useState<Produto | null>(null)
  const [componentes, setComponentes] = useState<ProdutoInsumo[]>([])
  const [skus, setSkus] = useState<SkuSelectorItem[]>([])
  const [produtosDisponiveis, setProdutosDisponiveis] = useState<ProdutoComponenteSelectorItem[]>(
    [],
  )
  const [isLoading, setIsLoading] = useState(true)
  const [isError, setIsError] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    if (!produtoId) {
      setIsLoading(false)
      setIsError(true)
      setErrorMessage('ID do produto não informado.')
      return
    }

    setIsLoading(true)
    setIsError(false)
    setErrorMessage(null)

    try {
      // 1. Busca produto
      const prod = await fichaTecnicaService.getProdutoById(produtoId)
      setProduto(prod)

      // Se for Revenda, não precisa carregar componentes ou seletores
      if (prod.tipo === 'Revenda') {
        setComponentes([])
        setIsLoading(false)
        return
      }

      // 2. Busca componentes da ficha técnica
      const items = await fichaTecnicaService.listByProdutoId(produtoId)
      setComponentes(sortComponentes(items))

      // 3. Busca lista para os seletores conforme tipo
      //
      // A DISPONIBILIDADE E `filiais`, NAO `filial_id` (Fabio, 08/12/2026):
      // "a filial e filtro, ou seja, os itens estao disponiveis conforme as
      // filiais que constam no cadastro do item".
      //
      // O produto pode estar disponivel em VARIAS filiais. Passamos a lista
      // inteira: com `filial_id` (uma so), o "Molho para Pizza"
      // [SD, Spazio, Matriz, BSide] deixava de listar o Alho e o Oregano, que
      // estao em [SD, Spazio] — e 119 de 186 componentes de ficha existentes
      // ficavam invisiveis no seletor.
      const filiais = filiaisDoProduto(prod)

      if (prod.tipo === 'Producao') {
        const [skusList, prodList] = await Promise.all([
          fichaTecnicaService.listSkusByFilial(prod.filial_id, filiais),
          fichaTecnicaService.listProdutosComponentesByFilial(prod.filial_id, produtoId, filiais),
        ])
        setSkus(skusList)
        setProdutosDisponiveis(prodList)
      } else if (prod.tipo === 'Composto') {
        const prodList = await fichaTecnicaService.listProdutosComponentesByFilial(
          prod.filial_id,
          produtoId,
          filiais,
        )
        setProdutosDisponiveis(prodList)
      }
    } catch (err: any) {
      console.error('[useFichaTecnica loadData error]', err)
      setIsError(true)
      setErrorMessage(
        getErrorMessage(err) || 'Não foi possível carregar a ficha técnica. Tente novamente.',
      )
    } finally {
      setIsLoading(false)
    }
  }, [produtoId])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Realtime subscription para produto_insumos
  const handleRealtime = useCallback(
    async (e: RecordSubscription<ProdutoInsumo>) => {
      const record = e.record
      // Verifica se o record pertence ao produtoId atual
      if (record.produto_id !== produtoId) {
        return
      }

      if (e.action === 'create') {
        // Para ter o expand preenchido, podemos buscar o registro completo
        try {
          const fresh = await fichaTecnicaService.getInsumoById(record.id)
          setComponentes((prev) => {
            const exists = prev.some((item) => item.id === fresh.id)
            if (exists) {
              return sortComponentes(prev.map((item) => (item.id === fresh.id ? fresh : item)))
            }
            return sortComponentes([...prev, fresh])
          })
        } catch {
          setComponentes((prev) => {
            const exists = prev.some((item) => item.id === record.id)
            if (exists) {
              return sortComponentes(prev.map((item) => (item.id === record.id ? record : item)))
            }
            return sortComponentes([...prev, record])
          })
        }
      } else if (e.action === 'update') {
        try {
          const fresh = await fichaTecnicaService.getInsumoById(record.id)
          setComponentes((prev) =>
            sortComponentes(prev.map((item) => (item.id === fresh.id ? fresh : item))),
          )
        } catch {
          setComponentes((prev) =>
            sortComponentes(prev.map((item) => (item.id === record.id ? record : item))),
          )
        }
      } else if (e.action === 'delete') {
        setComponentes((prev) => prev.filter((item) => item.id !== record.id))
      }
    },
    [produtoId],
  )

  useRealtime<ProdutoInsumo>('produto_insumos', handleRealtime, Boolean(produtoId))

  // Operações CRUD
  const createComponente = async (
    data: Omit<ProdutoInsumoCreateInput, 'produto_id'>,
  ): Promise<ProdutoInsumo> => {
    if (!produtoId) throw new Error('ID do produto não informado.')

    const payload: ProdutoInsumoCreateInput = {
      ...data,
      produto_id: produtoId,
    }

    const created = await fichaTecnicaService.create(payload)

    // Atualiza estado local imediatamente caso realtime demore
    setComponentes((prev) => {
      const exists = prev.some((i) => i.id === created.id)
      if (exists) return prev
      return sortComponentes([...prev, created])
    })

    return created
  }

  const updateComponente = async (
    id: string,
    data: ProdutoInsumoUpdateInput,
  ): Promise<ProdutoInsumo> => {
    const updated = await fichaTecnicaService.update(id, data)

    // Atualiza estado local
    setComponentes((prev) => sortComponentes(prev.map((item) => (item.id === id ? updated : item))))

    return updated
  }

  const deleteComponente = async (id: string): Promise<boolean> => {
    const res = await fichaTecnicaService.delete(id)
    setComponentes((prev) => prev.filter((item) => item.id !== id))
    return res
  }

  return {
    produto,
    componentes,
    setComponentes,
    skus,
    produtosDisponiveis,
    isLoading,
    isError,
    errorMessage,
    refresh: loadData,
    createComponente,
    updateComponente,
    deleteComponente,
  }
}
