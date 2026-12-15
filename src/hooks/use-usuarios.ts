import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import { useAuth } from '@/context/AuthContext'
import {
  listUsuarios,
  createUsuario as svcCreate,
  updateUsuario as svcUpdate,
  deleteUsuario as svcDelete,
} from '@/services/usuarios'
import type { Usuario, UsuarioCreateInput, UsuarioUpdateInput } from '@/types/usuario'

export interface UseUsuariosResult {
  usuarios: Usuario[]
  loading: boolean
  error: boolean
  refetch: () => Promise<void>
  createUsuario: (data: UsuarioCreateInput) => Promise<Usuario>
  updateUsuario: (id: string, data: UsuarioUpdateInput) => Promise<Usuario>
  deleteUsuario: (id: string) => Promise<void>
  toggleAtivo: (usuario: Usuario, nextAtivo: boolean) => Promise<void>
  searchQuery: string
  setSearchQuery: (q: string) => void
  isAdmin: boolean
}

/**
 * Gerencia o cache local de usuários: busca a lista completa uma vez, mantém
 * atualizada via realtime (INSERT/UPDATE/DELETE) e expõe operações de CRUD.
 * Também expõe `isAdmin` derivado do usuário autenticado.
 */
export function useUsuarios(): UseUsuariosResult {
  const { user, isLoading: authLoading } = useAuth()
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const isAdmin = useMemo(() => user?.role === 'Admin', [user])

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await listUsuarios()
      setUsuarios(data)
    } catch (e) {
      console.error('Error fetching usuarios', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Só busca usuários se a autenticação já tiver carregado e for admin
    if (!authLoading) {
      if (isAdmin) {
        refetch()
      } else {
        setLoading(false)
      }
    }
  }, [authLoading, isAdmin, refetch])

  const handleRealtime = useCallback((e: RecordSubscription<Usuario>) => {
    const record = e?.record
    if (!record || !record.id) return
    if (e.action === 'delete') {
      setUsuarios((prev) => (Array.isArray(prev) ? prev.filter((u) => u?.id !== record.id) : []))
      return
    }
    setUsuarios((prev) => {
      const list = Array.isArray(prev) ? prev : []
      const idx = list.findIndex((u) => u?.id === record.id)
      if (idx === -1) {
        const next = [...list, record]
        next.sort((a, b) => (a?.name || '').localeCompare(b?.name || '', 'pt-BR'))
        return next
      }
      const next = list.slice()
      next[idx] = record
      next.sort((a, b) => (a?.name || '').localeCompare(b?.name || '', 'pt-BR'))
      return next
    })
  }, [])

  useRealtime<Usuario>('users', handleRealtime)

  const createUsuario = useCallback(async (data: UsuarioCreateInput) => {
    const created = await svcCreate(data)
    // Atualização otimista imediata para garantir exibição caso o realtime falhe ou atrase
    if (created && created.id) {
      setUsuarios((prev) => {
        const list = Array.isArray(prev) ? prev : []
        if (list.some((u) => u?.id === created.id)) return list
        const next = [...list, created]
        next.sort((a, b) => (a?.name || '').localeCompare(b?.name || '', 'pt-BR'))
        return next
      })
    }
    return created
  }, [])
  const updateUsuario = useCallback(
    (id: string, data: UsuarioUpdateInput) => svcUpdate(id, data),
    [],
  )
  const deleteUsuario = useCallback(async (id: string) => {
    await svcDelete(id)
    setUsuarios((prev) => prev.filter((u) => u.id !== id))
  }, [])

  const toggleAtivo = useCallback(async (usuario: Usuario, nextAtivo: boolean) => {
    if (!usuario?.id) return
    // Atualização otimista — reverte em caso de erro.
    const prevAtivo = Boolean(usuario.ativo)
    setUsuarios((prev) =>
      Array.isArray(prev)
        ? prev.map((u) => (u?.id === usuario.id ? { ...u, ativo: nextAtivo } : u))
        : [],
    )
    try {
      await svcUpdate(usuario.id, { ativo: nextAtivo })
    } catch (err) {
      setUsuarios((prev) =>
        Array.isArray(prev)
          ? prev.map((u) => (u?.id === usuario.id ? { ...u, ativo: prevAtivo } : u))
          : [],
      )
      throw err
    }
  }, [])

  return {
    usuarios,
    loading: loading || authLoading,
    error,
    refetch,
    createUsuario,
    updateUsuario,
    deleteUsuario,
    toggleAtivo,
    searchQuery,
    setSearchQuery,
    isAdmin,
  }
}

export default useUsuarios
