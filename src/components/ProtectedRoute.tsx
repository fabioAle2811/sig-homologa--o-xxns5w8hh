import React from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import type { Modulo } from '@/types/permissoes'
import SemAcesso from '@/components/SemAcesso'

interface ProtectedRouteProps {
  modulo?: Modulo
  adminOnly?: boolean
}

export default function ProtectedRoute({ modulo, adminOnly }: ProtectedRouteProps = {}) {
  const { user, role, isLoading, permissoesLoading, getNivelModulo } = useAuth()

  if (isLoading || permissoesLoading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login?motivo=sessao_expirada" replace />
  }

  const isAdmin = role === 'Admin' || (user as { role?: string })?.role === 'Admin'

  if (isAdmin) {
    return <Outlet />
  }

  if (adminOnly) {
    return <SemAcesso mensagem="Este módulo é exclusivo para administradores." />
  }

  if (modulo) {
    const nivel = getNivelModulo(modulo)
    if (nivel === 'sem_acesso') {
      return <SemAcesso mensagem="Você não tem acesso a este módulo." />
    }
  }

  return <Outlet />
}
