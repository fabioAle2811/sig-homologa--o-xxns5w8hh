import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  Search,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  AlertCircle,
  RefreshCw,
  Check,
  X,
  Shield,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { PermissoesDialog } from '@/components/PermissoesDialog'
import { useUsuarios } from '@/hooks/use-usuarios'
import { alterarEmailUsuario, alterarSenhaUsuario } from '@/services/usuarios'
import { getFriendlyErrorMessage } from '@/services/errors'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
} from '@/components/ui/alert-dialog'
import type { Usuario, UsuarioRole, UsuarioFilial } from '@/types/usuario'

/* ----------------------------- constants ----------------------------- */

const ROLE_OPTIONS: UsuarioRole[] = ['Admin', 'Gestor', 'Estoque']
const FILIAL_OPTIONS: UsuarioFilial[] = ['Santo Disco', 'Spazio', 'BSide']

const ROLE_BADGE: Record<UsuarioRole, { bg: string; text: string; border: string }> = {
  Admin: {
    bg: 'hsl(0 84% 60% / 0.12)',
    text: 'hsl(0 84% 45%)',
    border: '1px solid hsl(0 84% 60% / 0.25)',
  },
  Gestor: {
    bg: 'hsl(215 90% 50% / 0.12)',
    text: 'hsl(215 90% 35%)',
    border: '1px solid hsl(215 90% 50% / 0.25)',
  },
  Estoque: {
    bg: 'hsl(152 62% 38% / 0.12)',
    text: 'hsl(152 62% 28%)',
    border: '1px solid hsl(152 62% 38% / 0.25)',
  },
}

const BADGE_CLS =
  'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[0.7rem] font-semibold leading-none'

const focusCls =
  'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'
const inputCls = `h-11 rounded-lg border-border text-sm ${focusCls} bg-background`

/* ============================ page ============================ */

export default function Usuarios() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user } = useAuth()
  const {
    usuarios,
    loading,
    error,
    refetch,
    createUsuario,
    updateUsuario,
    deleteUsuario,
    toggleAtivo,
    searchQuery,
    setSearchQuery,
    isAdmin,
  } = useUsuarios()

  /* ----- redirect non-admins ----- */
  useEffect(() => {
    if (!isAdmin && !loading) {
      toast({ title: 'Acesso restrito a administradores.' })
      navigate('/', { replace: true })
    }
  }, [isAdmin, loading, navigate, toast])

  /* ----- debounced search (300ms) ----- */
  const [searchInput, setSearchInput] = useState('')
  useEffect(() => {
    if (typeof setSearchQuery !== 'function') return
    const handler = setTimeout(() => setSearchQuery(searchInput.trim()), 300)
    return () => clearTimeout(handler)
  }, [searchInput, setSearchQuery])

  /* ----- create dialog ----- */
  const [createOpen, setCreateOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  /* ----- edit dialog ----- */
  const [editTarget, setEditTarget] = useState<Usuario | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)

  /* ----- permissoes dialog ----- */
  const [permissoesTarget, setPermissoesTarget] = useState<Usuario | null>(null)

  /* ----- delete dialog ----- */
  const [deleteTarget, setDeleteTarget] = useState<Usuario | null>(null)
  const [deleting, setDeleting] = useState(false)

  /* ----- error toast ----- */
  useEffect(() => {
    if (error) {
      toast({
        title: 'Erro ao carregar usuários. Tente novamente.',
        action: (
          <Button variant="outline" size="sm" onClick={() => refetch()} className="border-border">
            Tentar novamente
          </Button>
        ) as unknown as Parameters<typeof toast>[0]['action'],
      })
    }
  }, [error, toast, refetch])

  /* ----- filtered ----- */
  const filtered = useMemo(() => {
    const list = Array.isArray(usuarios) ? usuarios : []
    const term = (searchQuery || '').toLowerCase()
    if (!term) return list
    return list.filter(
      (u) =>
        (u?.name || '').toLowerCase().includes(term) ||
        (u?.email || '').toLowerCase().includes(term),
    )
  }, [usuarios, searchQuery])

  /* ----- helpers de filial ----- */
  const parseFiliais = useCallback((raw: unknown): UsuarioFilial[] => {
    return parseFiliaisHelper(raw)
  }, [])

  /* ----- create ----- */
  const handleCreate = useCallback(
    async (data: {
      name: string
      email: string
      password: string
      role: UsuarioRole
      filial: UsuarioFilial[]
      ativo: boolean
    }) => {
      setSubmitting(true)
      try {
        await createUsuario({
          ...data,
          filial: data.filial,
        })
        setCreateOpen(false)
        toast({ title: 'Usuário criado com sucesso.' })
        // Refetch de confirmação para garantir sincronismo total mesmo se o evento realtime oscilar
        await refetch()
      } catch (err) {
        console.error(err)
        const friendlyMsg = getFriendlyErrorMessage(
          err,
          'Não foi possível criar o usuário. Verifique se o e-mail já não está cadastrado.',
        )
        toast({
          title: friendlyMsg,
          variant: 'destructive',
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleCreate(data)}
              className="border-border text-xs"
            >
              Tentar novamente
            </Button>
          ) as unknown as Parameters<typeof toast>[0]['action'],
        })
      } finally {
        setSubmitting(false)
      }
    },
    [createUsuario, refetch, toast],
  )

  /* ----- edit ----- */
  const handleEdit = useCallback(
    async (
      target: Usuario,
      data: {
        name: string
        email: string
        password: string
        role: UsuarioRole
        filial: UsuarioFilial[]
        ativo: boolean
      },
    ) => {
      if (!target?.id) return

      const normalizedNewEmail = data.email.trim().toLowerCase()
      const normalizedCurrentEmail = (target?.email || '').trim().toLowerCase()
      const emailMudou = normalizedNewEmail !== '' && normalizedNewEmail !== normalizedCurrentEmail
      const senhaPreenchida = Boolean(data.password && data.password.trim().length > 0)

      // Validação local de formato de e-mail (se informado ou alterado)
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (emailMudou && !emailRegex.test(normalizedNewEmail)) {
        toast({
          title: 'Insira um e-mail válido (ex.: usuario@empresa.com).',
          variant: 'destructive',
        })
        return
      }

      // Validação local de senha (se preenchida, deve ter pelo menos 8 caracteres)
      if (senhaPreenchida && data.password.trim().length < 8) {
        toast({
          title: 'A senha deve ter no mínimo 8 caracteres.',
          variant: 'destructive',
        })
        return
      }

      // Validação local de duplicidade caso outro usuário na lista já utilize o e-mail
      if (emailMudou) {
        const isDuplicate =
          Array.isArray(usuarios) &&
          usuarios.some(
            (u) =>
              u?.id !== target?.id && (u?.email || '').trim().toLowerCase() === normalizedNewEmail,
          )
        if (isDuplicate) {
          toast({
            title: 'Este e-mail já está em uso por outro usuário.',
            variant: 'destructive',
          })
          return
        }
      }

      setEditSubmitting(true)
      let patchOk = false
      let emailOk = !emailMudou
      let senhaOk = !senhaPreenchida

      try {
        // (a) salvar PATCH com campos básicos (name, role, filial, ativo) - NUNCA email/password
        await updateUsuario(target.id, {
          name: data.name.trim(),
          role: data.role,
          filial: data.filial,
          ativo: data.ativo,
        })
        patchOk = true
      } catch (patchErr: unknown) {
        console.error('[handleEdit] Erro no PATCH de usuário:', patchErr)
        const friendlyMsg = getFriendlyErrorMessage(
          patchErr,
          'Não foi possível salvar os dados do usuário. Tente novamente.',
        )
        toast({
          title: friendlyMsg,
          variant: 'destructive',
        })
        await refetch()
        setEditSubmitting(false)
        return
      }

      // (b) se e-mail mudou, chamar rota de e-mail POST /backend/v1/usuarios/email
      if (emailMudou) {
        try {
          await alterarEmailUsuario(target.id, normalizedNewEmail)
          emailOk = true
        } catch (emailErr: unknown) {
          console.error('[handleEdit] Erro ao alterar e-mail:', emailErr)
          const errAny = emailErr as {
            response?: {
              message?: string
              data?: Record<string, { code?: string; message?: string }>
            }
            data?: { message?: string; data?: Record<string, { code?: string; message?: string }> }
            message?: string
          }
          const serverMsg =
            errAny?.response?.message || errAny?.data?.message || errAny?.message || ''
          if (/já está em uso|já cadastrado|unique|duplicad/i.test(serverMsg)) {
            toast({
              title: 'Este e-mail já está em uso por outro usuário.',
              variant: 'destructive',
            })
          } else if (/e-mail válido|formato/i.test(serverMsg)) {
            toast({
              title: 'Insira um e-mail válido (ex.: usuario@empresa.com).',
              variant: 'destructive',
            })
          } else if (/administradores/i.test(serverMsg)) {
            toast({
              title: 'Apenas administradores podem alterar e-mails.',
              variant: 'destructive',
            })
          } else {
            toast({
              title:
                'Dados básicos salvos, mas não foi possível alterar o e-mail. Tente novamente.',
              variant: 'destructive',
            })
          }
        }
      }

      // (c) se senha digitada, chamar rota de senha POST /backend/v1/usuarios/senha
      if (senhaPreenchida) {
        try {
          await alterarSenhaUsuario(target.id, data.password.trim())
          senhaOk = true
        } catch (senhaErr: unknown) {
          console.error('[handleEdit] Erro ao alterar senha:', senhaErr)
          const errAny = senhaErr as {
            response?: { message?: string }
            data?: { message?: string }
            message?: string
          }
          const serverMsg =
            errAny?.response?.message || errAny?.data?.message || errAny?.message || ''
          if (/mínimo 8 caracteres/i.test(serverMsg)) {
            toast({
              title: 'A senha deve ter no mínimo 8 caracteres.',
              variant: 'destructive',
            })
          } else if (/administradores/i.test(serverMsg)) {
            toast({
              title: 'Apenas administradores podem alterar senhas.',
              variant: 'destructive',
            })
          } else {
            toast({
              title: 'Dados básicos salvos, mas não foi possível alterar a senha. Tente novamente.',
              variant: 'destructive',
            })
          }
        }
      }

      // Refetch dos dados sempre para manter estado consistente
      await refetch()

      // Fechamento e toast de sucesso final se tudo que foi solicitado deu certo
      if (patchOk && emailOk && senhaOk) {
        setEditTarget(null)
        if (emailMudou) {
          toast({
            title: 'Usuário atualizado com sucesso.',
            description: `O e-mail foi alterado para ${normalizedNewEmail}.`,
          })
        } else {
          toast({ title: 'Usuário atualizado com sucesso.' })
        }
      } else if (patchOk && (!emailOk || !senhaOk)) {
        // Se dados básicos foram salvos mas e-mail ou senha falharam, fecha o modal para evitar reenvio
        // acidental do PATCH e o usuário já recebeu o toast de erro específico acima.
        setEditTarget(null)
      }

      setEditSubmitting(false)
    },
    [updateUsuario, usuarios, toast, refetch],
  )

  /* ----- delete ----- */
  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return
    if (deleteTarget.id === user?.id) {
      setDeleteTarget(null)
      toast({ title: 'Você não pode excluir seu próprio usuário.' })
      return
    }
    setDeleting(true)
    try {
      await deleteUsuario(deleteTarget.id)
      setDeleteTarget(null)
      toast({ title: 'Usuário excluído com sucesso.' })
    } catch (err) {
      console.error(err)
      toast({ title: 'Não foi possível excluir. Tente novamente.' })
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget, deleteUsuario, user?.id, toast])

  /* ----- ativo toggle ----- */
  const handleToggleAtivo = useCallback(
    async (usuario: Usuario, nextAtivo: boolean) => {
      if (!nextAtivo && usuario.id === user?.id) {
        toast({ title: 'Você não pode desativar seu próprio usuário.' })
        return
      }
      try {
        await toggleAtivo(usuario, nextAtivo)
        // sucesso: sem toast, refletido via realtime
      } catch (err) {
        console.error(err)
        // o hook já reverteu o estado otimista; apenas avisamos o usuário.
        toast({ title: 'Não foi possível atualizar. Tente novamente.' })
      }
    },
    [toggleAtivo, user?.id, toast],
  )

  /* ----- render ----- */
  const labelCls = 'text-[0.8rem] font-semibold mb-1.5 block'

  const renderToolbar = () => (
    <div className="bg-card border-b border-border sticky top-16 z-[5] flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="relative w-full md:w-[320px]">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Buscar por nome ou e-mail..."
          disabled={loading}
          aria-label="Buscar por nome ou e-mail"
          className={`h-10 rounded-lg border-border pl-10 pr-3 text-sm placeholder:text-muted-foreground ${focusCls}`}
        />
        {searchInput && (
          <button
            onClick={() => setSearchInput('')}
            aria-label="Limpar busca"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-8 w-8 flex items-center justify-center"
          >
            <X />
          </button>
        )}
      </div>
      <div className="ml-auto">
        <Button
          onClick={() => setCreateOpen(true)}
          disabled={loading}
          className="h-10 rounded-lg bg-[#2e6073] hover:bg-[#24505f] font-semibold text-[#f6f1ea] gap-2"
        >
          <Plus className="w-4 h-4" /> Novo Usuário
        </Button>
      </div>
    </div>
  )

  const renderSkeletonRows = () => (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <tr key={i} style={{ height: 56 }}>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-4 rounded w-32" />
          </td>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-4 rounded w-48" />
          </td>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-4 rounded w-24" />
          </td>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-5 rounded-full w-16" />
          </td>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-6 w-10 rounded-full" />
          </td>
          <td className="px-4 py-3">
            <div className="insumos-skeleton h-8 w-16 rounded" />
          </td>
        </tr>
      ))}
    </>
  )

  const renderEmptyAll = () => (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <Users className="w-12 h-12 text-muted-foreground" />
      <h3 className="text-lg font-semibold text-foreground">Nenhum usuário cadastrado</h3>
      <p className="text-sm text-muted-foreground max-w-[320px]">
        Crie o primeiro usuário para começar.
      </p>
      <Button
        onClick={() => setCreateOpen(true)}
        className="h-10 rounded-lg bg-[#2e6073] hover:bg-[#24505f] font-semibold text-[#f6f1ea] gap-2"
      >
        <Plus className="w-4 h-4" /> Novo Usuário
      </Button>
    </div>
  )

  const renderEmptyFiltered = () => (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <Search className="w-12 h-12 text-muted-foreground" />
      <h3 className="text-lg font-semibold text-foreground">Nenhum resultado</h3>
      <p className="text-sm text-muted-foreground max-w-[320px]">Tente ajustar a busca.</p>
      <Button
        variant="outline"
        onClick={() => {
          setSearchInput('')
          setSearchQuery('')
        }}
        className="border-border"
      >
        Limpar
      </Button>
    </div>
  )

  const renderErrorState = () => (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <AlertCircle className="w-12 h-12 text-destructive" />
      <h3 className="text-lg font-semibold text-foreground">
        Não foi possível carregar os usuários. Tente novamente.
      </h3>
      <Button variant="outline" onClick={refetch} className="mt-2 border-border gap-2">
        <RefreshCw className="w-4 h-4" /> Tentar novamente
      </Button>
    </div>
  )

  const renderRoleBadge = (role: UsuarioRole | string | null | undefined) => {
    if (!role) return <span className="text-muted-foreground">—</span>
    const s = ROLE_BADGE[role as UsuarioRole]
    if (!s) {
      return (
        <span
          className={BADGE_CLS}
          style={{
            background: 'hsl(0 0% 50% / 0.12)',
            color: 'hsl(0 0% 40%)',
            border: '1px solid hsl(0 0% 50% / 0.25)',
          }}
        >
          {String(role)}
        </span>
      )
    }
    return (
      <span className={BADGE_CLS} style={{ background: s.bg, color: s.text, border: s.border }}>
        {role}
      </span>
    )
  }

  const renderFiliaisBadges = (raw: Usuario['filial']) => {
    const list = getFiliaisDisplayList(raw)
    if (!list || list.length === 0) {
      return <span className="text-muted-foreground">—</span>
    }
    return (
      <div className="flex flex-wrap gap-1.5 items-center">
        {list.map((f, idx) => (
          <Badge
            key={`${f}-${idx}`}
            variant="outline"
            className="border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700/40 text-[0.7rem] px-2 py-0.5 font-medium"
          >
            {f}
          </Badge>
        ))}
      </div>
    )
  }

  const renderRow = (u: Usuario) => {
    if (!u || !u.id) return null
    const userName = u?.name || '—'
    const userEmail = u?.email || '—'
    const isCurrentUser = Boolean(user?.id && u.id === user.id)

    return (
      <tr
        key={u.id}
        className="border-b border-border bg-card transition-colors hover:bg-[hsl(152_30%_97%)]"
        style={{ minHeight: 56 }}
      >
        <td className="px-4 py-3 text-sm font-medium text-foreground align-middle">{userName}</td>
        <td className="px-4 py-3 text-sm text-muted-foreground align-middle">{userEmail}</td>
        <td className="px-4 py-3 text-sm text-muted-foreground align-middle">
          {renderFiliaisBadges(u?.filial)}
        </td>
        <td className="px-4 py-3 align-middle">{renderRoleBadge(u?.role)}</td>
        <td className="px-4 py-3 align-middle text-center">
          <Switch
            checked={Boolean(u?.ativo)}
            onCheckedChange={(checked) => handleToggleAtivo(u, checked)}
            disabled={isCurrentUser}
            aria-label={`Alternar ativo de ${userName}`}
            className="data-[state=checked]:bg-[#2e6073]"
          />
        </td>
        <td className="px-4 py-3 align-middle">
          <div className="flex items-center justify-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPermissoesTarget(u)}
              title="Gerenciar Permissões"
              aria-label={`Permissões de ${userName}`}
              className="h-9 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-[hsl(152_30%_95%)] gap-1.5"
            >
              <Shield className="w-3.5 h-3.5 text-[hsl(152_62%_38%)]" />
              <span>Permissões</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setEditTarget(u)}
              title="Editar Usuário"
              aria-label="Editar"
              className="h-9 w-9 text-muted-foreground hover:text-foreground hover:bg-[hsl(152_30%_95%)]"
            >
              <Pencil className="w-4 h-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDeleteTarget(u)}
              title="Excluir Usuário"
              aria-label="Excluir"
              className="h-9 w-9 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        </td>
      </tr>
    )
  }

  const renderMobileCard = (u: Usuario) => {
    if (!u || !u.id) return null
    const userName = u?.name || '—'
    const userEmail = u?.email || '—'
    const isCurrentUser = Boolean(user?.id && u.id === user.id)

    return (
      <div
        key={u.id}
        className="rounded-[0.625rem] border border-border bg-card p-4 mb-2 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-foreground">{userName}</span>
          {renderRoleBadge(u?.role)}
        </div>
        <p className="text-sm text-muted-foreground">{userEmail}</p>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <div>
            <div className="text-[0.65rem] uppercase tracking-wide text-muted-foreground mb-1">
              Filial
            </div>
            <div>{renderFiliaisBadges(u?.filial)}</div>
          </div>
          <div className="flex items-center gap-2 pt-1 sm:pt-0">
            <div className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
              Ativo
            </div>
            <Switch
              checked={Boolean(u?.ativo)}
              onCheckedChange={(checked) => handleToggleAtivo(u, checked)}
              disabled={isCurrentUser}
              aria-label={`Alternar ativo de ${userName}`}
              className="data-[state=checked]:bg-[#2e6073]"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPermissoesTarget(u)}
            aria-label="Permissões"
            className="h-9 gap-1.5 border-border flex-1"
          >
            <Shield className="w-3.5 h-3.5 text-[hsl(152_62%_38%)]" /> Permissões
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEditTarget(u)}
            aria-label="Editar"
            className="h-9 gap-2 border-border"
          >
            <Pencil className="w-4 h-4" /> Editar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeleteTarget(u)}
            aria-label="Excluir"
            className="h-9 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="w-4 h-4" /> Excluir
          </Button>
        </div>
      </div>
    )
  }

  if (!isAdmin && !loading) {
    return null
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Usuários
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Gerencie quem tem acesso ao sistema</p>
        </div>
      </div>

      {/* Toolbar */}
      {renderToolbar()}

      {/* Content */}
      {error ? (
        renderErrorState()
      ) : loading ? (
        <>
          {/* Desktop skeleton */}
          <div className="bg-card rounded-xl border border-border overflow-hidden hidden md:block">
            <div className="overflow-x-auto">
              {/* Cabecalho no padrao Grafite (tinta + Papel). O skeleton repete
                  a MESMA grade da tabela real para nao "pular" no carregamento. */}
              <table className="w-full text-left border-collapse grafite-head usuarios-tabela">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border select-none">
                    <th className="px-4 py-2">Nome</th>
                    <th className="px-4 py-2">E-mail</th>
                    <th className="px-4 py-2">Filial</th>
                    <th className="px-4 py-2">Perfil</th>
                    <th className="px-4 py-2 text-center">Ativo</th>
                    <th className="px-4 py-2 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody>{renderSkeletonRows()}</tbody>
              </table>
            </div>
          </div>
          {/* Mobile skeleton */}
          <div className="md:hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="insumos-skeleton rounded-[0.625rem] border border-border p-4 mb-2"
                style={{ height: 120 }}
              />
            ))}
          </div>
        </>
      ) : usuarios.length === 0 ? (
        renderEmptyAll()
      ) : filtered.length === 0 ? (
        renderEmptyFiltered()
      ) : (
        <>
          {/* Desktop table */}
          <div className="bg-card rounded-xl border border-border overflow-hidden hidden md:block">
            <div className="overflow-x-auto">
              {/* Cabecalho no padrao Grafite e colunas em % com table-fixed
                  (lei do design system). Antes era bg-muted com
                  text-muted-foreground — cinza sobre cinza, sem contraste — e
                  larguras em px sem table-fixed. */}
              <table className="w-full text-left border-collapse grafite-head usuarios-tabela">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-border select-none">
                    <th className="px-4 py-2">Nome</th>
                    <th className="px-4 py-2">E-mail</th>
                    <th className="px-4 py-2">Filial</th>
                    <th className="px-4 py-2">Perfil</th>
                    <th className="px-4 py-2 text-center">Ativo</th>
                    <th className="px-4 py-2 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody>{filtered.map(renderRow)}</tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden">{filtered.map(renderMobileCard)}</div>
        </>
      )}

      {/* Create dialog */}
      <CreateUsuarioDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        submitting={submitting}
        labelCls={labelCls}
        inputCls={inputCls}
      />

      {/* Edit dialog */}
      {editTarget && (
        <EditUsuarioDialog
          target={editTarget}
          onOpenChange={(o) => !o && setEditTarget(null)}
          onSubmit={(data) => handleEdit(editTarget, data)}
          submitting={editSubmitting}
          labelCls={labelCls}
          inputCls={inputCls}
        />
      )}

      {/* Permissoes dialog */}
      {permissoesTarget && (
        <PermissoesDialog
          user={permissoesTarget}
          open={!!permissoesTarget}
          onOpenChange={(o) => !o && setPermissoesTarget(null)}
          onSaved={() => refetch()}
        />
      )}

      {/* Delete confirmation */}
      <DeleteUsuarioDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
      />
    </div>
  )
}

/* ============================ create dialog ============================ */

interface CreateUsuarioDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (data: {
    name: string
    email: string
    password: string
    role: UsuarioRole
    filial: UsuarioFilial[]
    ativo: boolean
  }) => Promise<void>
  submitting: boolean
  labelCls: string
  inputCls: string
}

function CreateUsuarioDialog({
  open,
  onOpenChange,
  onSubmit,
  submitting,
  labelCls,
  inputCls,
}: CreateUsuarioDialogProps) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UsuarioRole>('Estoque')
  const [filiais, setFiliais] = useState<UsuarioFilial[]>([])
  const [ativo, setAtivo] = useState(true)

  useEffect(() => {
    if (open) {
      setName('')
      setEmail('')
      setPassword('')
      setRole('Estoque')
      setFiliais([])
      setAtivo(true)
    }
  }, [open])

  const toggleFilial = (f: UsuarioFilial) => {
    setFiliais((prev) => (prev.includes(f) ? prev.filter((item) => item !== f) : [...prev, f]))
  }

  const canSubmit = name.trim() !== '' && email.trim() !== '' && password.length >= 8 && !submitting

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !canSubmit) return
    await onSubmit({
      name: name.trim(),
      email: email.trim(),
      password,
      role,
      filial: filiais,
      ativo,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border">
        <DialogHeader className="pb-2 border-b border-border">
          <DialogTitle className="text-[1.125rem] font-bold text-foreground">
            Novo Usuário
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Preencha as informações para criar um novo usuário
          </DialogDescription>
        </DialogHeader>
        {submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[hsl(152_62%_38%)]" />
            <p className="text-sm text-muted-foreground">Criando usuário...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-4">
            <div className="space-y-1">
              <Label htmlFor="u-name" className={labelCls}>
                Nome
              </Label>
              <Input
                id="u-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: João Silva"
                required
                disabled={submitting}
                className={inputCls}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="u-email" className={labelCls}>
                E-mail
              </Label>
              <Input
                id="u-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="exemplo@email.com"
                required
                disabled={submitting}
                className={inputCls}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="u-password" className={labelCls}>
                Senha
              </Label>
              <Input
                id="u-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                required
                minLength={8}
                disabled={submitting}
                className={inputCls}
              />
            </div>

            <div className="space-y-1">
              <Label className={labelCls}>Perfil</Label>
              <Select
                value={role || 'Estoque'}
                onValueChange={(v) => setRole(v as UsuarioRole)}
                disabled={submitting}
              >
                <SelectTrigger className={inputCls}>
                  <SelectValue placeholder="Selecione o perfil" />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className={labelCls}>Filial</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg border border-border p-3 bg-muted/20">
                {FILIAL_OPTIONS.map((f) => {
                  const isChecked = filiais.includes(f)
                  return (
                    <label
                      key={f}
                      className="flex items-center space-x-2 text-sm font-medium text-foreground cursor-pointer select-none"
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleFilial(f)}
                        disabled={submitting}
                      />
                      <span className="text-xs leading-tight">{f}</span>
                    </label>
                  )
                })}
              </div>
              <p className="text-[0.7rem] text-muted-foreground">
                Selecione uma ou mais filiais para este usuário
              </p>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <Label htmlFor="u-ativo" className="text-sm font-semibold">
                  Ativo
                </Label>
                <p className="text-[0.7rem] text-muted-foreground">Usuário ativo no sistema</p>
              </div>
              <Switch
                id="u-ativo"
                checked={ativo}
                onCheckedChange={setAtivo}
                disabled={submitting}
                aria-label="Ativo"
                className="data-[state=checked]:bg-[#2e6073]"
              />
            </div>
            <DialogFooter className="pt-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="h-11 rounded-lg border-border flex-1"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit}
                className="h-11 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] flex-1 gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ============================ edit dialog ============================ */

interface EditUsuarioDialogProps {
  target: Usuario
  onOpenChange: (open: boolean) => void
  onSubmit: (data: {
    name: string
    email: string
    password: string
    role: UsuarioRole
    filial: UsuarioFilial[]
    ativo: boolean
  }) => Promise<void>
  submitting: boolean
  labelCls: string
  inputCls: string
}

function normalizeFilialValue(val: unknown): UsuarioFilial | null {
  if (typeof val !== 'string') return null
  const trimmed = val.trim()
  if (trimmed === 'Spazio Santo Disco' || trimmed === 'Spazio') return 'Spazio'
  if (trimmed === 'Santo Disco') return 'Santo Disco'
  if (trimmed === 'BSide') return 'BSide'
  return null
}

function parseFiliaisHelper(raw: unknown): UsuarioFilial[] {
  if (!raw) return []
  try {
    const list: string[] = []
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item) continue
        if (typeof item === 'string') {
          const trimmed = item.trim()
          if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
              const parsed = JSON.parse(trimmed)
              if (Array.isArray(parsed)) {
                for (const sub of parsed) {
                  if (typeof sub === 'string') list.push(sub)
                }
              }
            } catch {
              list.push(trimmed)
            }
          } else {
            list.push(trimmed)
          }
        }
      }
    } else if (typeof raw === 'string') {
      const trimmed = raw.trim()
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
          const parsed = JSON.parse(trimmed)
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (typeof item === 'string') list.push(item)
            }
          }
        } catch {
          list.push(trimmed)
        }
      } else {
        list.push(trimmed)
      }
    }

    const result: UsuarioFilial[] = []
    for (const item of list) {
      const norm = normalizeFilialValue(item)
      if (norm && !result.includes(norm)) {
        result.push(norm)
      }
    }
    return result
  } catch (_) {
    return []
  }
}

function getFiliaisDisplayList(raw: unknown): string[] {
  if (!raw) return []
  try {
    const list: string[] = []
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item) continue
        if (typeof item === 'string') {
          const trimmed = item.trim()
          if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
            try {
              const parsed = JSON.parse(trimmed)
              if (Array.isArray(parsed)) {
                for (const sub of parsed) {
                  if (typeof sub === 'string' && sub.trim()) list.push(sub.trim())
                }
              }
            } catch {
              if (trimmed) list.push(trimmed)
            }
          } else if (trimmed) {
            list.push(trimmed)
          }
        }
      }
    } else if (typeof raw === 'string') {
      const trimmed = raw.trim()
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
          const parsed = JSON.parse(trimmed)
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (typeof item === 'string' && item.trim()) list.push(item.trim())
            }
          }
        } catch {
          if (trimmed) list.push(trimmed)
        }
      } else if (trimmed) {
        list.push(trimmed)
      }
    }
    // Remove duplicados preservando ordem
    return Array.from(new Set(list))
  } catch (_) {
    return []
  }
}

function EditUsuarioDialog({
  target,
  onOpenChange,
  onSubmit,
  submitting,
  labelCls,
  inputCls,
}: EditUsuarioDialogProps) {
  const [name, setName] = useState(() => target?.name || '')
  const [email, setEmail] = useState(() => target?.email || '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UsuarioRole>(() => {
    return target?.role && ROLE_OPTIONS.includes(target.role) ? target.role : 'Estoque'
  })
  const [filiais, setFiliais] = useState<UsuarioFilial[]>(() => parseFiliaisHelper(target?.filial))
  const [ativo, setAtivo] = useState(() =>
    target?.ativo !== undefined ? Boolean(target.ativo) : true,
  )
  const [emailError, setEmailError] = useState<string | null>(null)

  // Atualizar o estado do formulário se o target mudar
  useEffect(() => {
    if (target) {
      setName(target.name || '')
      setEmail(target.email || '')
      setPassword('')
      setRole(target.role && ROLE_OPTIONS.includes(target.role) ? target.role : 'Estoque')
      setAtivo(target.ativo !== undefined ? Boolean(target.ativo) : true)
      setFiliais(parseFiliaisHelper(target.filial))
    }
  }, [target])

  const toggleFilial = (f: UsuarioFilial) => {
    setFiliais((prev) => (prev.includes(f) ? prev.filter((item) => item !== f) : [...prev, f]))
  }

  const canSubmit = name.trim() !== '' && email.trim() !== '' && !submitting

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !canSubmit) return

    const trimmedEmail = email.trim()
    if (!emailRegex.test(trimmedEmail)) {
      setEmailError('Insira um e-mail válido (ex.: usuario@empresa.com).')
      return
    }
    setEmailError(null)

    await onSubmit({
      name: name.trim(),
      email: trimmedEmail,
      password,
      role,
      filial: filiais,
      ativo,
    })
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border">
        <DialogHeader className="pb-2 border-b border-border">
          <DialogTitle className="text-[1.125rem] font-bold text-foreground">
            Editar Usuário
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Atualize as informações do usuário
          </DialogDescription>
        </DialogHeader>
        {submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[hsl(152_62%_38%)]" />
            <p className="text-sm text-muted-foreground">Salvando...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-4">
            <div className="space-y-1">
              <Label htmlFor="e-name" className={labelCls}>
                Nome
              </Label>
              <Input
                id="e-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={submitting}
                className={inputCls}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="e-email" className={labelCls}>
                E-mail
              </Label>
              <Input
                id="e-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (emailError) setEmailError(null)
                }}
                required
                disabled={submitting}
                className={inputCls}
              />
              {emailError && <p className="text-[0.75rem] text-destructive mt-1">{emailError}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="e-password" className={labelCls}>
                Senha
              </Label>
              <Input
                id="e-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Deixe em branco para manter a senha atual"
                disabled={submitting}
                className={inputCls}
              />
              <p className="text-[0.7rem] text-muted-foreground">
                Deixe em branco para manter a senha atual
              </p>
            </div>

            <div className="space-y-1">
              <Label className={labelCls}>Perfil</Label>
              <Select
                value={role}
                onValueChange={(v) => setRole(v as UsuarioRole)}
                disabled={submitting}
              >
                <SelectTrigger className={inputCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className={labelCls}>Filial</Label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg border border-border p-3 bg-muted/20">
                {FILIAL_OPTIONS.map((f) => {
                  const isChecked = filiais.includes(f)
                  return (
                    <label
                      key={f}
                      className="flex items-center space-x-2 text-sm font-medium text-foreground cursor-pointer select-none"
                    >
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleFilial(f)}
                        disabled={submitting}
                      />
                      <span className="text-xs leading-tight">{f}</span>
                    </label>
                  )
                })}
              </div>
              <p className="text-[0.7rem] text-muted-foreground">
                Selecione uma ou mais filiais para este usuário
              </p>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <Label htmlFor="e-ativo" className="text-sm font-semibold">
                  Ativo
                </Label>
                <p className="text-[0.7rem] text-muted-foreground">Usuário ativo no sistema</p>
              </div>
              <Switch
                id="e-ativo"
                checked={ativo}
                onCheckedChange={setAtivo}
                disabled={submitting}
                aria-label="Ativo"
                className="data-[state=checked]:bg-[#2e6073]"
              />
            </div>
            <DialogFooter className="pt-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="h-11 rounded-lg border-border flex-1"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit}
                className="h-11 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] flex-1 gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ============================ delete dialog ============================ */

function DeleteUsuarioDialog({
  open,
  onOpenChange,
  onConfirm,
  loading,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  loading: boolean
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[400px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border text-center">
        <AlertDialogHeader className="items-center text-center">
          <div className="flex justify-center mb-2">
            <Trash2 className="w-10 h-10 text-destructive" />
          </div>
          <AlertDialogTitle className="text-[1.125rem] font-bold text-foreground">
            Excluir usuário?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground mt-2">
            Esta ação não pode ser desfeita. O usuário perderá acesso ao sistema.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex gap-3 mt-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="h-11 rounded-lg border-border flex-1"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="h-11 rounded-lg bg-[hsl(0_84%_60%)] font-semibold text-white hover:bg-[hsl(0_84%_60%_/_0.9)] flex-1 gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Excluindo...
              </>
            ) : (
              <>
                <Check className="w-4 h-4" /> Excluir
              </>
            )}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
