import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  LayoutTemplate,
  Search,
  Plus,
  Copy,
  Trash2,
  AlertTriangle,
  X,
  RefreshCw,
  Loader2,
  ChevronDown,
  ArrowUpRight,
} from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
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
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import { useAuth } from '@/context/AuthContext'
import { fetchFiliais } from '@/services/filiais'
import {
  fetchTemplatesPaginated,
  cloneTemplate,
  deleteTemplate,
  countContagensByTemplate,
  type TemplateWithItemCount,
} from '@/services/templates'
import type { Filial } from '@/types/inventory'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import type { Template } from '@/types/ambientes-templates'

export default function Templates() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user } = useAuth()

  // Filiais state
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [selectedFilialId, setSelectedFilialId] = useState<string>('')
  const [loadingFiliais, setLoadingFiliais] = useState(true)

  // Search & pagination state
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(20)

  // Templates data state
  const [templates, setTemplates] = useState<TemplateWithItemCount[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Clone template modal state
  const [cloneModalOpen, setCloneModalOpen] = useState(false)
  const [templateToClone, setTemplateToClone] = useState<Template | null>(null)
  const [cloneName, setCloneName] = useState('')
  const [cloning, setCloning] = useState(false)

  // Delete template modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [templateToDelete, setTemplateToDelete] = useState<TemplateWithItemCount | null>(null)
  const [contagensCount, setContagensCount] = useState<number | null>(null)
  const [checkingContagens, setCheckingContagens] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Search debounce
  useEffect(() => {
    const handler = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(handler)
  }, [searchInput])

  // Load filiais on mount
  useEffect(() => {
    let mounted = true
    async function loadFiliais() {
      try {
        setLoadingFiliais(true)
        const data = await fetchFiliais()
        if (!mounted) return
        const safeData = Array.isArray(data) ? data : []
        setFiliais(safeData)
        if (safeData.length > 0) {
          setSelectedFilialId(safeData[0].id)
        }
      } catch (err) {
        console.error('[Templates] Erro ao carregar filiais:', err)
        if (mounted) {
          toast({
            title: 'Não foi possível carregar as filiais',
            variant: 'destructive',
          })
        }
      } finally {
        if (mounted) setLoadingFiliais(false)
      }
    }
    loadFiliais()
    return () => {
      mounted = false
    }
  }, [toast])

  // Fetch templates
  const loadData = useCallback(async () => {
    if (!selectedFilialId) {
      setTemplates([])
      setTotalItems(0)
      setTotalPages(1)
      setLoading(false)
      return
    }

    try {
      setLoading(true)
      setError(false)
      const res = await fetchTemplatesPaginated({
        page,
        perPage,
        filialId: selectedFilialId,
        search,
      })
      setTemplates(Array.isArray(res?.items) ? res.items : [])
      setTotalItems(typeof res?.totalItems === 'number' ? res.totalItems : 0)
      setTotalPages(typeof res?.totalPages === 'number' ? res.totalPages : 1)
    } catch (err) {
      console.error('[Templates] Erro ao carregar templates:', err)
      setError(true)
      toast({
        title: 'Não foi possível carregar os templates',
        description: 'Tente novamente clicando no botão abaixo',
        variant: 'destructive',
        action: (
          <Button variant="outline" size="sm" onClick={() => loadData()}>
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, selectedFilialId, search, toast])

  useEffect(() => {
    if (selectedFilialId) {
      loadData()
    }
  }, [loadData, selectedFilialId])

  // Realtime subscriptions com proteção contra falhas
  useRealtime<Template>(
    'templates',
    useCallback(
      (e) => {
        try {
          if (e.action === 'create' || e.action === 'update' || e.action === 'delete') {
            loadData()
          }
        } catch (realtimeErr) {
          console.warn('[Templates] Erro ao processar evento realtime de templates:', realtimeErr)
        }
      },
      [loadData],
    ),
  )

  useRealtime(
    'template_itens',
    useCallback(() => {
      try {
        loadData()
      } catch (realtimeErr) {
        console.warn(
          '[Templates] Erro ao processar evento realtime de template_itens:',
          realtimeErr,
        )
      }
    }, [loadData]),
  )

  // Selected filial display name
  const selectedFilialNome = useMemo(() => {
    return (
      (Array.isArray(filiais) ? filiais : []).find((f) => f && f.id === selectedFilialId)?.nome ||
      ''
    )
  }, [filiais, selectedFilialId])

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  // Open clone dialog
  const handleOpenClone = (tmpl: Template, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation()
      e.preventDefault()
    }
    setTemplateToClone(tmpl)
    const baseName = tmpl.nome || 'Template'
    setCloneName(`${baseName} (cópia)`)
    setCloneModalOpen(true)
  }

  // Open delete dialog and check associated contagens
  const handleOpenDelete = async (tmpl: TemplateWithItemCount, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation()
      e.preventDefault()
    }
    setTemplateToDelete(tmpl)
    setContagensCount(null)
    setDeleteModalOpen(true)
    setCheckingContagens(true)
    try {
      const count = await countContagensByTemplate(tmpl.id)
      setContagensCount(count)
    } catch (err) {
      console.warn('[Templates] Erro ao checar contagens vinculadas:', err)
      setContagensCount(0)
    } finally {
      setCheckingContagens(false)
    }
  }

  // Confirm delete
  const handleConfirmDelete = async () => {
    if (!templateToDelete || deleting) return

    const templateId = templateToDelete.id
    const templateName = templateToDelete.nome || 'Template'

    try {
      setDeleting(true)

      // Atualização otimista
      setTemplates((prev) => prev.filter((t) => t.id !== templateId))
      setTotalItems((prev) => Math.max(0, prev - 1))

      await deleteTemplate(templateId)

      toast({
        title: 'Template excluído',
        description: `O template "${templateName}" foi excluído com sucesso.`,
      })

      setDeleteModalOpen(false)
      setTemplateToDelete(null)
    } catch (err) {
      console.error('[Templates] Erro ao excluir template:', err)
      // Em caso de erro, recarrega para restaurar o estado correto
      loadData()
      const errorMsg =
        err instanceof Error ? err.message : 'Verifique suas permissões ou tente novamente.'
      toast({
        title: 'Não foi possível excluir o template',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  // Confirm clone
  const handleConfirmClone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!templateToClone || !cloneName.trim() || cloneName.trim().length < 2 || cloning) return

    try {
      setCloning(true)
      const cloned = await cloneTemplate(templateToClone.id, cloneName.trim(), user?.id || null)
      toast({
        title: 'Template clonado com sucesso',
      })
      setCloneModalOpen(false)
      navigate(`/templates/${cloned.id}`)
    } catch (err) {
      console.error('[Templates] Erro ao clonar template:', err)
      toast({
        title: 'Não foi possível clonar o template',
        description: 'Tente novamente.',
        variant: 'destructive',
      })
      setCloning(false)
    }
  }

  const isCloneNameValid = cloneName.trim().length >= 2

  /* ============================================================
     GRADE DE CARTOES — interacao modelo 2 (aprovado 20/11/2026)
     Clicar no cartao abre um menu flutuante: Abrir / Duplicar / Excluir.
     O cartao em repouso fica so com nome + quantidade de itens, porque
     todo o resto era eco: Filial repetia o filtro (8/8) e Descricao
     estava vazia em 8/8. O ambiente so aparece quando DIFERE do nome.
     ============================================================ */
  const renderGradeCartoes = () => {
    try {
      const safeTemplates = Array.isArray(templates) ? templates : []
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 p-3">
          {safeTemplates.map((tmpl, idx) => {
            try {
              if (!tmpl || !tmpl.id) return null
              const countVal = Number(tmpl.itemCount)
              const itemCountLabel =
                !isNaN(countVal) && countVal >= 0
                  ? `${countVal} ${countVal === 1 ? 'item' : 'itens'}`
                  : '0 itens'
              const ambienteNome =
                typeof tmpl.expand?.ambienteId?.nome === 'string'
                  ? tmpl.expand.ambienteId.nome.trim()
                  : ''
              // Ambiente so entra quando acrescenta algo: repetir o nome do
              // template seria dizer a mesma palavra duas vezes na mesma linha.
              const ambienteDiferente =
                ambienteNome !== '' &&
                ambienteNome.toLowerCase() !== (tmpl.nome || '').trim().toLowerCase()
              const semAmbiente = ambienteNome === ''

              return (
                <DropdownMenu key={tmpl.id || idx}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="group relative text-left rounded-sm border border-border bg-card px-3 py-2.5 hover:border-foreground hover:bg-[#fbfbfa] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 data-[state=open]:border-foreground data-[state=open]:bg-[#fbfbfa]"
                      aria-label={`Ações do template ${tmpl.nome || ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-foreground truncate">
                          {tmpl.nome || 'Template sem nome'}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[11px] text-muted-foreground">{itemCountLabel}</span>
                        {ambienteDiferente && (
                          <span className="text-[10px] text-muted-foreground border border-border px-1 truncate max-w-[45%]">
                            {ambienteNome}
                          </span>
                        )}
                        {semAmbiente && (
                          <span className="text-[10px] text-[#8a6420] border border-[#e3d2a8] bg-[#fdf8ec] px-1">
                            sem ambiente
                          </span>
                        )}
                      </div>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-48">
                    <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium truncate">
                      {tmpl.nome || 'Template'}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => navigate(`/templates/${tmpl.id}`)}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" /> Abrir template
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => handleOpenClone(tmpl)}
                      className="text-xs gap-2 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Duplicar
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => handleOpenDelete(tmpl)}
                      className="text-xs gap-2 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            } catch (err) {
              console.error('[Templates] Erro ao renderizar card de template:', err)
              return null
            }
          })}
        </div>
      )
    } catch (err) {
      console.error('[Templates] Erro ao renderizar a grade de templates:', err)
      return null
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
              Templates
            </h1>
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-border bg-secondary px-2.5 py-1 text-[0.7rem] font-semibold text-secondary-foreground font-mono tabular-nums">
              {loading ? '…' : `${totalItems} templates`}
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Crie listas de insumos para agilizar suas contagens
          </p>
        </div>
        <Button
          onClick={() => navigate('/templates/new')}
          className="h-8 gap-1.5 rounded-sm text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Novo Template
        </Button>
      </div>

      {/* Toolbar */}
      {/* Barra de filtros — uma linha, controles em 32px (padrao Grafite) */}
      <div className="bg-card flex flex-wrap items-center gap-2 px-3 py-2 rounded-sm border border-border">
        <Select
          value={selectedFilialId}
          onValueChange={(v) => {
            setSelectedFilialId(v)
            setPage(1)
          }}
          disabled={loading || loadingFiliais}
        >
          <SelectTrigger
            className={`h-8 w-[190px] rounded-sm border-border bg-card text-xs ${focusCls}`}
            aria-label="Filtrar por filial"
          >
            <SelectValue placeholder="Selecione a filial" />
          </SelectTrigger>
          <SelectContent>
            {filiais.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar por nome ou descrição…"
            disabled={loading || loadingFiliais}
            aria-label="Buscar por nome ou descrição"
            className={`h-8 rounded-sm border-border pl-8 pr-8 text-xs placeholder:text-muted-foreground ${focusCls}`}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Limpar busca"
              className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-6 w-6 flex items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {error ? (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-border">
          <LayoutTemplate className="w-12 h-12 text-destructive" />
          <h3 className="text-lg font-semibold text-foreground">
            Não foi possível carregar os templates
          </h3>
          <Button
            variant="outline"
            onClick={loadData}
            className="min-h-[44px] border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
          </Button>
        </div>
      ) : loading ? (
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 w-full rounded-md bg-muted/60 animate-pulse" />
          ))}
        </div>
      ) : templates.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-sm border border-border">
          <div className="w-12 h-12 rounded-full border border-border flex items-center justify-center text-muted-foreground">
            <LayoutTemplate className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            {/* A mensagem muda com o motivo do vazio. Antes dizia "Nenhum
                template cadastrado" mesmo com busca ativa que nao achou nada —
                o usuario saia procurando o que nao faltava. */}
            <h3 className="text-base font-semibold text-foreground">
              {search ? 'Nenhum template encontrado' : 'Nenhum template cadastrado'}
            </h3>
            <p className="text-xs text-muted-foreground max-w-[380px]">
              {search
                ? 'Ajuste a busca ou o filtro de filial.'
                : 'Crie templates para agilizar suas contagens.'}
            </p>
          </div>
          {!search && (
            <Button
              onClick={() => navigate('/templates/new')}
              className="h-8 gap-1.5 rounded-sm text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Criar primeiro template
            </Button>
          )}{' '}
        </div>
      ) : (
        <div className="bg-card rounded-sm border border-border overflow-hidden flex flex-col">
          {/* GRADE DE CARTOES (opcao B, aprovada em 20/11/2026).
              Interacao no modelo 2: o cartao abre um menu flutuante com
              Abrir / Duplicar / Excluir.

              Por que a tabela caiu: medido na base, das 4 colunas so DUAS
              carregavam informacao — FILIAL era "Santo Disco" em 8 de 8 (o
              proprio filtro repetido), AMBIENTE era igual ao Nome em 6 de 8,
              e DESCRICAO estava vazia em 8 de 8. As acoes tambem pararam de
              flutuar: existem so dentro do menu, entao o cartao em repouso
              tem um nome e um numero. */}
          {renderGradeCartoes()}

          {/* Rodape no padrao do sistema (PaginadorGrafite) */}
          <PaginadorGrafite
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            shown={templates.length}
            perPage={perPage}
            onPageChange={setPage}
            onPerPageChange={(novo) => {
              setPerPage(novo)
              setPage(1)
            }}
            itemLabel="templates"
            loading={loading}
            idSuffix="templates"
          />
        </div>
      )}

      {/* CLONE MODAL */}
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
                <Label htmlFor="clone-nome" className="text-xs font-semibold text-foreground">
                  Nome do novo template <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="clone-nome"
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  placeholder="Nome do template"
                  disabled={cloning}
                  className={`h-11 min-h-[44px] rounded-lg border-border text-sm ${focusCls}`}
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
                className="h-10 min-h-[44px] border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!isCloneNameValid || cloning}
                className="h-10 min-h-[44px] bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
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

      {/* CONFIRM DELETE MODAL (AlertDialog shadcn) */}
      <AlertDialog
        open={deleteModalOpen}
        onOpenChange={(open) => !deleting && setDeleteModalOpen(open)}
      >
        <AlertDialogContent className="sm:max-w-[460px] bg-card border border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-destructive shrink-0" />
              Excluir template?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground space-y-3 pt-1">
              <p>
                Tem certeza que deseja excluir o template{' '}
                <strong className="text-foreground">
                  &ldquo;{templateToDelete?.nome || 'este template'}&rdquo;
                </strong>
                ?
              </p>
              <div className="rounded-lg bg-muted/60 p-3 text-xs text-foreground space-y-1.5 border border-border/60">
                <p>
                  • Os itens configurados neste template (
                  <span className="font-mono font-medium">
                    {templateToDelete?.itemCount || 0}{' '}
                    {templateToDelete?.itemCount === 1 ? 'item' : 'itens'}
                  </span>
                  ) serão removidos permanentemente.
                </p>
                {checkingContagens ? (
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <Loader2 className="w-3 h-3 animate-spin" /> Verificando contagens vinculadas...
                  </p>
                ) : contagensCount && contagensCount > 0 ? (
                  <div className="flex items-start gap-2 pt-1 text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium">
                        Existe{contagensCount === 1 ? ' ' : 'm '}
                        <span className="font-mono font-semibold">{contagensCount}</span> contagem
                        {contagensCount === 1 ? '' : 'ões'} criada{contagensCount === 1 ? '' : 's'}{' '}
                        a partir deste template.
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Essas contagens NÃO serão alteradas nem perdidas, pois já possuem seus
                        próprios itens gravados.
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    • Nenhuma contagem depende ativamente deste modelo.
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Esta ação não poderá ser desfeita.</p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel
              disabled={deleting}
              className="h-10 min-h-[44px] border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleConfirmDelete()
              }}
              disabled={deleting || checkingContagens}
              className="h-10 min-h-[44px] bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir Template'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
