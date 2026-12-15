import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'
import type { RecordModel } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import type { Modulo, Nivel } from '@/types/permissoes'
import { fetchMinhasPermissoes, getDefaultPermissoes } from '@/services/permissoes'

interface AuthContextType {
  user: RecordModel | null
  isLoading: boolean
  role: string | null
  filial: unknown
  permissoes: Record<Modulo, Nivel>
  permissoesLoading: boolean
  getNivelModulo: (modulo: Modulo) => Nivel
  refetchPermissoes: () => Promise<void>
  login: (email: string, pass: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  role: null,
  filial: null,
  permissoes: getDefaultPermissoes(),
  permissoesLoading: false,
  getNivelModulo: () => 'sem_acesso',
  refetchPermissoes: async () => {},
  login: async () => {},
  logout: () => {},
})

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<RecordModel | null>(pb.authStore.record)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [permissoes, setPermissoes] = useState<Record<Modulo, Nivel>>(() =>
    getDefaultPermissoes((pb.authStore.record as { role?: string } | null)?.role),
  )
  const [permissoesLoading, setPermissoesLoading] = useState<boolean>(false)

  const loadPermissoes = useCallback(async (targetUser: RecordModel | null) => {
    if (!targetUser?.id) {
      setPermissoes(getDefaultPermissoes())
      return
    }

    const userRole = (targetUser as { role?: string })?.role
    const defaults = getDefaultPermissoes(userRole)

    setPermissoesLoading(true)
    try {
      const records = await fetchMinhasPermissoes(targetUser.id)
      if (!records || records.length === 0) {
        // Fallback para defaults caso o usuário não tenha registros ainda
        setPermissoes(defaults)
      } else {
        const map = { ...defaults }
        for (const r of records) {
          if (r.modulo && r.nivel) {
            map[r.modulo] = r.nivel
          }
        }
        setPermissoes(map)
      }
    } catch (err) {
      console.warn(
        '[AuthContext] Erro ao carregar permissões do usuário, usando defaults por perfil',
        err,
      )
      setPermissoes(defaults)
    } finally {
      setPermissoesLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    // Validate the stored token on boot by refreshing it. A valid token yields
    // a fresh authResponse (record + token); an invalid/expired token throws,
    // in which case we clear the store so ProtectedRoute redirects to /login.
    // Without this, an expired token is still attached to requests, the API
    // rules (`@request.auth.id != ''`) evaluate to false, and list/view calls
    // silently return empty results — e.g. /insumos shows "Nenhum item
    // cadastrado" even though the records exist.
    const validate = async () => {
      if (!pb.authStore.isValid) {
        if (active) {
          setUser(null)
          setIsLoading(false)
        }
        return
      }
      try {
        await pb.collection('users').authRefresh()
        if (active) {
          const freshUser = pb.authStore.record
          setUser(freshUser)
          if (freshUser) {
            await loadPermissoes(freshUser)
          }
        }
      } catch (e: unknown) {
        // Se o erro foi especificamente 401 ou 403 (sessão expirada/inválida), limpa a store
        // Mas se for erro de rede / offline (ex: servidor fora do ar com status 0 ou >= 500),
        // preservamos o record para não deslogar o usuário prematuramente enquanto o servidor oscila
        const status =
          e && typeof e === 'object' && 'status' in e ? (e as { status: number }).status : 0
        if (status === 401 || status === 403) {
          console.warn('[AuthContext] Sessão expirada/inválida, limpando authStore', e)
          pb.authStore.clear()
          if (active) setUser(null)
        } else if (status === 0 || status >= 500) {
          console.warn(
            '[AuthContext] Backend offline ou erro de rede durante authRefresh, mantendo sessão local',
            e,
          )
          if (active) setUser(pb.authStore.record)
        } else {
          console.warn('[AuthContext] Falha ao atualizar sessão', e)
          pb.authStore.clear()
          if (active) setUser(null)
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }

    validate()

    const unsubscribe = pb.authStore.onChange((_token, record) => {
      setUser(record)
      if (record) {
        loadPermissoes(record)
      } else {
        setPermissoes(getDefaultPermissoes())
      }
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [loadPermissoes])

  const login = async (email: string, pass: string) => {
    await pb.collection('users').authWithPassword(email, pass)
    const current = pb.authStore.record
    setUser(current)
    if (current) {
      await loadPermissoes(current)
    }
  }

  const logout = () => {
    pb.authStore.clear()
    setUser(null)
    setPermissoes(getDefaultPermissoes())
  }
  const role = (user as { role?: string } | null)?.role ?? null
  const filial = (user as { filial?: unknown } | null)?.filial ?? null

  const getNivelModulo = useCallback(
    (modulo: Modulo): Nivel => {
      if (role === 'Admin') return 'admin'
      return permissoes[modulo] ?? 'sem_acesso'
    },
    [role, permissoes],
  )

  const refetchPermissoes = useCallback(async () => {
    await loadPermissoes(user)
  }, [loadPermissoes, user])

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        role,
        filial,
        permissoes,
        permissoesLoading,
        getNivelModulo,
        refetchPermissoes,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
