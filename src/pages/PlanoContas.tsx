import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Search,
  Plus,
  Download,
  FolderTree,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  MoreVertical,
  Pencil,
  Trash2,
  AlertCircle,
  RefreshCw,
  Loader2,
  X,
  AlertTriangle,
  Check,
  ChevronsUpDown,
} from 'lucide-react'
import { usePlanoContas } from '@/hooks/use-plano-contas'
import { useToast } from '@/hooks/use-toast'
import { useIsMobile } from '@/hooks/use-mobile'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import {
  fetchDetalhesParaReativacao,
  fetchCaminhoEContaPai,
  type PlanoContaDetalheReativacao,
} from '@/services/plano-contas-snapshot'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ToastAction } from '@/components/ui/toast'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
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
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import pb from '@/lib/pocketbase/client'
import { planoContasService, enableRecorrencia } from '@/services/plano-contas'
import {
  fetchFaixasGrupos,
  faixaDoGrupo,
  proximoCodigoNaFaixa,
  type FaixaGrupo,
} from '@/services/faixas-codigo'
import {
  toggleHabilitaCompromissosIndividual,
  habilitarCompromissosPorGrupo,
  desabilitarCompromissosPorGrupo,
} from '@/services/compromissos'
import {
  CHAVES_CONTABEIS,
  COMPORTAMENTO_ITEM_OPCOES,
  GALHO_POR_COMPORTAMENTO,
  GALHO_SWITCHES,
  GALHO_TOOLTIP_DESABILITADO,
  campoGovernado,
  type ComportamentoItem,
  type PlanoContaGalho,
  type PlanoContasItem,
  type PlanoContasTreeNode,
  type CreatePlanoContaDTO,
  type UpdatePlanoContaDTO,
} from '@/types/plano-contas'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import {
  sincronizarItemComportamento,
  obterItemVinculadoInfo,
  alinharTipoProdutoParaProducao,
  converterProdutoParaInsumo,
  type ItemVinculadoInfo,
} from '@/services/plano-contas-comportamento'
import { fetchUnidadesMedida } from '@/services/unidades-medida'
import type { UnidadeMedida } from '@/types/cadastros'
import { invalidateModalPlanoContasCache } from '@/lib/cache-invalidations'

/* =========================================================================
   Mapeamento Fixo: chave_contabil -> { natureza, grupo }
   ========================================================================= */
const MAPEAMENTO_CHAVE_CONTABIL: Record<number, { natureza: string; grupo: string }> = {
  1000: { natureza: 'Receita', grupo: 'RECEITAS' },
  1900: { natureza: 'Receita', grupo: 'RECEITAS' },
  2000: { natureza: 'Deducao', grupo: 'DEDUCOES' },
  3000: { natureza: 'Custo Variavel', grupo: 'CMV' },
  4000: { natureza: 'Despesa Fixa', grupo: 'DESPESAS' },
  4900: { natureza: 'Investimento', grupo: 'INVESTIMENTO' },
  5000: { natureza: 'Ativo', grupo: 'ATIVO' },
  6000: { natureza: 'Passivo', grupo: 'PASSIVO' },
  6900: { natureza: 'Despesa', grupo: 'DESPESAS' },
  7000: { natureza: 'Patrimonio Liquido', grupo: 'PATRIMONIO LIQUIDO' },
  9999: { natureza: 'Transitoria', grupo: 'TRANSITORIO' },
}
import { cn } from '@/lib/utils'

/* =========================================================================
   Página Principal: Plano de Contas
   ========================================================================= */

export default function PlanoContas() {
  const { toast } = useToast()
  const isMobile = useIsMobile()
  const {
    items,
    tree,
    loading,
    error,
    refetch,
    searchQuery,
    setSearchQuery,
    selectedChave,
    setSelectedChave,
    autoExpandedKeys,
    createItem,
    updateItem,
    desativarItem,
    reativarItem,
    getActiveChildrenCount,
    getMirrorChildrenCount,
    inactiveItems,
    inactiveLoading,
    inactiveError,
    refetchInactive,
    isAdmin,
  } = usePlanoContas()

  // Estado da seção Contas Inativas (Admin-only)
  const [inactiveExpanded, setInactiveExpanded] = useState(false)
  const [inactiveSearch, setInactiveSearch] = useState('')
  const [reactivatingItem, setReactivatingItem] = useState<PlanoContasItem | null>(null)

  // Controle de nós expandidos (manualmente pelo usuário + auto-expandidos pela busca)
  const [userExpandedKeys, setUserExpandedKeys] = useState<Set<string>>(new Set())

  // Combina expansões manuais com as automáticas de busca
  const effectiveExpandedKeys = useMemo(() => {
    const combined = new Set(userExpandedKeys)
    autoExpandedKeys.forEach((k) => combined.add(k))
    return combined
  }, [userExpandedKeys, autoExpandedKeys])

  const toggleExpand = useCallback((nodeId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    setUserExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      return next
    })
  }, [])

  // Estado de loading do botão Exportar Excel
  const [exporting, setExporting] = useState(false)

  // Modais de criação, edição e desativação
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [selectedParentForCreate, setSelectedParentForCreate] = useState<PlanoContasItem | null>(
    null,
  )
  const [editingNode, setEditingNode] = useState<PlanoContasTreeNode | null>(null)
  const [deactivatingNode, setDeactivatingNode] = useState<PlanoContasTreeNode | null>(null)

  // Expandir / Recolher Tudo
  const handleExpandAll = useCallback(() => {
    const allIds = new Set<string>()
    items.forEach((item) => {
      if (item && item.id) {
        allIds.add(item.id)
      }
    })
    setUserExpandedKeys(allIds)
  }, [items])

  const handleCollapseAll = useCallback(() => {
    setUserExpandedKeys(new Set())
  }, [])

  const handleIncludeSubconta = useCallback((node: PlanoContasTreeNode) => {
    setSelectedParentForCreate(node)
    setCreateModalOpen(true)
  }, [])

  // Mensagem de erro via Toast caso o hook encontre falhas
  useEffect(() => {
    if (error) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar o Plano de Contas. Tente novamente.',
      })
    }
  }, [error, toast])

  /* ----------------------------- Ações CRUD ----------------------------- */

  const handleCreate = async (dto: CreatePlanoContaDTO) => {
    try {
      const created = await createItem(dto)
      invalidateModalPlanoContasCache()

      // Se N4 com comportamento != sem_item, sincronizar item na mesma operação
      const comp = dto.comportamento_item
      if (dto.nivel === 4 && comp && comp !== 'sem_item' && created && created.id) {
        const syncResult = await sincronizarItemComportamento(created, comp)
        if (!syncResult.sucesso) {
          // Toast avisando que a conta foi salva mas o item não pôde ser criado, com ação "Tentar novamente"
          // CORRIGIDO EM 12/11/2026: o toast engolia `motivo_falha`. O servidor
          // sabia exatamente por que o item não nasceu ("O grupo informado não
          // existe no Plano de Contas…") e a tela dizia só "não pôde ser criado",
          // o que não dá o que fazer. A causa agora aparece na descrição.
          toast({
            variant: 'destructive',
            title: 'A conta foi salva, mas o item não pôde ser criado.',
            description: syncResult.motivo_falha,
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => {
                  void (async () => {
                    const retryResult = await sincronizarItemComportamento(created, comp)
                    if (retryResult.sucesso) {
                      toast({
                        title: 'Conta e item criados com sucesso!',
                      })
                      void refetch()
                    } else {
                      toast({
                        variant: 'destructive',
                        title: 'A conta foi salva, mas o item não pôde ser criado.',
                        description: retryResult.motivo_falha,
                      })
                    }
                  })()
                }}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
        } else {
          toast({
            title: 'Conta e item criados com sucesso!',
          })
        }
      } else {
        toast({
          title: 'Conta criada com sucesso',
        })
      }

      if (dto.conta_pai) {
        setUserExpandedKeys((prev) => new Set([...prev, dto.conta_pai!]))
      }
      setCreateModalOpen(false)
      setSelectedParentForCreate(null)
      void refetch()
    } catch (err: unknown) {
      console.error('Erro ao criar conta:', err)
      const rawMsg = getErrorMessage(err)
      const isGeneric =
        !rawMsg ||
        rawMsg === 'An unexpected error occurred.' ||
        rawMsg.toLowerCase().includes('failed to fetch')
      const displayMsg = !isGeneric ? rawMsg : 'Não foi possível criar a conta'

      toast({
        variant: 'destructive',
        title: displayMsg,
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleCreate(dto)
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
      throw err
    }
  }

  const handleUpdate = async (id: string, dto: UpdatePlanoContaDTO) => {
    try {
      const updated = await updateItem(id, dto)
      invalidateModalPlanoContasCache()

      // Feedback customizado caso tenha havido mudança de conta pai
      if (dto.conta_pai && updated) {
        const novoPaiNome = updated.conta_pai_nome || 'novo pai'
        const contaNome = updated.nome || 'Conta'
        toast({
          title: `Conta "${contaNome}" movida para "${novoPaiNome}" com sucesso!`,
        })
      } else {
        const comp = dto.comportamento_item
        if (updated && updated.nivel === 4 && comp) {
          const syncResult = await sincronizarItemComportamento(updated, comp)
          if (!syncResult.sucesso) {
            // CORRIGIDO EM 12/11/2026: aqui o motivo real do servidor era
            // descartado. Caso medido: conta 3014821 Envelope Pequeno — o hook
            // `skus.js` respondia 400 "O grupo informado não existe no Plano de
            // Contas" e o operador só via "não pôde ser processado".
            toast({
              variant: 'destructive',
              title: 'A conta foi salva, mas o item não pôde ser processado.',
              description: syncResult.motivo_falha,
              action: (
                <ToastAction
                  altText="Tentar novamente"
                  onClick={() => {
                    void (async () => {
                      const retryResult = await sincronizarItemComportamento(updated, comp)
                      if (retryResult.sucesso) {
                        const msgSucesso = retryResult.reutilizado
                          ? 'Conta e item atualizados com sucesso (item reutilizado)!'
                          : 'Conta e item atualizados com sucesso!'
                        toast({
                          title: msgSucesso,
                        })
                        void refetch()
                      } else {
                        toast({
                          variant: 'destructive',
                          title: 'A conta foi salva, mas o item não pôde ser processado.',
                          description: retryResult.motivo_falha,
                        })
                      }
                    })()
                  }}
                >
                  Tentar novamente
                </ToastAction>
              ),
            })
          } else {
            if (comp === 'sem_item') {
              toast({
                title: 'Conta atualizada com sucesso!',
              })
            } else if (syncResult.reutilizado) {
              toast({
                title: 'Conta atualizada e item reutilizado com sucesso!',
              })
            } else {
              toast({
                title: 'Conta e item criados com sucesso!',
              })
            }
          }
        } else {
          toast({
            title: 'Conta atualizada com sucesso',
          })
        }
      }

      setEditingNode(null)
      void refetch()
    } catch (err: unknown) {
      console.error('Erro ao atualizar conta:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível salvar a conta',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleUpdate(id, dto)
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
      throw err
    }
  }

  const handleDesativar = async () => {
    if (!deactivatingNode) return
    try {
      await desativarItem(deactivatingNode.id)
      invalidateModalPlanoContasCache()
      toast({
        title: 'Conta desativada com sucesso',
      })
      setDeactivatingNode(null)
      void refetch()
      if (isAdmin) {
        void refetchInactive()
      }
    } catch (err: unknown) {
      console.error('Erro ao desativar conta:', err)
      const msg = extrairMensagemErro(err)
      toast({
        variant: 'destructive',
        title: msg || 'Não foi possível desativar a conta. Tente novamente.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleDesativar()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }

  const handleReactivateAction = async (targetId: string) => {
    try {
      await reativarItem(targetId)
      invalidateModalPlanoContasCache()
      toast({
        title: 'Conta reativada com sucesso',
      })
      setReactivatingItem(null)
      void refetch()
      if (isAdmin) {
        void refetchInactive()
      }
    } catch (err: unknown) {
      console.error('Erro ao reativar conta:', err)
      const msg = extrairMensagemErro(err)
      toast({
        variant: 'destructive',
        title: msg || 'Não foi possível reativar a conta. Tente novamente.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleReactivateAction(targetId)
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
      throw err
    }
  }

  /* ----------------------------- Renderização de Estados UX ----------------------------- */

  const renderToolbar = () => (
    <div className="bg-card border-b border-border p-4 md:px-5 md:py-4 sticky top-0 z-10">
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        {/* Search input: altura 40px, border-radius 8px, border 1px solid --border, background --background */}
        <div className="relative w-full md:flex-1">
          <Search
            className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por código ou nome..."
            disabled={loading}
            aria-label="Buscar conta por código ou nome"
            className="h-8 pl-[38px] pr-9 rounded-sm bg-background text-xs placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded-full hover:bg-muted/30 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Linha 2 em mobile: Filter dropdown + Controles Globais + Botão "Nova Conta" */}
        <div className="flex items-center gap-3 w-full md:w-auto flex-wrap">
          {/* Filter dropdown: mesma altura e borda do search, width auto (min 200px) */}
          <div className="flex-1 md:flex-initial md:min-w-[200px]">
            <Select
              value={selectedChave || 'all'}
              onValueChange={(val) => setSelectedChave(val || 'all')}
              disabled={loading}
            >
              <SelectTrigger
                aria-label="Filtrar por chave contábil"
                className="h-8 rounded-sm border border-border bg-background text-xs focus:ring-1 focus:ring-ring w-full"
              >
                <SelectValue placeholder="Filtrar por chave..." />
              </SelectTrigger>
              <SelectContent className="max-h-[300px]">
                <SelectItem value="all">Todas as chaves</SelectItem>
                {CHAVES_CONTABEIS.map((opt) => (
                  <SelectItem key={opt.chave} value={String(opt.chave)}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Controles Globais: Expandir Tudo / Recolher Tudo */}
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExpandAll}
              disabled={loading}
              aria-label="Expandir Tudo"
              className="h-8 px-2.5 text-xs font-medium border-border gap-1.5 shrink-0"
            >
              <ChevronsDown className="w-4 h-4 text-muted-foreground" />
              Expandir Tudo
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCollapseAll}
              disabled={loading}
              aria-label="Recolher Tudo"
              className="h-8 px-2.5 text-xs font-medium border-border gap-1.5 shrink-0"
            >
              <ChevronsUp className="w-4 h-4 text-muted-foreground" />
              Recolher Tudo
            </Button>
          </div>

          {/* Botão "Nova Conta" (Apenas Admin) */}
          {isAdmin && (
            <Button
              onClick={() => {
                setSelectedParentForCreate(null)
                setCreateModalOpen(true)
              }}
              disabled={loading}
              className="h-8 px-4 rounded-sm bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 active:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed gap-2 shrink-0 flex items-center justify-center transition-opacity"
            >
              {loading ? (
                <Loader2 className="w-[18px] h-[18px] animate-spin" />
              ) : (
                <Plus className="w-[18px] h-[18px]" />
              )}
              Nova Conta
            </Button>
          )}

          {/* Botão "Exportar Excel" */}
          <Button
            variant="outline"
            size="sm"
            aria-label="Exportar Plano de Contas em CSV"
            disabled={exporting || loading}
            onClick={() => {
              setExporting(true)
              const pbUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
              const exportUrl = pbUrl
                ? `${pbUrl}/backend/v1/export-plano-contas`
                : '/backend/v1/export-plano-contas'
              window.location.href = exportUrl
              setTimeout(() => {
                setExporting(false)
              }, 100)
            }}
            className="h-8 px-2.5 text-xs font-medium border-border gap-2 shrink-0"
          >
            {exporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Exportar Excel
          </Button>
        </div>
      </div>
    </div>
  )

  const renderLoadingSkeletons = () => (
    <div className="bg-card border border-border rounded-xl overflow-hidden divide-y divide-border/30">
      {/* 5 linhas: 1 N1 (52px), 2 N2 (44px), 2 N3 (40px) */}
      {/* Linha 1 - N1: 52px */}
      <div className="h-[52px] px-4 flex items-center gap-3 border-l-4 border-l-[#D4A017] dark:border-l-[#C9A227] bg-[#FEF9E7]/50 dark:bg-[#3A3520]/50 animate-[pulse_1.5s_ease-in-out_infinite_alternate]">
        <div className="w-5 h-5 bg-muted/30 rounded shrink-0" />
        <div className="w-8 h-5 bg-[#D4A017]/30 rounded-full shrink-0" />
        <div className="w-16 h-4 bg-muted/40 rounded shrink-0" />
        <div className="w-48 h-4 bg-muted/40 rounded" />
      </div>

      {/* Linha 2 - N2: 44px, indentação N2 (32px / mobile 20px) */}
      <div className="h-[44px] px-4 flex items-center gap-3 pl-[32px] md:pl-[48px] border-l-[3px] border-l-[#6B7280] dark:border-l-[#9CA3AF] animate-[pulse_1.5s_ease-in-out_infinite_alternate]">
        <div className="w-4 h-4 bg-muted/30 rounded shrink-0" />
        <div className="w-8 h-4 bg-[#6B7280]/30 rounded-full shrink-0" />
        <div className="w-20 h-3.5 bg-muted/40 rounded shrink-0" />
        <div className="w-36 h-3.5 bg-muted/40 rounded" />
      </div>

      {/* Linha 3 - N2: 44px, indentação N2 */}
      <div className="h-[44px] px-4 flex items-center gap-3 pl-[32px] md:pl-[48px] border-l-[3px] border-l-[#6B7280] dark:border-l-[#9CA3AF] animate-[pulse_1.5s_ease-in-out_infinite_alternate]">
        <div className="w-4 h-4 bg-muted/30 rounded shrink-0" />
        <div className="w-8 h-4 bg-[#6B7280]/30 rounded-full shrink-0" />
        <div className="w-20 h-3.5 bg-muted/40 rounded shrink-0" />
        <div className="w-40 h-3.5 bg-muted/40 rounded" />
      </div>

      {/* Linha 4 - N3: 40px, indentação N3 (64px / mobile 40px) */}
      <div className="h-[40px] px-4 flex items-center gap-3 pl-[48px] md:pl-[80px] border-l-2 border-l-[#E5E7EB] dark:border-l-[#374151] animate-[pulse_1.5s_ease-in-out_infinite_alternate]">
        <div className="w-8 h-3.5 bg-muted/30 rounded-full shrink-0" />
        <div className="w-16 h-3 bg-muted/40 rounded shrink-0" />
        <div className="w-32 h-3 bg-muted/40 rounded" />
      </div>

      {/* Linha 5 - N3: 40px, indentação N3 */}
      <div className="h-[40px] px-4 flex items-center gap-3 pl-[48px] md:pl-[80px] border-l-2 border-l-[#E5E7EB] dark:border-l-[#374151] animate-[pulse_1.5s_ease-in-out_infinite_alternate]">
        <div className="w-8 h-3.5 bg-muted/30 rounded-full shrink-0" />
        <div className="w-16 h-3 bg-muted/40 rounded shrink-0" />
        <div className="w-28 h-3 bg-muted/40 rounded" />
      </div>
    </div>
  )

  const renderEmptyState = () => {
    const isFiltered = searchQuery.trim() !== '' || selectedChave !== 'all'
    if (isFiltered) {
      return (
        <div className="bg-card border border-border rounded-xl p-12 text-center flex flex-col items-center justify-center">
          <FolderTree className="w-12 h-12 text-muted-foreground/50" />
          <h3 className="text-base font-semibold text-foreground mt-3">Nenhuma conta encontrada</h3>
          <p className="text-sm text-muted-foreground max-w-[320px] text-center mt-2">
            Nenhuma conta corresponde aos filtros aplicados. Tente ajustar os termos de busca ou a
            chave contábil.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setSearchQuery('')
              setSelectedChave('all')
            }}
            className="mt-6 h-8 px-3 rounded-sm border border-border text-xs font-medium hover:bg-muted/30"
          >
            Limpar filtros
          </Button>
        </div>
      )
    }

    return (
      <div className="bg-card border border-border rounded-xl p-12 text-center flex flex-col items-center justify-center">
        <FolderTree className="w-12 h-12 text-muted-foreground/50" />
        <h3 className="text-base font-semibold text-foreground mt-3">Nenhuma conta cadastrada</h3>
        <p className="text-sm text-muted-foreground max-w-[320px] text-center mt-2">
          Comece criando a primeira conta do seu Plano de Contas.
        </p>
        {isAdmin && (
          <Button
            onClick={() => {
              setSelectedParentForCreate(null)
              setCreateModalOpen(true)
            }}
            className="h-8 px-3 rounded-sm bg-primary text-primary-foreground font-semibold text-xs hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed gap-1.5 flex items-center justify-center mt-6"
          >
            <Plus className="w-[18px] h-[18px]" />
            Nova Conta
          </Button>
        )}
      </div>
    )
  }

  const renderErrorState = () => (
    <div className="bg-card border border-destructive/20 rounded-xl p-12 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center text-destructive">
        <AlertCircle className="w-6 h-6" />
      </div>
      <h3 className="text-base font-semibold text-foreground">
        Não foi possível carregar o Plano de Contas. Tente novamente.
      </h3>
      <p className="text-sm text-muted-foreground max-w-md">
        Ocorreu uma falha ao conectar com o servidor. Verifique sua conexão e tente novamente.
      </p>
      <Button onClick={() => refetch()} variant="outline" className="mt-2 border-border gap-2 h-8">
        <RefreshCw className="w-4 h-4" /> Tentar novamente
      </Button>
    </div>
  )

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <FolderTree className="w-6 h-6 text-primary shrink-0" />
            Plano Gerencial de Contas
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Estrutura hierárquica de contas sintéticas e analíticas
          </p>
        </div>
      </div>

      {/* Container Principal: Toolbar + Árvore */}
      <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
        {/* Toolbar Superior */}
        {renderToolbar()}

        {/* Área da Árvore com Scrollbar customizada */}
        <div className="max-h-[calc(100vh-140px)] overflow-y-auto plano-contas-tree-scroll">
          {loading ? (
            renderLoadingSkeletons()
          ) : error ? (
            renderErrorState()
          ) : !Array.isArray(tree) || tree.length === 0 ? (
            renderEmptyState()
          ) : (
            <div>
              {tree
                .filter((n1): n1 is PlanoContasTreeNode => Boolean(n1 && n1.id))
                .map((n1) => (
                  <TreeNodeRow
                    key={n1.id}
                    node={n1}
                    expandedKeys={effectiveExpandedKeys}
                    onToggleExpand={toggleExpand}
                    onSelectNode={(node) => {
                      if (isAdmin) setEditingNode(node)
                    }}
                    onOpenDeactivate={(node) => setDeactivatingNode(node)}
                    onIncludeSubconta={handleIncludeSubconta}
                    isAdmin={isAdmin}
                    activeNodeId={editingNode?.id}
                  />
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Criação (Nova Conta) */}
      {createModalOpen && (
        <CreateContaModal
          open={createModalOpen}
          onOpenChange={(open) => {
            setCreateModalOpen(open)
            if (!open) {
              setSelectedParentForCreate(null)
            }
          }}
          existingItems={items}
          onSubmit={handleCreate}
          initialParent={selectedParentForCreate}
        />
      )}

      {/* Modal de Edição */}
      {editingNode && (
        <EditContaModal
          node={editingNode}
          open={!!editingNode}
          onOpenChange={(open) => {
            if (!open) setEditingNode(null)
          }}
          onSubmit={handleUpdate}
          onSaved={async () => {
            await refetch()
            invalidateModalPlanoContasCache()
          }}
          isAdmin={isAdmin}
        />
      )}

      {/* Diálogo de Confirmação de Desativação */}
      {deactivatingNode && (
        <DeactivateConfirmDialog
          node={deactivatingNode}
          open={!!deactivatingNode}
          onOpenChange={(open) => {
            if (!open) setDeactivatingNode(null)
          }}
          onConfirm={handleDesativar}
          activeChildrenCount={getActiveChildrenCount(deactivatingNode.id, deactivatingNode.nivel)}
          mirrorChildrenCount={getMirrorChildrenCount(deactivatingNode.id, deactivatingNode.nivel)}
        />
      )}

      {/* Seção Admin-only: Contas Inativas */}
      {isAdmin && (
        <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
          {/* Header colapsável */}
          <button
            type="button"
            onClick={() => setInactiveExpanded((prev) => !prev)}
            aria-expanded={inactiveExpanded}
            className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-muted/20 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
          >
            <div className="flex items-center gap-2.5">
              <ChevronRight
                className={cn(
                  'w-5 h-5 text-muted-foreground transition-transform duration-200',
                  inactiveExpanded && 'rotate-90',
                )}
              />
              <span className="font-semibold text-base text-foreground">Contas inativas</span>
              {!inactiveLoading && (
                <span className="text-xs bg-muted text-muted-foreground px-2 py-0.5 rounded-full font-medium">
                  {inactiveItems.length}
                </span>
              )}
            </div>
            <span className="text-xs text-muted-foreground hidden sm:inline">
              {inactiveExpanded ? 'Recolher seção' : 'Clique para expandir'}
            </span>
          </button>

          {/* Conteúdo expandido */}
          {inactiveExpanded && (
            <div className="border-t border-border p-4 md:p-5 space-y-4 animate-in fade-in-0 duration-200">
              {/* Barra de busca das inativas */}
              <div className="relative w-full max-w-md">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  value={inactiveSearch}
                  onChange={(e) => setInactiveSearch(e.target.value)}
                  placeholder="Filtrar contas inativas por código ou nome..."
                  disabled={inactiveLoading}
                  aria-label="Filtrar contas inativas por código ou nome"
                  className="h-9 pl-9 pr-8 text-xs md:text-sm rounded-lg border border-border bg-background"
                />
                {inactiveSearch && (
                  <button
                    type="button"
                    onClick={() => setInactiveSearch('')}
                    aria-label="Limpar busca de contas inativas"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded-full"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 4 Estados UX: Loading, Error, Empty, Success/Lista */}
              {inactiveLoading ? (
                /* 1. LOADING: subtle skeleton / spinner */
                <div className="space-y-2 py-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Carregando contas inativas...</span>
                  </div>
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 bg-muted/30 rounded-lg animate-[pulse_1.5s_ease-in-out_infinite_alternate]"
                    />
                  ))}
                </div>
              ) : inactiveError ? (
                /* 3. ERROR: mensagem amigável com ação de tentar novamente */
                <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-destructive">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-medium">
                      Não foi possível carregar as contas inativas. Tente novamente.
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void refetchInactive()}
                    className="border-destructive/30 text-destructive hover:bg-destructive/10 h-8 text-xs shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Tentar novamente
                  </Button>
                </div>
              ) : !Array.isArray(inactiveItems) || inactiveItems.length === 0 ? (
                /* 2. EMPTY geral */
                <div className="py-8 text-center text-sm text-muted-foreground">
                  Nenhuma conta inativa.
                </div>
              ) : (
                (() => {
                  const term = (inactiveSearch || '').trim().toLowerCase()
                  const safeInactives = inactiveItems.filter((it): it is PlanoContasItem =>
                    Boolean(it && it.id),
                  )
                  const filteredInactives = safeInactives.filter((it) => {
                    if (!term) return true
                    const matchNome = (it?.nome || '').toLowerCase().includes(term)
                    const matchCodigo = String(it?.codigo ?? '').includes(term)
                    return matchNome || matchCodigo
                  })

                  if (filteredInactives.length === 0) {
                    return (
                      <div className="py-6 text-center text-sm text-muted-foreground">
                        Nenhuma conta inativa corresponde à busca.
                      </div>
                    )
                  }

                  return (
                    <div className="divide-y divide-border/40 border border-border/50 rounded-lg overflow-hidden bg-background">
                      {filteredInactives.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 sm:px-4 flex items-center justify-between gap-3 hover:bg-muted/20 transition-colors"
                        >
                          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
                            <span className="inline-flex items-center justify-center bg-muted text-muted-foreground text-[0.6875rem] font-semibold px-2 py-[2px] rounded-full shrink-0">
                              N{item.nivel ?? 0}
                            </span>
                            <span className="font-mono text-xs md:text-sm text-muted-foreground shrink-0">
                              {item.codigo ?? 0} —
                            </span>
                            <span className="font-medium text-xs md:text-sm text-foreground truncate">
                              {item.nome || 'Conta sem nome'}
                            </span>
                            {item.origem_tipo &&
                              (item.origem_tipo === 'produto' || item.origem_tipo === 'insumo') && (
                                <span className="text-[0.6875rem] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded capitalize">
                                  espelho ({item.origem_tipo})
                                </span>
                              )}
                            {item.natureza && (
                              <span className="text-[0.6875rem] text-muted-foreground bg-muted/20 px-2 py-0.5 rounded">
                                {item.natureza}
                              </span>
                            )}
                          </div>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setReactivatingItem(item)}
                            disabled={inactiveLoading}
                            className="h-8 px-3 text-xs font-semibold text-primary border-primary/30 hover:bg-primary/10 gap-1.5 shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Reativar
                          </Button>
                        </div>
                      ))}
                    </div>
                  )
                })()
              )}
            </div>
          )}
        </div>
      )}

      {/* Diálogo de Confirmação: Reativação de Conta */}
      {reactivatingItem && (
        <ReactivateConfirmDialog
          item={reactivatingItem}
          open={!!reactivatingItem}
          onOpenChange={(open) => !open && setReactivatingItem(null)}
          onConfirm={() => handleReactivateAction(reactivatingItem.id)}
        />
      )}

      {/* Estilos Scoped para Scrollbar */}
      <style>{`
        .plano-contas-tree-scroll::-webkit-scrollbar {
          width: 8px;
        }
        .plano-contas-tree-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .plano-contas-tree-scroll::-webkit-scrollbar-thumb {
          background: hsl(var(--border));
          border-radius: 4px;
        }
        .plano-contas-tree-scroll::-webkit-scrollbar-thumb:hover {
          background: hsl(var(--muted-foreground) / 0.5);
        }
      `}</style>
    </div>
  )
}

/* =========================================================================
   Componente: Linha do Nó da Árvore Recursiva
   ========================================================================= */

interface TreeNodeRowProps {
  node: PlanoContasTreeNode
  expandedKeys: Set<string>
  onToggleExpand: (nodeId: string, e?: React.MouseEvent) => void
  onSelectNode: (node: PlanoContasTreeNode) => void
  onOpenDeactivate: (node: PlanoContasTreeNode) => void
  onIncludeSubconta: (node: PlanoContasTreeNode) => void

  isAdmin: boolean
  activeNodeId?: string
}

function TreeNodeRow({
  node,
  expandedKeys,
  onToggleExpand,
  onSelectNode,
  onOpenDeactivate,
  onIncludeSubconta,
  isAdmin,
  activeNodeId,
}: TreeNodeRowProps) {
  const isExpanded = expandedKeys.has(node.id)
  const hasChildren = Boolean(node.children && node.children.length > 0)
  const isSelected = activeNodeId === node.id

  const nivelNum = Number(node?.nivel ?? 0)
  const isNivel1 = nivelNum === 1
  const isNivel2 = nivelNum === 2
  const isNivel3 = nivelNum === 3
  const isNivel4 = nivelNum === 4

  /*
    SISTEMA DE CORES POR NÍVEL — TOM SOBRE TOM (aprovado 20/11/2026)

    Contexto medido antes desta mudanca: das 978 contas, N1=11 · N2=36 ·
    N3=121 · N4=810. N3 e N4 tinham a MESMA altura (49px) e o mesmo fundo
    branco, e a barra do N3 (#E5E7EB sobre branco) praticamente nao aparecia.
    A unica pista de nivel era o padding: o olho tinha de contar pixel.

    A regra agora e uma ESCADA: cada nivel desce um degrau de cor, altura e peso.

    Nível 1 — o destaque (mantido):
      - Background: #FEF9E7 (light) / #3A3520 (dark)
      - Borda esquerda: 4px #D4A017 (light) / #C9A227 (dark)
      - Altura: 38px (mobile 34px)
      - Hover: #FEF3C7 / #4A4020
    Nível 2 — TOM SOBRE TOM do N1:
      - Background: #FCFAF3 (um degrau mais claro que o N1, mesma familia quente)
      - Borda esquerda: 3px #D8C48B (dourado claro, nao cinza)
      - Altura: 32px (mobile 30px)
      - Hover: #FDF6E3
      - Efeito: o par N1/N2 le como um bloco so, com o pai em destaque.
    Nível 3 — familia quente, sem fundo:
      - Background: transparente (fundo so no par N1/N2, senao vira bege)
      - Borda esquerda: 2px #E8E2CF (bege)
      - Altura: 30px (mobile 28px)
    Nível 4 — folha:
      - Background: transparente
      - Borda esquerda: NENHUMA (transparente) — a indentacao ja diz que e folha
      - Altura: 30px (mobile 28px)

    Indentacao: N1 16px · N2 32px · N3 64px · N4 96px (clamp no mobile).
  */

  const rowStyles = useMemo(() => {
    if (isNivel1) {
      return {
        container: cn(
          'min-h-[34px] md:min-h-[38px] px-4 py-2 border-b border-border flex items-center gap-2 md:gap-3 transition-[background-color] duration-150 ease-out select-none',
          isSelected
            ? 'bg-[#FEF3C7] dark:bg-[#4A4020] border-l-2 border-l-primary shadow-[inset_2px_0_0_hsl(var(--primary))]'
            : 'bg-[#FEF9E7] dark:bg-[#3A3520] border-l-4 border-l-[#D4A017] dark:border-l-[#C9A227] hover:bg-[#FEF3C7] dark:hover:bg-[#4A4020]',
          isAdmin ? 'cursor-pointer' : 'cursor-default',
        ),
        paddingLeft: undefined,
      }
    }

    /* N2 — TOM SOBRE TOM do N1 (aprovado 20/11). O N2 herda a familia da cor
       do pai, um degrau mais claro (#FCFAF3 sobre o #FEF9E7 do N1), e troca a
       barra cinza por dourado claro. Assim o par N1/N2 le como um bloco so, com
       o pai em destaque — em vez de dois niveis com o mesmo peso visual. */
    if (isNivel2) {
      return {
        container: cn(
          'min-h-[30px] md:min-h-[32px] px-3 py-0.5 border-b border-border/50 flex items-center gap-2 md:gap-3 transition-[background-color] duration-150 ease-out select-none',
          isSelected
            ? 'bg-accent border-l-2 border-l-primary shadow-[inset_2px_0_0_hsl(var(--primary))]'
            : 'bg-[#FCFAF3] dark:bg-[#423C26]/60 border-l-[3px] border-l-[#D8C48B] dark:border-l-[#9CA3AF] hover:bg-[#FDF6E3] dark:hover:bg-muted/30',
          isAdmin ? 'cursor-pointer' : 'cursor-default',
        ),
        paddingLeft: 'var(--indent-n2, 32px)',
      }
    }

    /* N3 — continua na familia quente, um degrau abaixo: barra bege fina e
       SEM fundo (o fundo fica so no par N1/N2, senao tudo vira bege). */
    if (isNivel3) {
      return {
        container: cn(
          'min-h-[26px] md:min-h-[28px] px-4 py-0.5 border-b border-border/30 flex items-center gap-2 md:gap-3 transition-[background-color] duration-150 ease-out select-none',
          isSelected
            ? 'bg-accent border-l-2 border-l-primary shadow-[inset_2px_0_0_hsl(var(--primary))]'
            : 'bg-transparent border-l-2 border-l-[#E8E2CF] dark:border-l-[#374151] hover:bg-accent/70 dark:hover:bg-muted/30',
          isAdmin ? 'cursor-pointer' : 'cursor-default',
        ),
        paddingLeft: 'var(--indent-n3, 64px)',
      }
    }

    // Nível 4 — folha: sem barra lateral, sem fundo. A indentacao basta.
    return {
      container: cn(
        'min-h-[24px] md:min-h-[26px] px-4 py-0.5 border-b border-border/30 flex items-center gap-2 md:gap-3 transition-[background-color] duration-150 ease-out select-none',
        isSelected
          ? 'bg-accent border-l-2 border-l-primary shadow-[inset_2px_0_0_hsl(var(--primary))]'
          : 'bg-transparent border-l-2 border-l-transparent hover:bg-accent/70 dark:hover:bg-muted/30',
        isAdmin ? 'cursor-pointer' : 'cursor-default',
      ),
      paddingLeft: 'var(--indent-n4, 96px)',
    }
  }, [isNivel1, isNivel2, isNivel3, isSelected, isAdmin])

  return (
    <div className="w-full">
      <div
        onClick={() => {
          if (isAdmin) {
            onSelectNode(node)
          }
        }}
        className={rowStyles.container}
        style={
          isNivel2
            ? ({
                paddingLeft: 'clamp(20px, 4vw, 32px)',
              } as React.CSSProperties)
            : isNivel3
              ? ({
                  paddingLeft: 'clamp(40px, 8vw, 64px)',
                } as React.CSSProperties)
              : isNivel4
                ? ({
                    paddingLeft: 'clamp(60px, 12vw, 96px)',
                  } as React.CSSProperties)
                : undefined
        }
      >
        {/* Chevron ou Espaçador */}
        {isNivel1 ? (
          <button
            type="button"
            onClick={(e) => onToggleExpand(node.id, e)}
            aria-label={isExpanded ? 'Recolher nível 1' : 'Expandir nível 1'}
            className="w-5 h-5 flex items-center justify-center shrink-0 focus-visible:outline-none"
          >
            <ChevronRight
              className={cn(
                'w-4 h-4 text-primary transition-transform duration-200 ease-in-out',
                isExpanded && 'rotate-90',
              )}
            />
          </button>
        ) : isNivel2 ? (
          <button
            type="button"
            onClick={(e) => onToggleExpand(node.id, e)}
            aria-label={isExpanded ? 'Recolher nível 2' : 'Expandir nível 2'}
            className="w-4 h-4 flex items-center justify-center shrink-0 focus-visible:outline-none"
          >
            <ChevronRight
              className={cn(
                'w-4 h-4 text-muted-foreground transition-transform duration-200 ease-in-out',
                isExpanded && 'rotate-90',
              )}
            />
          </button>
        ) : isNivel3 && hasChildren ? (
          <button
            type="button"
            onClick={(e) => onToggleExpand(node.id, e)}
            aria-label={isExpanded ? 'Recolher nível 3' : 'Expandir nível 3'}
            className="w-4 h-4 flex items-center justify-center shrink-0 focus-visible:outline-none"
          >
            <ChevronRight
              className={cn(
                'w-4 h-4 text-muted-foreground transition-transform duration-200 ease-in-out',
                isExpanded && 'rotate-90',
              )}
            />
          </button>
        ) : null}

        {/* Badge do Nível (Pill) */}
        {isNivel1 && (
          <span className="inline-flex items-center justify-center bg-[#D4A017] text-white text-[0.6875rem] font-bold px-2 py-[2px] rounded-full shrink-0">
            N1
          </span>
        )}
        {/* Badges: o N2 acompanha a familia quente do N1 (tom sobre tom);
            N3 fica bege claro e N4 quase neutro — a pilula tambem conta o
            nivel, entao ela nao pode ser identica entre N3 e N4. */}
        {isNivel2 && (
          <span className="inline-flex items-center justify-center bg-[#D8C48B] text-[#3F3517] text-[0.6875rem] font-semibold px-2 py-[2px] rounded-full shrink-0">
            N2
          </span>
        )}
        {isNivel3 && (
          <span className="inline-flex items-center justify-center bg-[#EFE9D8] text-[#5A5233] dark:bg-[#374151] dark:text-[#D1D5DB] text-[0.6875rem] font-medium px-2 py-[2px] rounded-full shrink-0">
            N3
          </span>
        )}
        {isNivel4 && (
          <span className="inline-flex items-center justify-center bg-muted text-muted-foreground text-[0.625rem] font-normal px-1.5 py-[1px] rounded-full shrink-0">
            N4
          </span>
        )}

        {/* Conteúdo Central */}
        <div className="flex-1 min-w-0 flex items-center flex-wrap gap-x-2 gap-y-0.5">
          {/* Nível 1: Texto (nome) font-weight 700, font-size 1rem (0.9375rem mobile), cor --foreground; chave_contabil + chave_nome font-weight 600, 0.875rem, cor --muted-foreground */}
          {isNivel1 && (
            <>
              <span className="font-bold text-xs text-foreground truncate">{node.nome}</span>
              <span className="font-semibold text-[0.6875rem] text-muted-foreground truncate">
                ({node.chave_contabil} — {node.chave_nome})
              </span>
            </>
          )}

          {/* Nível 2: codigo ANTES do nome com traço; nome font-weight 600, 0.9375rem; tag natureza DEPOIS */}
          {isNivel2 && (
            <>
              <span className="font-medium text-[0.6875rem] md:text-[0.75rem] text-muted-foreground font-mono shrink-0">
                {node.codigo} —
              </span>
              <span className="font-semibold text-xs text-foreground truncate">{node.nome}</span>
              {node.natureza && (
                <span className="text-[0.6875rem] text-muted-foreground bg-muted/15 px-2 py-[2px] rounded ml-2 shrink-0">
                  {node.natureza}
                </span>
              )}
            </>
          )}

          {/* Nível 3: codigo ANTES; nome font-weight 500, 0.875rem; tag natureza DEPOIS */}
          {isNivel3 && (
            <>
              <span className="font-normal text-[0.6875rem] md:text-[0.75rem] text-muted-foreground font-mono shrink-0">
                {node.codigo} —
              </span>
              <span className="font-medium text-xs text-foreground truncate">{node.nome}</span>
              {node.natureza && (
                <span className="text-[0.6875rem] text-muted-foreground bg-muted/15 px-2 py-[2px] rounded ml-2 shrink-0">
                  {node.natureza}
                </span>
              )}
            </>
          )}

          {/* Nivel 4: folha. Antes era identico ao N3 (mesmo peso 500, mesmo
              tamanho) — com 810 linhas N4 na base, os dois niveis se confundiam.
              Agora o N4 e mais leve e um degrau menor que o N3. */}
          {isNivel4 && (
            <>
              <span className="font-normal text-[0.6875rem] md:text-[0.75rem] text-muted-foreground/80 font-mono shrink-0">
                {node.codigo} —
              </span>
              <span className="font-normal text-xs text-foreground/85 truncate">{node.nome}</span>
              {node.origem_tipo &&
                (node.origem_tipo === 'produto' || node.origem_tipo === 'insumo') && (
                  <span className="text-[0.6875rem] text-muted-foreground bg-muted/30 px-2 py-0.5 rounded capitalize shrink-0">
                    espelho ({node.origem_tipo})
                  </span>
                )}
              {node.natureza && (
                <span className="text-[0.6875rem] text-muted-foreground bg-muted/15 px-2 py-[2px] rounded ml-2 shrink-0">
                  {node.natureza}
                </span>
              )}
            </>
          )}
        </div>
        {/* REMOVIDO EM 20/11/2026 — botao "Promover a Insumo".
            A rota POST /backend/v1/promover-conta-insumo responde 410 desde
            11/11 (Regra do Tronco E9, mig 0414): ela criava SKU com codigo
            INVENTADO (max+1), violando R1/R3. O botao continuava aparecendo em
            104 contas N4 ativas e, ao clicar, so devolvia erro — caminho morto
            na cara do usuario.
            O caminho vivo e o mesmo que o Fabio ja usa: salvar a conta N4 com
            comportamento diferente de "sem_item" cria o item junto
            (sincronizarItemComportamento em handleCreate), e o codigo do item
            e o codigo da conta. */}

        {/* Menu de Ações (Apenas Admin) */}
        {isAdmin && (
          <div
            className="shrink-0 flex items-center gap-1 ml-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Botão "+" para incluir subconta */}{' '}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onIncludeSubconta(node)
              }}
              disabled={node.nivel >= 4}
              aria-label="Incluir subconta"
              title={node.nivel >= 4 ? 'Nível 4 não possui subcontas' : 'Incluir subconta'}
              className={cn(
                'w-6 h-6 rounded-sm flex items-center justify-center transition-colors focus-visible:outline-none',
                node.nivel >= 4
                  ? 'opacity-30 cursor-not-allowed text-muted-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer',
              )}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mais opções"
                  className="w-6 h-6 rounded-sm bg-transparent hover:bg-accent flex items-center justify-center transition-colors focus-visible:outline-none"
                >
                  <MoreVertical className="w-4 h-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="min-w-[160px] p-1 bg-popover border border-border rounded-lg shadow-[0_4px_16px_rgba(0,0,0,0.12)] animate-in fade-in-0 zoom-in-95 duration-150"
              >
                <DropdownMenuItem
                  onClick={() => onSelectNode(node)}
                  className="h-9 px-3 text-[0.8125rem] text-foreground rounded-md hover:bg-accent flex items-center gap-2 cursor-pointer"
                >
                  <Pencil className="w-4 h-4 text-foreground" />
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onOpenDeactivate(node)}
                  className="h-9 px-3 text-[0.8125rem] text-[#DC2626] focus:text-[#DC2626] rounded-md hover:bg-accent flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-[#DC2626]" />
                  Desativar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {/* Filhos com transições suaves de fade e slide */}
      {hasChildren && isExpanded && Array.isArray(node.children) && (
        <div className="w-full animate-in fade-in-0 slide-in-from-top-2 duration-200 ease-out">
          {node.children
            .filter((child): child is PlanoContasTreeNode => Boolean(child && child.id))
            .map((child) => (
              <TreeNodeRow
                key={child.id}
                node={child}
                expandedKeys={expandedKeys}
                onToggleExpand={onToggleExpand}
                onSelectNode={onSelectNode}
                onOpenDeactivate={onOpenDeactivate}
                onIncludeSubconta={onIncludeSubconta}
                isAdmin={isAdmin}
                activeNodeId={activeNodeId}
              />
            ))}{' '}
        </div>
      )}
    </div>
  )
}

/* =========================================================================
   Modal de Criação: Nova Conta Sintética
   ========================================================================= */

interface CreateContaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  existingItems: PlanoContasItem[]
  onSubmit: (dto: CreatePlanoContaDTO) => Promise<void>
  initialParent?: PlanoContasItem | null
}

/* =========================================================================
   Hierarchical Parent Selector Component with Tree & Search
   ========================================================================= */

interface ParentSelectorTreeNode extends PlanoContasItem {
  children?: ParentSelectorTreeNode[]
}

interface HierarchicalParentSelectorProps {
  items: PlanoContasItem[]
  selectedParentId: string
  onSelectParent: (item: PlanoContasItem | null) => void
  disabled?: boolean
}

function HierarchicalParentSelector({
  items,
  selectedParentId,
  onSelectParent,
  disabled,
}: HierarchicalParentSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  // Contas ATIVAS de qualquer nível — base da árvore. A lista `items` traz
  // também as inativas (fonte de verdade da numeração de código), então o
  // filtro por `ativo` é obrigatório aqui para elas não reaparecerem.
  const activeItems = useMemo(() => items.filter((i) => i.ativo !== false), [items])

  // Filtra apenas contas ativas e de níveis 1, 2 ou 3 (uma conta N4 não pode ser pai pois o sistema suporta até N4)
  const selectableItems = useMemo(() => {
    return items.filter((i) => i.ativo && i.nivel >= 1 && i.nivel <= 3)
  }, [items])

  const selectedItem = useMemo(() => {
    return items.find((i) => i.id === selectedParentId) || null
  }, [items, selectedParentId])

  // Constrói árvore hierárquica para o seletor (apenas N1, N2, N3)
  const selectorTree = useMemo(() => {
    const itemMap = new Map<string, ParentSelectorTreeNode>()
    selectableItems.forEach((it) => {
      itemMap.set(it.id, { ...it, children: [] })
    })

    const roots: ParentSelectorTreeNode[] = []
    selectableItems.forEach((it) => {
      const node = itemMap.get(it.id)!
      if (it.nivel === 1 || !it.conta_pai || !itemMap.has(it.conta_pai)) {
        roots.push(node)
      } else {
        const parentNode = itemMap.get(it.conta_pai)
        if (parentNode) {
          parentNode.children = parentNode.children || []
          parentNode.children.push(node)
        } else {
          roots.push(node)
        }
      }
    })

    const sortFn = (a: ParentSelectorTreeNode, b: ParentSelectorTreeNode) => {
      if (a.chave_contabil !== b.chave_contabil) {
        return (Number(a.chave_contabil) || 0) - (Number(b.chave_contabil) || 0)
      }
      return (
        (Number(a.ordem) || 0) - (Number(b.ordem) || 0) ||
        (Number(a.codigo) || 0) - (Number(b.codigo) || 0)
      )
    }

    const sortTree = (nodes: ParentSelectorTreeNode[]): ParentSelectorTreeNode[] => {
      nodes.sort(sortFn)
      nodes.forEach((n) => {
        if (n.children && n.children.length > 0) {
          sortTree(n.children)
        }
      })
      return nodes
    }

    return sortTree(roots)
  }, [selectableItems])

  // Filtragem com preservação da cadeia ancestral
  const { filteredTree, searchExpandedIds } = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) {
      return { filteredTree: selectorTree, searchExpandedIds: new Set<string>() }
    }

    const matchedExpanded = new Set<string>()

    const filterNode = (node: ParentSelectorTreeNode): ParentSelectorTreeNode | null => {
      const nomeMatch = (node.nome || '').toLowerCase().includes(term)
      const codigoMatch = String(node.codigo || '').includes(term)
      const selfMatches = nomeMatch || codigoMatch

      let filteredChildren: ParentSelectorTreeNode[] = []
      if (node.children && node.children.length > 0) {
        filteredChildren = node.children
          .map((child) => filterNode(child))
          .filter((c): c is ParentSelectorTreeNode => c !== null)
      }

      const hasMatchingChildren = filteredChildren.length > 0

      if (selfMatches || hasMatchingChildren) {
        if (hasMatchingChildren) {
          matchedExpanded.add(node.id)
        }
        return {
          ...node,
          children: filteredChildren,
        }
      }
      return null
    }

    const result = selectorTree
      .map((n) => filterNode(n))
      .filter((n): n is ParentSelectorTreeNode => n !== null)

    return { filteredTree: result, searchExpandedIds: matchedExpanded }
  }, [selectorTree, search])

  // Combina nós expandidos manualmente com os da busca
  const effectiveExpanded = useMemo(() => {
    const combined = new Set(expandedIds)
    searchExpandedIds.forEach((id) => combined.add(id))
    return combined
  }, [expandedIds, searchExpandedIds])

  // Auto-expande até o pai selecionado quando o dropdown abre
  useEffect(() => {
    if (isOpen && selectedParentId) {
      const ancestors = new Set<string>()
      let curr = items.find((i) => i.id === selectedParentId)
      while (curr && curr.conta_pai) {
        ancestors.add(curr.conta_pai)
        curr = items.find((i) => i.id === curr!.conta_pai)
      }
      setExpandedIds((prev) => {
        const next = new Set(prev)
        ancestors.forEach((id) => next.add(id))
        return next
      })
    }
  }, [isOpen, selectedParentId, items])

  const toggleExpand = (nodeId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      return next
    })
  }

  const handleSelectNode = (node: ParentSelectorTreeNode) => {
    onSelectParent(node)
    setIsOpen(false)
  }

  const renderBadge = (nivel: number) => {
    switch (nivel) {
      case 1:
        return (
          <span className="inline-flex items-center justify-center bg-[#D4A017] text-white text-[0.625rem] font-bold px-1.5 py-[1px] rounded-full shrink-0">
            N1
          </span>
        )
      case 2:
        return (
          <span className="inline-flex items-center justify-center bg-[#6B7280] text-white text-[0.625rem] font-semibold px-1.5 py-[1px] rounded-full shrink-0">
            N2
          </span>
        )
      case 3:
        return (
          <span className="inline-flex items-center justify-center bg-[#E5E7EB] text-[#374151] dark:bg-[#374151] dark:text-[#D1D5DB] text-[0.625rem] font-medium px-1.5 py-[1px] rounded-full shrink-0">
            N3
          </span>
        )
      case 4:
        return (
          <span className="inline-flex items-center justify-center bg-[#E5E7EB] text-[#374151] dark:bg-[#374151] dark:text-[#D1D5DB] text-[0.625rem] font-medium px-1.5 py-[1px] rounded-full shrink-0">
            N4
          </span>
        )
      default:
        return null
    }
  }

  const renderTreeNode = (node: ParentSelectorTreeNode) => {
    const isExpanded = effectiveExpanded.has(node.id)
    const hasChildren = Boolean(node.children && node.children.length > 0)
    const isSelected = selectedParentId === node.id

    // Indentação por nível: N1 = 8px, N2 = 24px, N3 = 40px
    const paddingLeft = (node.nivel - 1) * 16 + 8

    return (
      <div key={node.id} className="w-full">
        <div
          onClick={() => handleSelectNode(node)}
          style={{ paddingLeft: `${paddingLeft}px` }}
          className={cn(
            'min-h-[36px] py-1.5 pr-2.5 flex items-center gap-2 rounded-md cursor-pointer text-xs transition-colors select-none',
            isSelected
              ? 'bg-primary/15 text-primary font-medium'
              : 'hover:bg-accent text-foreground',
          )}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => toggleExpand(node.id, e)}
              className="w-4 h-4 flex items-center justify-center shrink-0 focus-visible:outline-none"
            >
              <ChevronRight
                className={cn(
                  'w-3.5 h-3.5 text-muted-foreground transition-transform duration-150',
                  isExpanded && 'rotate-90',
                )}
              />
            </button>
          ) : (
            <span className="w-4 h-4 shrink-0" />
          )}

          {renderBadge(node.nivel)}

          <span className="font-mono text-muted-foreground shrink-0">{node.codigo} —</span>
          <span className="truncate flex-1">{node.nome}</span>
        </div>

        {hasChildren && isExpanded && (
          <div className="w-full">
            {(node.children || []).map((child) => renderTreeNode(child))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="relative">
      {/* Botão de Disparo / Exibição da Conta Pai Selecionada */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => !disabled && setIsOpen((prev) => !prev)}
          disabled={disabled}
          className={cn(
            'flex-1 h-10 px-3 rounded-lg border border-border bg-background text-sm flex items-center justify-between text-left transition-colors focus-visible:outline-none focus:border-primary',
            disabled && 'opacity-60 cursor-not-allowed bg-muted/20',
          )}
        >
          {selectedItem ? (
            <div className="flex items-center gap-2 truncate">
              {renderBadge(selectedItem.nivel)}
              <span className="font-mono text-xs text-muted-foreground shrink-0">
                {selectedItem.codigo} —
              </span>
              <span className="truncate font-medium text-foreground">{selectedItem.nome}</span>
            </div>
          ) : (
            <span className="text-muted-foreground italic text-sm">Nenhuma (Conta Raiz N1)</span>
          )}
          <ChevronRight
            className={cn(
              'w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150 ml-2',
              isOpen && 'rotate-90',
            )}
          />
        </button>

        {selectedItem && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onSelectParent(null)}
            className="h-10 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0"
            title="Remover pai (tornar Raiz N1)"
          >
            Limpar
          </Button>
        )}
      </div>

      {/* Painel Dropdown com Busca e Árvore Hierárquica */}
      {isOpen && (
        <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-popover border border-border rounded-lg shadow-lg p-2 max-h-[320px] flex flex-col gap-2 animate-in fade-in-0 zoom-in-95 duration-150">
          {/* Busca */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar conta por código ou nome..."
              autoFocus
              className="h-8 pl-8 pr-7 text-xs rounded-md bg-background border-border"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Opção "Nenhuma (Conta Raiz N1)" */}
          <div
            onClick={() => {
              onSelectParent(null)
              setIsOpen(false)
            }}
            className={cn(
              'min-h-[32px] px-2.5 py-1.5 rounded-md cursor-pointer text-xs italic transition-colors flex items-center justify-between select-none',
              !selectedParentId
                ? 'bg-primary/15 text-primary font-medium'
                : 'hover:bg-accent text-muted-foreground',
            )}
          >
            <span>Nenhuma (Conta Raiz N1)</span>
          </div>

          <div className="h-[1px] bg-border my-0.5" />

          {/* Árvore de Contas */}
          <div className="flex-1 overflow-y-auto max-h-[220px] space-y-0.5 pr-1">
            {!Array.isArray(filteredTree) || filteredTree.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                Nenhuma conta encontrada
              </div>
            ) : (
              filteredTree
                .filter((node): node is PlanoContasTreeNode => Boolean(node && node.id))
                .map((node) => renderTreeNode(node))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CreateContaModal({
  open,
  onOpenChange,
  existingItems,
  onSubmit,
  initialParent,
}: CreateContaModalProps) {
  const [chaveContabil, setChaveContabil] = useState<number | undefined>(1000)
  const [chaveNome, setChaveNome] = useState<string>('RECEITAS')
  const [codigo, setCodigo] = useState<string>('')
  // Guarda o código que o sistema SUGERIU, para detectar edição manual: código
  // fora da faixa do grupo é a causa de a conta nascer sem item.
  const [codigoSugerido, setCodigoSugerido] = useState<string>('')
  const [faixas, setFaixas] = useState<FaixaGrupo[]>([])
  // Códigos já usados por INSUMOS e PRODUTOS (ativos ou não). Caso Mel x Hortelã 3014816
  // (16/12/2026): um item morto cuja conta tem outro número deixava o código "parecendo livre".
  const [codigosItens, setCodigosItens] = useState<number[]>([])
  const [nome, setNome] = useState<string>('')
  const [nivel, setNivel] = useState<number>(1)
  const [contaPaiId, setContaPaiId] = useState<string>('')
  const [ordem, setOrdem] = useState<string>('1')
  const [unidadePadraoId, setUnidadePadraoId] = useState<string>('')
  const [comportamentoItem, setComportamentoItem] = useState<ComportamentoItem | ''>('')
  const [comportamentoDetalhe, setComportamentoDetalhe] = useState<string>('')
  const [comportamentoError, setComportamentoError] = useState<string | null>(null)

  // Classificação (galho derivado + switches) para contas Nível 4
  const [galho, setGalho] = useState<PlanoContaGalho>('')
  const [destinadoVenda, setDestinadoVenda] = useState<boolean>(false)
  const [participaFt, setParticipaFt] = useState<boolean>(false)
  const [controlaEstoque, setControlaEstoque] = useState<boolean>(false)
  const [apuraCustoMedio, setApuraCustoMedio] = useState<boolean>(false)
  const [habilitaLancamentos, setHabilitaLancamentos] = useState<boolean>(true)

  const [parentLoading, setParentLoading] = useState<boolean>(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Unidades de Medida
  const [unidades, setUnidades] = useState<UnidadeMedida[]>([])
  const [loadingUnidades, setLoadingUnidades] = useState<boolean>(false)

  // Carrega unidades_medida quando o modal abre
  useEffect(() => {
    if (!open) return
    let active = true
    setLoadingUnidades(true)
    fetchUnidadesMedida()
      .then((res) => {
        if (!active) return
        const activeUnits = res.filter((u) => u.ativo !== false)
        setUnidades(activeUnits)
      })
      .catch((err) => {
        console.error('Erro ao carregar unidades de medida:', err)
      })
      .finally(() => {
        if (active) setLoadingUnidades(false)
      })

    return () => {
      active = false
    }
  }, [open])

  // Valores derivados do mapeamento fixo
  const mapped = chaveContabil ? MAPEAMENTO_CHAVE_CONTABIL[chaveContabil] : undefined
  const derivedNatureza = mapped?.natureza ?? ''
  const derivedGrupo = mapped?.grupo ?? ''

  // Atualiza chave_nome quando chave_contabil muda
  const handleChaveChange = (valStr: string) => {
    const val = Number(valStr)
    setChaveContabil(val)
    const match = CHAVES_CONTABEIS.find((c) => c.chave === val)
    if (match) {
      setChaveNome(match.nome)
    }
  }

  // Função para sugerir o próximo código disponível a partir da chave contábil
  /**
   * Próximo código da conta.
   *
   * CORRIGIDO EM 12/11/2026 (Fábio, caso 3014820).
   *
   * A versão anterior somava 1 ao MAIOR código ativo da chave contábil INTEIRA,
   * ignorando o grupo. Como o maior código da chave 3000 era 3014819, TODO
   * grupo passava a receber 3014820 — número que só existe na faixa de MPP
   * MATERIA-PRIMA. Resultado: "Incluir subconta" em CERVEJAS propunha 3014820,
   * a conta nascia com código de outro grupo e o hook `skus.js` recusava criar
   * o item (faixa inválida). Foi o que ocorreu com o Envelope Pequeno 3014821.
   *
   * Agora: primeiro código LIVRE dentro da faixa `itens_de..itens_ate` do grupo
   * da conta pai. Sem grupo (conta acima de N3), mantém o comportamento antigo
   * por chave — não há faixa a respeitar.
   */
  const computeNextCodigo = useCallback(
    (targetChave: number, codGrupo?: number) => {
      const todosCodigos = existingItems
        .filter((i) => typeof i.codigo === 'number' && !isNaN(i.codigo))
        .map((i) => i.codigo)

      const faixa = codGrupo ? faixaDoGrupo(faixas, codGrupo) : null
      if (faixa) {
        // Ativos e inativos contam: reaproveitar código de conta inativa
        // confundiria o histórico de lançamentos.
        const livre = proximoCodigoNaFaixa(faixa, [...todosCodigos, ...codigosItens])
        return livre === null ? '' : String(livre)
      }

      // CORRIGIDO EM 19/11/2026 (Fábio, caso 4030456 Canudos).
      //
      // ANTES este ramo filtrava `i.ativo` — só contas ATIVAS. O índice do
      // banco é UNIQUE (codigo) e NÃO olha `ativo`: uma conta inativa continua
      // ocupando a vaga. A tela propunha um código já usado por um registro
      // inativo e o salvamento morria com "Value must be unique" — mensagem
      // crua do banco, sem dizer o que fazer.
      //
      // AGORA conta TODOS os códigos, igual ao ramo por faixa (que já fazia
      // certo). Ativo e inativo ocupam a mesma vaga porque o índice é o mesmo.
      const sameChaveCodes = existingItems
        .filter(
          (i) =>
            i.chave_contabil === targetChave && typeof i.codigo === 'number' && !isNaN(i.codigo),
        )
        .map((i) => i.codigo)

      if (sameChaveCodes.length > 0) {
        return String(Math.max(...sameChaveCodes) + 1)
      }
      return String(targetChave + 1)
    },
    [existingItems, faixas, codigosItens],
  )

  // Quando o nível muda (quando manual, isto é, sem conta pai selecionada)
  const handleNivelChange = (newNivelStr: string) => {
    const newNivel = Number(newNivelStr)
    setNivel(newNivel)
    setContaPaiId('')
    if (newNivel <= 1) {
      setUnidadePadraoId('')
    }
    if (newNivel !== 4) {
      setComportamentoItem('')
      setComportamentoDetalhe('')
      setComportamentoError(null)
      setGalho('')
      setDestinadoVenda(false)
      setParticipaFt(false)
      setControlaEstoque(false)
      setApuraCustoMedio(false)
      setHabilitaLancamentos(true)
    }
  }

  // Preenche chave contábil, nível derivado e sugere próximo código automaticamente
  const handleSelectParentItem = useCallback(
    (parentRec: PlanoContasItem | null) => {
      if (!parentRec) {
        setContaPaiId('')
        setComportamentoItem('')
        setComportamentoDetalhe('')
        setComportamentoError(null)
        setGalho('')
        setDestinadoVenda(false)
        setParticipaFt(false)
        setControlaEstoque(false)
        setApuraCustoMedio(false)
        setHabilitaLancamentos(true)
        return
      }

      setParentLoading(true)
      setContaPaiId(parentRec.id)
      const derivedNivel = parentRec.nivel + 1
      setNivel(derivedNivel)
      if (derivedNivel <= 1) {
        setUnidadePadraoId('')
      }
      if (derivedNivel !== 4) {
        setComportamentoItem('')
        setComportamentoDetalhe('')
        setComportamentoError(null)
        setGalho('')
        setDestinadoVenda(false)
        setParticipaFt(false)
        setControlaEstoque(false)
        setApuraCustoMedio(false)
        setHabilitaLancamentos(true)
      }

      const parentChave = parentRec.chave_contabil
      if (parentChave) {
        setChaveContabil(parentChave)
        setChaveNome(parentRec.chave_nome)
        // O grupo é o PRÓPRIO pai quando ele é N3 (3010800 MPP BEBIDAS etc.).
        // É dele que sai a faixa de numeração da conta filha.
        const codGrupo = parentRec.nivel === 3 ? Number(parentRec.codigo) : undefined
        const nextCod = computeNextCodigo(parentChave, codGrupo)
        setCodigo(nextCod)
        setCodigoSugerido(nextCod)
      }
      setParentLoading(false)
    },
    [computeNextCodigo],
  )

  // Faixas de numeração (mogo_tabela) — carregadas uma vez por abertura.
  useEffect(() => {
    if (!open) return
    let vivo = true
    void (async () => {
      try {
        const lista = await fetchFaixasGrupos()
        if (vivo) setFaixas(lista)
      } catch (errFaixa) {
        console.warn('[plano_contas] não foi possível carregar as faixas de grupo:', errFaixa)
      }
      try {
        const [skus, prods] = await Promise.all([
          pb.collection('skus').getFullList({ fields: 'codigo', requestKey: null }),
          pb.collection('produtos').getFullList({ fields: 'codigo', requestKey: null }),
        ])
        const cods = [...skus, ...prods]
          .map((r) => Number((r as { codigo?: unknown }).codigo))
          .filter((n) => Number.isFinite(n) && n > 0)
        if (vivo) setCodigosItens(cods)
      } catch (errItens) {
        console.warn('[plano_contas] não foi possível carregar os códigos de itens:', errItens)
      }
    })()
    return () => {
      vivo = false
    }
  }, [open])

  // Inicialização quando o modal abre ou initialParent é passado
  useEffect(() => {
    if (!open) return
    setFormError(null)
    setComportamentoError(null)

    if (initialParent) {
      handleSelectParentItem(initialParent)
      setGalho('')
      setDestinadoVenda(false)
      setParticipaFt(false)
      setControlaEstoque(false)
      setApuraCustoMedio(false)
      setHabilitaLancamentos(true)
    } else {
      setContaPaiId('')
      setNivel(1)
      setChaveContabil(1000)
      setChaveNome('RECEITAS')
      setCodigo('')
      setNome('')
      setOrdem('1')
      setUnidadePadraoId('')
      setComportamentoItem('')
      setComportamentoDetalhe('')
      setGalho('')
      setDestinadoVenda(false)
      setParticipaFt(false)
      setControlaEstoque(false)
      setApuraCustoMedio(false)
      setHabilitaLancamentos(true)
    }
  }, [open, initialParent, handleSelectParentItem])

  const handleClearParent = () => {
    setContaPaiId('')
  }

  // Validação inline de chave contábil duplicada (não pode estar em uso por outra conta raiz Nível 1)
  const chaveContabilError = useMemo(() => {
    if (nivel === 1 && chaveContabil) {
      const isTaken = existingItems.some((i) => i.chave_contabil === chaveContabil)
      if (isTaken) {
        return 'Já existe uma conta com esta chave contábil. Escolha outra chave.'
      }
    }
    return null
  }, [nivel, chaveContabil, existingItems])

  // Conta pai selecionada e a faixa do grupo dela (para numerar a filha).
  const contaPai = useMemo(
    () => existingItems.find((i) => i.id === contaPaiId) || null,
    [existingItems, contaPaiId],
  )

  const faixaDoPai = useMemo(() => {
    if (!contaPai || contaPai.nivel !== 3) return null
    return faixaDoGrupo(faixas, Number(contaPai.codigo))
  }, [contaPai, faixas])

  // Validação inline do código
  const codigoError = useMemo(() => {
    if (!codigo) return null
    const codigoNum = Number(codigo)
    if (isNaN(codigoNum) || !Number.isInteger(codigoNum) || codigoNum <= 0) {
      return 'Informe um código válido'
    }
    if (chaveContabil) {
      const chaveStr = String(chaveContabil).trim()
      const codStr = String(codigoNum).trim()
      if (chaveStr[0] !== codStr[0]) {
        return 'O código deve começar com o dígito da chave contábil'
      }
    }
    // A FAIXA DO GRUPO é o que decide se o item pode existir.
    //
    // ADICIONADO EM 12/11/2026: o formulário aceitava qualquer código e o
    // servidor só reclamava depois, ao criar o item ("código fora da faixa do
    // grupo"). Aqui o erro aparece antes de salvar, com a faixa na mão.
    if (faixaDoPai && (codigoNum < faixaDoPai.itens_de || codigoNum > faixaDoPai.itens_ate)) {
      return `O grupo ${faixaDoPai.grupo} só aceita códigos de ${faixaDoPai.itens_de} a ${faixaDoPai.itens_ate}`
    }
    const isTaken = existingItems.some((i) => i.codigo === codigoNum)
    if (isTaken) {
      return 'Já existe uma conta com este código'
    }
    return null
  }, [codigo, chaveContabil, existingItems, faixaDoPai])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!chaveContabil) {
      setFormError('Selecione uma chave contábil.')
      return
    }

    // Validação de duplicidade de chave contábil (apenas para contas raiz Nível 1)
    if (nivel === 1) {
      const isChaveTaken = existingItems.some((i) => i.chave_contabil === chaveContabil)
      if (isChaveTaken) {
        setFormError('Já existe uma conta com esta chave contábil. Escolha outra chave.')
        return
      }
    }

    const codigoNum = Number(codigo)
    if (!codigo || isNaN(codigoNum) || !Number.isInteger(codigoNum) || codigoNum <= 0) {
      setFormError('Informe um código válido')
      return
    }

    // Validação de primeiro dígito
    const chaveStr = String(chaveContabil).trim()
    const codStr = String(codigoNum).trim()
    if (chaveStr[0] !== codStr[0]) {
      setFormError('O código deve começar com o dígito da chave contábil')
      return
    }

    // Validação de unicidade
    const isTaken = existingItems.some((i) => i.codigo === codigoNum)
    if (isTaken) {
      setFormError('Já existe uma conta com este código')
      return
    }

    if (!nome.trim()) {
      setFormError('O nome da conta é obrigatório.')
      return
    }

    if (nome.trim().length > 120) {
      setFormError('O nome da conta deve ter no máximo 120 caracteres.')
      return
    }

    if (!derivedNatureza) {
      setFormError('A natureza da conta não foi encontrada para a chave contábil selecionada.')
      return
    }

    if (!derivedGrupo) {
      setFormError('O grupo da conta não foi encontrado para a chave contábil selecionada.')
      return
    }

    let selectedParentRec: PlanoContasItem | undefined
    if (nivel > 1) {
      if (!contaPaiId) {
        setFormError(`Selecione uma conta pai de Nível ${nivel - 1}.`)
        return
      }
      selectedParentRec = existingItems.find((i) => i.id === contaPaiId)
      if (!selectedParentRec) {
        setFormError('Conta pai selecionada não foi encontrada.')
        return
      }
    }

    // Validação inline do comportamento para Nível 4 (Analítica)
    if (nivel === 4) {
      if (!comportamentoItem) {
        setComportamentoError('Selecione o comportamento do item.')
        setFormError('Por favor, corrija os erros no formulário antes de salvar.')
        return
      }
    }

    const tipoValue: 'Sintetica' | 'Analitica' = nivel === 4 ? 'Analitica' : 'Sintetica'
    const derivedGalho =
      nivel === 4 && comportamentoItem ? GALHO_POR_COMPORTAMENTO[comportamentoItem] : null

    const payload: CreatePlanoContaDTO = {
      chave_contabil: chaveContabil,
      chave_nome: chaveNome,
      codigo: codigoNum,
      nome: nome.trim(),
      nivel,
      tipo: tipoValue,
      natureza: derivedNatureza,
      grupo: derivedGrupo,
      conta_pai: nivel > 1 && contaPaiId ? contaPaiId : null,
      conta_pai_codigo: nivel > 1 && selectedParentRec ? selectedParentRec.codigo : null,
      conta_pai_nome: nivel > 1 && selectedParentRec ? selectedParentRec.nome : null,
      ordem: ordem ? Number(ordem) : 1,
      ativo: true,
      unidade_padrao: nivel > 1 && unidadePadraoId ? unidadePadraoId : null,
      comportamento_item: nivel === 4 && comportamentoItem ? comportamentoItem : null,
      comportamento_detalhe:
        nivel === 4 && comportamentoDetalhe.trim() ? comportamentoDetalhe.trim() : null,
      galho: derivedGalho,
      destinado_venda: nivel === 4 ? destinadoVenda : false,
      participa_ft: nivel === 4 ? participaFt : false,
      controla_estoque: nivel === 4 ? controlaEstoque : false,
      apura_custo_medio: nivel === 4 ? apuraCustoMedio : false,
      habilita_lancamentos: nivel === 4 ? habilitaLancamentos : true,
    }

    setSubmitting(true)
    try {
      await onSubmit(payload)
    } catch (err: unknown) {
      // Exibe a mensagem real do corpo da resposta em português
      const rawMsg = getErrorMessage(err)
      const isGeneric =
        !rawMsg ||
        rawMsg === 'An unexpected error occurred.' ||
        rawMsg.toLowerCase().includes('failed to fetch')
      setFormError(!isGeneric ? rawMsg : 'Não foi possível criar a conta. Tente novamente.')
    } finally {
      setSubmitting(false)
    }
  }

  const isNivelDisabled = Boolean(contaPaiId)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[1280px] w-[95vw] max-w-[95vw] bg-card rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.15)] p-0 border border-border overflow-hidden animate-in fade-in-0 zoom-in-95 duration-200 max-h-[95vh] flex flex-col"
        aria-describedby="create-conta-description"
      >
        {/* Header: padding 20px 24px, border-bottom 1px solid --border, Título "Nova Conta" font-weight 700, 1.125rem */}
        <DialogHeader className="px-6 py-3.5 border-b border-border text-left relative">
          <DialogTitle className="text-[1.125rem] font-bold text-foreground">
            Nova Conta
          </DialogTitle>
          <DialogDescription id="create-conta-description" className="sr-only">
            Preencha os campos abaixo para cadastrar uma nova conta.
          </DialogDescription>
        </DialogHeader>

        {/* Body: padding 24px, campos empilhados com gap 16px */}
        <div className="p-4 sm:px-6 sm:py-3 overflow-y-auto overflow-x-hidden flex-1 space-y-1.5">
          {formError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <form id="create-conta-form" onSubmit={handleSubmit} className="space-y-1.5">
            {/* Conta Pai (Seletor hierárquico em árvore com busca) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label className="block text-[0.8125rem] font-semibold text-muted-foreground">
                  Conta Pai {nivel > 1 ? `(Nível ${nivel - 1}) *` : '(opcional para Raiz N1)'}
                </Label>
                {contaPaiId && (
                  <button
                    type="button"
                    onClick={handleClearParent}
                    disabled={submitting}
                    className="text-[0.6875rem] text-primary hover:underline"
                  >
                    Remover pai (tornar N1)
                  </button>
                )}
              </div>
              <HierarchicalParentSelector
                items={existingItems}
                selectedParentId={contaPaiId}
                onSelectParent={handleSelectParentItem}
                disabled={submitting}
              />
              {contaPaiId ? (
                <p className="text-[0.6875rem] text-muted-foreground mt-1">
                  Nível e Chave Contábil definidos automaticamente a partir da conta pai
                  selecionada.
                </p>
              ) : null}
            </div>

            {/* Nível e Chave */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5">
                  Nível *
                </Label>
                <Select
                  value={nivel ? String(nivel) : '1'}
                  onValueChange={handleNivelChange}
                  disabled={submitting || isNivelDisabled}
                >
                  <SelectTrigger className="h-10 rounded-lg border border-border bg-background text-sm px-3 focus:ring-0 focus:border-primary disabled:opacity-75 disabled:bg-muted/30">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 - Raiz (N1)</SelectItem>
                    <SelectItem value="2">2 - Subconta (N2)</SelectItem>
                    <SelectItem value="3">3 - Analítica (N3)</SelectItem>
                    <SelectItem value="4">4 - Analítica (N4)</SelectItem>
                  </SelectContent>
                </Select>
                {isNivelDisabled && (
                  <p className="text-[0.6875rem] text-muted-foreground mt-1">
                    Bloqueado (derivado do pai selecionado: Nível {nivel})
                  </p>
                )}
              </div>

              <div>
                <Label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5">
                  Chave Contábil *
                </Label>
                <Select
                  value={chaveContabil ? String(chaveContabil) : undefined}
                  onValueChange={handleChaveChange}
                  disabled={submitting || Boolean(contaPaiId)}
                >
                  <SelectTrigger
                    className={cn(
                      'h-10 rounded-lg border border-border bg-background text-sm px-3 focus:ring-0 focus:border-primary disabled:opacity-75 disabled:bg-muted/30',
                      chaveContabilError ? 'border-destructive focus:border-destructive' : '',
                    )}
                  >
                    <SelectValue placeholder="Selecione uma chave contabil" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[260px]">
                    {CHAVES_CONTABEIS.map((c) => (
                      <SelectItem key={c.chave} value={String(c.chave)}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {chaveContabilError && (
                  <p className="text-[0.6875rem] text-destructive mt-1 font-medium">
                    {chaveContabilError}
                  </p>
                )}
              </div>
            </div>

            {/* Linha única: Código Numérico | Nome da Conta | Ordem de Exibição | Unidade Padrão */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="min-w-0 sm:col-span-2">
                <Label
                  htmlFor="create-codigo"
                  className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                >
                  Código Numérico *
                </Label>
                <Input
                  id="create-codigo"
                  type="number"
                  value={codigo}
                  readOnly={Boolean(contaPaiId)}
                  tabIndex={contaPaiId ? -1 : 0}
                  onChange={(e) => {
                    if (contaPaiId) return
                    setCodigo(e.target.value)
                  }}
                  placeholder={chaveContabil ? `Ex: ${chaveContabil}100` : 'Ex: 1000100'}
                  required
                  disabled={submitting}
                  className={cn(
                    'h-10 rounded-lg border border-border bg-background text-sm px-2 min-w-0 focus-visible:ring-0 focus-visible:border-primary',
                    codigoError ? 'border-destructive focus-visible:border-destructive' : '',
                    contaPaiId ? 'cursor-default bg-muted/30 opacity-75 select-none' : '',
                  )}
                />
                {codigoError ? (
                  <p className="text-[0.6875rem] text-destructive mt-1 font-medium">
                    {codigoError}
                  </p>
                ) : contaPai ? (
                  <p className="text-[0.6875rem] text-muted-foreground mt-1">
                    Gerado pela faixa do grupo {faixaDoPai?.grupo || ''}: {faixaDoPai?.itens_de} a{' '}
                    {faixaDoPai?.itens_ate}
                  </p>
                ) : contaPaiId ? (
                  <p className="text-[0.6875rem] text-muted-foreground mt-1">
                    Gerado automaticamente a partir da conta pai
                  </p>
                ) : (
                  <p className="text-[0.6875rem] text-muted-foreground mt-1">
                    {chaveContabil
                      ? `Deve iniciar com ${String(chaveContabil)[0]}`
                      : 'Selecione a chave contábil'}
                  </p>
                )}
              </div>

              <div className={cn('min-w-0', nivel > 1 ? 'sm:col-span-4' : 'sm:col-span-8')}>
                <Label
                  htmlFor="create-nome"
                  className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                >
                  Nome da Conta *
                </Label>
                <Input
                  id="create-nome"
                  type="text"
                  maxLength={120}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: CMV - BEBIDAS"
                  required
                  disabled={submitting}
                  className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus-visible:ring-0 focus-visible:border-primary"
                />
              </div>

              <div className="min-w-0 sm:col-span-2">
                <Label
                  htmlFor="create-ordem"
                  className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                >
                  Ordem de Exibição
                </Label>
                <Input
                  id="create-ordem"
                  type="number"
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value)}
                  placeholder="Ex: 1"
                  disabled={submitting}
                  className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus-visible:ring-0 focus-visible:border-primary"
                />
              </div>

              {/* Unidade Padrão (Aparece para níveis > 1: N2, N3 e N4) */}
              {nivel > 1 && (
                <div className="min-w-0 sm:col-span-4">
                  <Label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5">
                    Unidade Padrão
                  </Label>
                  {loadingUnidades ? (
                    <div className="h-8 rounded-lg border border-border bg-muted/20 text-muted-foreground text-sm px-3 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Carregando unidades...</span>
                    </div>
                  ) : unidades.length === 0 ? (
                    <div className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs px-3 flex items-center">
                      Nenhuma unidade de medida ativa cadastrada
                    </div>
                  ) : (
                    <Select
                      value={unidadePadraoId || 'none'}
                      onValueChange={(val) => setUnidadePadraoId(val === 'none' ? '' : val)}
                      disabled={submitting}
                    >
                      <SelectTrigger className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus:ring-0 focus:border-primary">
                        <SelectValue placeholder="Selecione uma unidade padrão (opcional)" />
                      </SelectTrigger>
                      <SelectContent className="max-h-[220px]">
                        <SelectItem value="none" className="text-sm italic text-muted-foreground">
                          Nenhuma (sem unidade)
                        </SelectItem>
                        {unidades.map((u) => (
                          <SelectItem key={u.id} value={u.id} className="text-sm">
                            {u.sigla} — {u.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>

            {/* Natureza e Grupo (Exibição Somente Leitura Auto-Preenchida) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                  Natureza
                </label>
                <div
                  className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate"
                  title={derivedNatureza || 'Selecione uma chave contábil'}
                >
                  <span className="truncate">
                    {derivedNatureza || 'Selecione uma chave contabil'}
                  </span>
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                  Grupo
                </label>
                <div
                  className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate"
                  title={derivedGrupo || 'Selecione uma chave contábil'}
                >
                  <span className="truncate">{derivedGrupo || 'Selecione uma chave contabil'}</span>
                </div>
              </div>
            </div>

            {/* Seção Comportamento do item: apenas Nível 4 (Analítica) */}
            {nivel === 4 && (
              <div className="pt-2 border-t border-border/60 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-[0.875rem] font-bold text-foreground">
                    Comportamento do item
                  </h4>
                  {parentLoading && (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                      <span>Carregando dados do pai...</span>
                    </div>
                  )}
                </div>

                {parentLoading ? (
                  <div className="p-4 rounded-lg bg-muted/20 border border-border/50 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Carregando opções de comportamento...</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="min-w-0">
                      <Label
                        htmlFor="comportamento-select"
                        className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                      >
                        Comportamento *
                      </Label>
                      <Select
                        value={comportamentoItem}
                        onValueChange={(val) => {
                          const comp = val as ComportamentoItem
                          setComportamentoItem(comp)
                          setComportamentoError(null)
                          const autoGalho = comp ? GALHO_POR_COMPORTAMENTO[comp] : ''
                          setGalho(autoGalho)
                          if (autoGalho === 'conta_contabil') {
                            setDestinadoVenda(false)
                            setParticipaFt(false)
                            setControlaEstoque(false)
                          } else if (autoGalho === 'insumo') {
                            setDestinadoVenda(false)
                          }
                          // DEFAULTS ao trocar de comportamento (Fábio, 08/12/2026):
                          // participa_ft nasce DESMARCADO em todo galho de produto.
                          // A matriz é `null` (livre), então a tela precisa partir de
                          // um padrão — e o padrão é a regra, não a exceção: item de
                          // venda/revenda só compõe ficha quando é COMBO.
                          if (comp === 'produto_venda' || comp === 'produto_revenda') {
                            setParticipaFt(false)
                          }
                          // DEFAULTS do PRODUTO PREPARADO (Fábio, 14/11/2026):
                          // os três indicadores são LIVRES (matriz = null), então a
                          // tela precisa partir de um padrão. A maioria dos preparados
                          // é venda; controlar estoque e ser ingrediente é exceção.
                          if (comp === 'produto_preparado') {
                            setDestinadoVenda(true)
                            setControlaEstoque(false)
                            setParticipaFt(false)
                          }
                        }}
                        disabled={submitting}
                      >
                        <SelectTrigger
                          id="comportamento-select"
                          className={cn(
                            'h-8 rounded-lg border border-border bg-background text-sm px-3 focus:ring-0 focus:border-primary',
                            comportamentoError ? 'border-destructive focus:border-destructive' : '',
                          )}
                        >
                          <SelectValue placeholder="Selecione o comportamento..." />
                        </SelectTrigger>
                        <SelectContent className="max-h-[240px]">
                          {COMPORTAMENTO_ITEM_OPCOES.map((opt) => (
                            <SelectItem key={opt.valor} value={opt.valor} className="text-sm">
                              {opt.rotulo}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {comportamentoError ? (
                        <p className="text-[0.6875rem] text-destructive mt-1 font-medium truncate">
                          {comportamentoError}
                        </p>
                      ) : (
                        <p className="text-[0.6875rem] text-muted-foreground/45 mt-1 truncate">
                          Este campo define o que o sistema cria automaticamente ao salvar a conta.
                        </p>
                      )}
                    </div>

                    <div className="min-w-0">
                      <Label
                        htmlFor="comportamento-detalhe"
                        className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                      >
                        Detalhes do comportamento (opcional)
                      </Label>
                      <Textarea
                        id="comportamento-detalhe"
                        rows={2}
                        maxLength={200}
                        value={comportamentoDetalhe}
                        onChange={(e) => setComportamentoDetalhe(e.target.value)}
                        placeholder="Nota curta sobre o comportamento do item..."
                        disabled={submitting}
                        className="min-h-0 h-14 rounded-lg border border-border bg-background text-sm px-3 py-1.5 placeholder:text-muted-foreground/45 focus-visible:ring-0 focus-visible:border-primary resize-none"
                      />
                    </div>
                  </div>
                )}

                {/* Seção Classificação: renderizada APENAS quando nivel === 4 */}
                <div className="pt-2.5 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[0.875rem] font-bold text-foreground">Classificação</h4>
                  </div>

                  {/* Grid de classificação */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {GALHO_SWITCHES.map((sw) => {
                      const isDestinado = sw.campo === 'destinado_venda'
                      const isParticipaFt = sw.campo === 'participa_ft'
                      const isControlaEstoque = sw.campo === 'controla_estoque'
                      const isHabilitaLanc = sw.campo === 'habilita_lancamentos'

                      // Switches dependentes desabilitados até um comportamento ser escolhido
                      const isDependentField = isDestinado || isParticipaFt || isControlaEstoque
                      const isAwaitingComportamento = !comportamentoItem && isDependentField

                      // MATRIZ DO TRONCO (11/11/2026).
                      // A versão anterior era um triângulo de `if` com 4 casos
                      // que cobria só `sem_item` e `insumo_estoque`; `produto_*`
                      // caía em `false` (tudo editável) e ninguém governava o
                      // `apura_custo_medio` nem o `habilita_lancamentos`.
                      // QUEM MANDA É O TOGGLE (Fábio, 09/12/2026).
                      //
                      // A matriz é o DESENHO da regra: parametriza o item na criação e
                      // na troca de comportamento. Aqui NÃO se aplica a matriz ao render.
                      //
                      // DEFEITO CORRIGIDO: o switch exibia `valorDaMatriz` e ficava
                      // travado — na conta 3012807 (Lenha) a tela mostrava ON com o
                      // banco em false, e o operador não conseguia desligar nem ver o
                      // estado real. O único travamento que resta é "escolha o
                      // comportamento primeiro".
                      const shouldShowTooltip = isAwaitingComportamento
                      const isSwitchDisabled = submitting || shouldShowTooltip

                      const tooltipText = GALHO_TOOLTIP_DESABILITADO

                      const valorEstado =
                        sw.campo === 'destinado_venda'
                          ? destinadoVenda
                          : sw.campo === 'participa_ft'
                            ? participaFt
                            : sw.campo === 'controla_estoque'
                              ? controlaEstoque
                              : sw.campo === 'apura_custo_medio'
                                ? apuraCustoMedio
                                : habilitaLancamentos
                      // O switch reflete o ESTADO REAL da conta (o banco), nunca a matriz.
                      const checkedValue = valorEstado

                      const handleCheckedChange = (val: boolean) => {
                        if (sw.campo === 'destinado_venda') setDestinadoVenda(val)
                        else if (sw.campo === 'participa_ft') setParticipaFt(val)
                        else if (sw.campo === 'controla_estoque') setControlaEstoque(val)
                        else if (sw.campo === 'apura_custo_medio') setApuraCustoMedio(val)
                        else if (sw.campo === 'habilita_lancamentos') {
                          setHabilitaLancamentos(val)
                        }
                      }

                      const switchElement = (
                        <Switch
                          id={`create-switch-${sw.campo}`}
                          checked={checkedValue}
                          onCheckedChange={handleCheckedChange}
                          disabled={isSwitchDisabled}
                          aria-label={sw.rotulo}
                          aria-description={sw.descricao}
                        />
                      )

                      return (
                        <div
                          key={sw.campo}
                          className="flex items-start justify-between gap-2 py-2 px-2.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors"
                        >
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <Label
                              htmlFor={`create-switch-${sw.campo}`}
                              className="text-[0.8125rem] font-semibold text-foreground cursor-pointer block"
                            >
                              {sw.rotulo}
                            </Label>
                            <p className="text-[0.6875rem] text-muted-foreground/45 leading-tight line-clamp-1">
                              {sw.descricao}
                            </p>
                          </div>

                          {shouldShowTooltip ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span tabIndex={0} className="inline-flex cursor-not-allowed">
                                  {switchElement}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">{tooltipText}</TooltipContent>
                            </Tooltip>
                          ) : (
                            switchElement
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Footer: padding 20px, border-top 1px solid --border, flex row justify-end, gap 12px */}
        <div className="px-6 py-3.5 border-t border-border flex flex-row justify-end items-center gap-3 shrink-0 bg-card">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-9 px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="create-conta-form"
            disabled={submitting}
            className="h-9 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Salvar conta
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
/* =========================================================================
   Modal de Edição de Conta (EditContaModal)
   ========================================================================= */

interface EditContaModalProps {
  node: PlanoContasTreeNode
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (id: string, dto: UpdatePlanoContaDTO) => Promise<void>
  /** Recarrega a árvore após uma ação do próprio modal (ex.: conversão produto→insumo). */
  onSaved?: () => Promise<void> | void
  isAdmin?: boolean
  isMobile?: boolean
}

function EditContaModal({
  node,
  open,
  onOpenChange,
  onSubmit,
  onSaved,
  isAdmin,
}: EditContaModalProps) {
  const [accountData, setAccountData] = useState<PlanoContasItem>(node)
  const [fetchingAccount, setFetchingAccount] = useState(false)
  const [nome, setNome] = useState(node.nome || '')
  const [ordem, setOrdem] = useState(String(node.ordem ?? 1))
  const [habilitaCompromissos, setHabilitaCompromissos] = useState(
    Boolean(node.habilita_compromissos),
  )
  const [caixaDiario, setCaixaDiario] = useState<boolean>(Boolean(node.caixa_diario))
  const [habilitaRecorrenciaState, setHabilitaRecorrenciaState] = useState(
    Boolean(node.habilita_recorrencia),
  )
  const [runningRecorrenciaAction, setRunningRecorrenciaAction] = useState<
    'toggle' | 'enableGroup' | 'disableGroup' | null
  >(null)
  const [unidadePadraoId, setUnidadePadraoId] = useState<string>(() => {
    const rawUnid = (node as PlanoContasItem & { unidade_padrao?: unknown }).unidade_padrao
    if (typeof rawUnid === 'string') return rawUnid
    if (rawUnid && typeof rawUnid === 'object' && 'id' in rawUnid) {
      return (rawUnid as { id?: string }).id || ''
    }
    return ''
  })

  // Mover conta pai (Exclusivo Administrador)
  const [selectedParentId, setSelectedParentId] = useState<string>(node.conta_pai || '')
  const [parentSelectOpen, setParentSelectOpen] = useState(false)
  const [eligibleParents, setEligibleParents] = useState<PlanoContasItem[]>([])
  const [loadingEligibleParents, setLoadingEligibleParents] = useState(false)
  const [eligibleParentsError, setEligibleParentsError] = useState<string | null>(null)
  const [confirmMoveChecked, setConfirmMoveChecked] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Comportamento do item (para contas Analíticas Nível 4)
  const [comportamentoItem, setComportamentoItem] = useState<ComportamentoItem>(
    (node.comportamento_item as ComportamentoItem) || 'sem_item',
  )
  const [comportamentoDetalhe, setComportamentoDetalhe] = useState<string>(
    node.comportamento_detalhe || '',
  )
  const [loadingComportamento, setLoadingComportamento] = useState(false)
  const [comportamentoError, setComportamentoError] = useState<string | null>(null)

  // Classificação (galho + switches) para contas Analíticas Nível 4
  const [galho, setGalho] = useState<PlanoContaGalho>(node.galho || '')
  const [destinadoVenda, setDestinadoVenda] = useState<boolean>(Boolean(node.destinado_venda))
  const [participaFt, setParticipaFt] = useState<boolean>(Boolean(node.participa_ft))
  const [controlaEstoque, setControlaEstoque] = useState<boolean>(Boolean(node.controla_estoque))
  const [apuraCustoMedio, setApuraCustoMedio] = useState<boolean>(Boolean(node.apura_custo_medio))
  const [habilitaLancamentos, setHabilitaLancamentos] = useState<boolean>(
    node.habilita_lancamentos !== false,
  )

  const [itemVinculadoInfo, setItemVinculadoInfo] = useState<ItemVinculadoInfo | null>(null)
  const [alinhandoTipo, setAlinhandoTipo] = useState(false)
  // Conversão PRODUTO -> INSUMO (Regra do Tronco R4). Antes, a tela prometia
  // "criará ou vinculará o item na coleção de insumos" e o guard recusava com
  // 400 — a promessa não tinha execução por trás. Agora existe a ação.
  const [convertendoProduto, setConvertendoProduto] = useState(false)

  // Unidades de Medida
  const [unidades, setUnidades] = useState<UnidadeMedida[]>([])
  const [loadingUnidades, setLoadingUnidades] = useState(false)

  // Estados dos diálogos de confirmação de grupo (para contas sintéticas)
  const [confirmHabilitarOpen, setConfirmHabilitarOpen] = useState(false)
  const [confirmDesabilitarOpen, setConfirmDesabilitarOpen] = useState(false)
  const [runningGroupAction, setRunningGroupAction] = useState(false)
  const { toast } = useToast()

  // Carrega unidades de medida quando o modal abre
  useEffect(() => {
    if (!open) return
    let active = true
    setLoadingUnidades(true)
    fetchUnidadesMedida()
      .then((res) => {
        if (!active) return
        const activeUnits = res.filter((u) => u.ativo !== false)
        setUnidades(activeUnits)
      })
      .catch((err) => {
        console.error('Erro ao carregar unidades de medida:', err)
      })
      .finally(() => {
        if (active) setLoadingUnidades(false)
      })

    return () => {
      active = false
    }
  }, [open])

  // Busca dados atualizados da conta e popula o formulário
  useEffect(() => {
    if (!open || !node) return
    setAccountData(node)
    setNome(node.nome || '')
    setOrdem(String(node.ordem ?? 1))
    setHabilitaCompromissos(Boolean(node.habilita_compromissos))
    setCaixaDiario(Boolean(node.caixa_diario))
    setHabilitaRecorrenciaState(Boolean(node.habilita_recorrencia))
    setRunningRecorrenciaAction(null)

    const rawUnid = (node as PlanoContasItem & { unidade_padrao?: unknown }).unidade_padrao
    const initialUnid =
      typeof rawUnid === 'string'
        ? rawUnid
        : rawUnid && typeof rawUnid === 'object' && 'id' in rawUnid
          ? (rawUnid as { id?: string }).id || ''
          : ''
    setUnidadePadraoId(initialUnid)
    setFormError(null)

    // `|| 'sem_item'` é o certo: conta sem comportamento ('' ou null) É uma
    // conta sem item — a tela já mostrava isso no select. O que estava errado
    // era a GRAVAÇÃO, que devolvia o campo para vazio (ver
    // `sincronizarItemComportamento`). Aqui o valor é normalizado para o
    // select abrir com a opção visível.
    const initialComp = (node.comportamento_item as ComportamentoItem) || 'sem_item'
    setComportamentoItem(initialComp)
    setComportamentoDetalhe(node.comportamento_detalhe || '')
    setComportamentoError(null)

    const initialDerivedGalho = initialComp
      ? GALHO_POR_COMPORTAMENTO[initialComp]
      : node.galho || ''
    setGalho(initialDerivedGalho)
    setDestinadoVenda(Boolean(node.destinado_venda))
    setParticipaFt(Boolean(node.participa_ft))
    setControlaEstoque(Boolean(node.controla_estoque))
    setApuraCustoMedio(Boolean(node.apura_custo_medio))
    setHabilitaLancamentos(node.habilita_lancamentos !== false)

    let active = true
    setFetchingAccount(true)
    setLoadingComportamento(true)
    // Limpa a info do item da conta anterior: sem isso, ao abrir uma conta em
    // seguida da outra, o aviso de alinhamento do item ANTIGO aparecia por um
    // instante na conta nova (e agora que a tela libera antes da busca, apareceria
    // por mais tempo).
    setItemVinculadoInfo(null)

    planoContasService
      .getById(node.id)
      .then(async (fresh) => {
        if (!active) return
        setAccountData(fresh)
        setNome(fresh.nome || '')
        setOrdem(String(fresh.ordem ?? 1))
        setHabilitaCompromissos(Boolean(fresh.habilita_compromissos))
        setCaixaDiario(Boolean(fresh.caixa_diario))
        setHabilitaRecorrenciaState(Boolean(fresh.habilita_recorrencia))
        const freshRaw = (fresh as PlanoContasItem & { unidade_padrao?: unknown }).unidade_padrao
        const freshUnid =
          typeof freshRaw === 'string'
            ? freshRaw
            : freshRaw && typeof freshRaw === 'object' && 'id' in freshRaw
              ? (freshRaw as { id?: string }).id || ''
              : ''
        setUnidadePadraoId(freshUnid)

        const freshComp = (fresh.comportamento_item as ComportamentoItem) || 'sem_item'
        setComportamentoItem(freshComp)
        setComportamentoDetalhe(fresh.comportamento_detalhe || '')

        const freshDerivedGalho = freshComp ? GALHO_POR_COMPORTAMENTO[freshComp] : fresh.galho || ''
        setGalho(freshDerivedGalho)
        setDestinadoVenda(Boolean(fresh.destinado_venda))
        setParticipaFt(Boolean(fresh.participa_ft))
        setControlaEstoque(Boolean(fresh.controla_estoque))
        setApuraCustoMedio(Boolean(fresh.apura_custo_medio))
        setHabilitaLancamentos(fresh.habilita_lancamentos !== false)

        setSelectedParentId(fresh.conta_pai || '')
        setConfirmMoveChecked(false)

        // 13/11/2026 — LIBERA A TELA AQUI, antes de buscar o item vinculado.
        // Antes, `setLoadingComportamento(false)` só rodava no `.finally` da cadeia
        // inteira, que esperava o `await obterItemVinculadoInfo` (2 requests
        // sequenciais: produtos e depois skus). O usuário via "Carregando dados de
        // comportamento..." por esse tempo extra. Os dados da CONTA já chegaram —
        // é o que o formulário precisa. A info do item alimenta só um aviso de
        // alinhamento, que pode aparecer logo depois.
        setLoadingComportamento(false)

        // Se for nível 4, buscar info do item vinculado para avisos de alinhamento
        if (fresh.nivel === 4) {
          try {
            const info = await obterItemVinculadoInfo(
              Number(fresh.codigo),
              fresh.origem_tipo,
              fresh.origem_id,
            )
            if (active) {
              setItemVinculadoInfo(info)
            }
          } catch (errInfo) {
            console.warn('[plano_comportamento] Erro ao buscar info do item vinculado:', errInfo)
          }
        }
      })
      .catch((err) => {
        console.error('Erro ao buscar dados atualizados da conta:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar os dados da conta',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                if (node?.id) {
                  setFetchingAccount(true)
                  planoContasService
                    .getById(node.id)
                    .then((retried) => {
                      setAccountData(retried)
                      setNome(retried.nome || '')
                      setOrdem(String(retried.ordem ?? 1))
                      setHabilitaCompromissos(Boolean(retried.habilita_compromissos))
                      setCaixaDiario(Boolean(retried.caixa_diario))
                      setHabilitaRecorrenciaState(Boolean(retried.habilita_recorrencia))
                    })
                    .catch((retryErr) => {
                      console.error('Erro no retry de dados da conta:', retryErr)
                    })
                    .finally(() => {
                      setFetchingAccount(false)
                    })
                }
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      })
      .finally(() => {
        if (active) {
          setFetchingAccount(false)
          setLoadingComportamento(false)
        }
      })

    return () => {
      active = false
    }
  }, [open, node])

  // Busca contas elegíveis para novo pai quando o usuário for Administrador
  const fetchEligibleParents = useCallback(async () => {
    if (!open || !node || !isAdmin) return
    const targetNivel = (accountData.nivel || node.nivel) - 1
    if (targetNivel < 1) {
      setEligibleParents([])
      return
    }

    setLoadingEligibleParents(true)
    setEligibleParentsError(null)

    try {
      const allActive = await pb.collection('plano_contas_itens').getFullList<PlanoContasItem>({
        filter: 'ativo = true',
        sort: 'codigo',
      })

      const currentId = node.id
      const contaChaveStr = String(accountData.chave_contabil || node.chave_contabil || '').trim()
      const contaRaiz = contaChaveStr ? contaChaveStr.charAt(0) : ''

      // Mapeamento de id -> item para verificação de descendência
      const itemsMap = new Map<string, PlanoContasItem>()
      allActive.forEach((it) => itemsMap.set(it.id, it))

      const isDescendantOfCurrent = (candidate: PlanoContasItem): boolean => {
        let cursor = (candidate.conta_pai || '').trim()
        const visited = new Set<string>()
        while (cursor) {
          if (cursor === currentId) return true
          if (visited.has(cursor)) break
          visited.add(cursor)
          const anc = itemsMap.get(cursor)
          cursor = anc && anc.conta_pai ? anc.conta_pai.trim() : ''
        }
        return false
      }

      const filtered = allActive.filter((it) => {
        if (it.id === currentId) return false
        if (it.tipo !== 'Sintetica') return false
        if (Number(it.nivel) !== targetNivel) return false

        const paiChaveStr = String(it.chave_contabil || '').trim()
        const paiRaiz = paiChaveStr ? paiChaveStr.charAt(0) : ''
        if (!contaRaiz || !paiRaiz || contaRaiz !== paiRaiz) return false

        if (isDescendantOfCurrent(it)) return false

        return true
      })

      setEligibleParents(filtered)
    } catch (err: unknown) {
      console.error('Erro ao buscar pais elegíveis:', err)
      setEligibleParentsError('Não foi possível carregar as contas pai elegíveis.')
    } finally {
      setLoadingEligibleParents(false)
    }
  }, [open, node, isAdmin, accountData.nivel, accountData.chave_contabil])

  useEffect(() => {
    if (open && isAdmin && (accountData.nivel || node.nivel) > 1) {
      void fetchEligibleParents()
    }
  }, [open, isAdmin, accountData.nivel, node.nivel, fetchEligibleParents])

  // Determina se a conta é analítica
  const isAnalitica =
    accountData.tipo === 'Analitica' || (!accountData.tipo && accountData.nivel === 4)

  // Natureza e Grupo derivados pelo mapeamento fixo (com fallback para os dados do nó)
  const mapped = accountData.chave_contabil
    ? MAPEAMENTO_CHAVE_CONTABIL[accountData.chave_contabil]
    : undefined
  const displayNatureza = mapped?.natureza || accountData.natureza || '—'
  const displayGrupo = mapped?.grupo || accountData.grupo || '—'

  // Handlers para ações de grupo (contas sintéticas)
  const handleConfirmHabilitarGrupo = async () => {
    setRunningGroupAction(true)
    try {
      const res = await habilitarCompromissosPorGrupo(accountData.codigo)
      toast({
        title: `${res.atualizados} contas habilitadas para compromissos.`,
      })
      setConfirmHabilitarOpen(false)
    } catch {
      toast({
        variant: 'destructive',
        title: 'Nao foi possivel habilitar o grupo. Tente novamente.',
      })
    } finally {
      setRunningGroupAction(false)
    }
  }

  const handleConfirmDesabilitarGrupo = async () => {
    setRunningGroupAction(true)
    try {
      const res = await desabilitarCompromissosPorGrupo(accountData.codigo)
      toast({
        title: `${res.atualizados} contas desabilitadas para compromissos.`,
      })
      setConfirmDesabilitarOpen(false)
    } catch {
      toast({
        variant: 'destructive',
        title: 'Nao foi possivel desabilitar o grupo. Tente novamente.',
      })
    } finally {
      setRunningGroupAction(false)
    }
  }

  // Handlers para ações de Recorrência (chamada imediata via endpoint enable-recorrencia)
  const handleToggleRecorrencia = async (nextVal: boolean) => {
    const prevVal = habilitaRecorrenciaState
    setHabilitaRecorrenciaState(nextVal)
    setRunningRecorrenciaAction('toggle')
    try {
      await enableRecorrencia(accountData.id, nextVal)
      setAccountData((prev) => ({
        ...prev,
        habilita_recorrencia: nextVal,
      }))
      toast({
        title: 'Recorrência atualizada com sucesso',
      })
    } catch (err: unknown) {
      setHabilitaRecorrenciaState(prevVal)
      toast({
        variant: 'destructive',
        title: extrairMensagemErro(err) || 'Não foi possível alterar a recorrência da conta.',
      })
    } finally {
      setRunningRecorrenciaAction(null)
    }
  }

  const handleRecorrenciaGrupo = async (habilitar: boolean) => {
    const actionKey = habilitar ? 'enableGroup' : 'disableGroup'
    setRunningRecorrenciaAction(actionKey)
    try {
      await enableRecorrencia(accountData.id, habilitar)
      setHabilitaRecorrenciaState(habilitar)
      setAccountData((prev) => ({
        ...prev,
        habilita_recorrencia: habilitar,
      }))
      toast({
        title: habilitar
          ? 'Recorrência habilitada para o grupo'
          : 'Recorrência desabilitada para o grupo',
      })
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível alterar a recorrência da conta.'
      toast({
        variant: 'destructive',
        title: errorMsg,
      })
    } finally {
      setRunningRecorrenciaAction(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!nome.trim()) {
      setFormError('O nome da conta é obrigatório.')
      return
    }

    if (nome.trim().length > 120) {
      setFormError('O nome da conta deve ter no máximo 120 caracteres.')
      return
    }

    const showUnidadePadrao = (accountData.nivel ?? 1) > 1

    const isN4 = accountData.nivel === 4 || isAnalitica
    const parentChanged = isAdmin && selectedParentId !== (accountData.conta_pai || '')

    if (parentChanged && !confirmMoveChecked) {
      setFormError('Confirme a reclassificação de lançamentos históricos antes de salvar.')
      return
    }

    const payload: UpdatePlanoContaDTO & {
      unidade_padrao?: string | null
      habilita_compromissos?: boolean
      comportamento_item?: ComportamentoItem | null
      comportamento_detalhe?: string
      conta_pai?: string | null
    } = {
      nome: nome.trim(),
      ordem: ordem ? Number(ordem) : 1,
      habilita_compromissos: habilitaCompromissos,
      // Flag de gestao do Caixa Diario (Fabio, 09/12/2026): decide se a conta aparece
      // no plano restrito do caixa. Vive na propria conta, junto dos outros toggles.
      caixa_diario: caixaDiario,
      unidade_padrao: showUnidadePadrao ? (unidadePadraoId ? unidadePadraoId : null) : null,
      // CORRIGIDO EM 19/11/2026 (Fábio, caso 4030461 Gelo): o campo NUNCA vai
      // vazio. Conta N4 sem comportamento É "sem_item" — é assim que a tela já
      // o exibe (`|| 'sem_item'`). Enviar `''` gravava o campo nulo e o select
      // reabria em branco, dando a impressão de que o salvamento não funcionou.
      comportamento_item: isN4 ? comportamentoItem || 'sem_item' : undefined,
      comportamento_detalhe: isN4 ? comportamentoDetalhe?.trim() || undefined : undefined,
      galho: isN4
        ? GALHO_POR_COMPORTAMENTO[(comportamentoItem || 'sem_item') as ComportamentoItem]
        : undefined,
      destinado_venda: isN4 ? destinadoVenda : undefined,
      participa_ft: isN4 ? participaFt : undefined,
      controla_estoque: isN4 ? controlaEstoque : undefined,
      apura_custo_medio: isN4 ? apuraCustoMedio : undefined,
      habilita_lancamentos: isN4 ? habilitaLancamentos : undefined,
      conta_pai: parentChanged ? selectedParentId : undefined,
    }

    setSubmitting(true)
    try {
      await onSubmit(accountData.id, payload as UpdatePlanoContaDTO)
    } catch (err: unknown) {
      // CORRIGIDO EM 12/11/2026: a versão anterior SOBRESCREVIA a mensagem do
      // servidor com um texto genérico ("Não foi possível salvar a alteração de
      // comportamento. Tente novamente."), e a causa real — as Regras do Tronco,
      // que explicam exatamente o que fazer — nunca chegava à tela. Medido no
      // caso 3012101 Basílico MP: o guard respondia 400 com a instrução correta e
      // o operador via apenas "Tente novamente".
      const rawMsg = getErrorMessage(err)
      const isGeneric =
        !rawMsg ||
        rawMsg === 'An unexpected error occurred.' ||
        rawMsg.toLowerCase().includes('failed to fetch')
      const displayMsg = !isGeneric ? rawMsg : 'Não foi possível salvar a conta.'

      setComportamentoError(null)
      setFormError(displayMsg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[1380px] w-[95vw] max-w-[95vw] bg-card rounded-xl shadow-2xl p-0 border border-border overflow-hidden animate-in fade-in-0 zoom-in-95 duration-200 max-h-[95vh] flex flex-col"
        aria-describedby="edit-conta-description"
      >
        {/* Header: padding 20px, border-bottom 1px solid --border, Título "Editar Conta" */}
        <DialogHeader className="px-6 py-3.5 border-b border-border text-left relative shrink-0">
          <DialogTitle className="text-[1.125rem] font-bold text-foreground">
            Editar Conta
          </DialogTitle>
          <DialogDescription id="edit-conta-description" className="sr-only">
            Edite as informações da conta selecionada.
          </DialogDescription>
        </DialogHeader>

        {/* Body: padding com scroll */}
        <div className="p-4 sm:px-6 sm:py-4 overflow-y-auto overflow-x-hidden flex-1 space-y-2">
          {formError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <form id="edit-conta-form" onSubmit={handleSubmit} className="space-y-2">
            {/* Bloco de Propriedades Somente Leitura */}
            <div className="space-y-2.5 bg-muted/20 border border-dashed border-border rounded-lg p-3 sm:p-3.5">
              <span className="text-[0.6875rem] font-semibold text-muted-foreground uppercase tracking-wider block">
                PROPRIEDADES SOMENTE LEITURA
              </span>

              {fetchingAccount ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="space-y-1.5">
                      <Skeleton className="h-3.5 w-24" />
                      <Skeleton className="h-8 w-full rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {/* Código */}
                  <div className="min-w-0">
                    <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                      Código
                    </label>
                    <div className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center font-mono cursor-default select-none truncate">
                      <span className="truncate">{accountData.codigo}</span>
                    </div>
                  </div>

                  {/* Chave Contábil */}
                  <div className="min-w-0">
                    <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                      Chave Contábil
                    </label>
                    <div
                      className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate"
                      title={`${accountData.chave_contabil} — ${accountData.chave_nome}`}
                    >
                      <span className="truncate">
                        {accountData.chave_contabil} — {accountData.chave_nome}
                      </span>
                    </div>
                  </div>

                  {/* Nível e Tipo */}
                  <div className="min-w-0">
                    <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                      Nível e Tipo
                    </label>
                    <div className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate">
                      <span className="truncate">
                        N{accountData.nivel} /{' '}
                        {accountData.tipo || (accountData.nivel === 4 ? 'Analitica' : 'Sintetica')}
                      </span>
                    </div>
                  </div>

                  {/* Conta Pai */}
                  <div className="min-w-0">
                    <label
                      className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1 truncate"
                      title={
                        isAdmin && (accountData.nivel || node.nivel) > 1
                          ? 'Conta Pai (Alterável por Administrador)'
                          : 'Conta Pai'
                      }
                    >
                      Conta Pai{' '}
                      {isAdmin && (accountData.nivel || node.nivel) > 1
                        ? '(Alterável por Administrador)'
                        : ''}
                    </label>
                    {isAdmin && (accountData.nivel || node.nivel) > 1 ? (
                      /* Administrador: Seletor pesquisável de pais elegíveis com 4 estados UX */
                      <div>
                        {loadingEligibleParents ? (
                          <div className="h-8 rounded-lg border border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center gap-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                            <span className="truncate">Carregando pais elegíveis...</span>
                          </div>
                        ) : eligibleParentsError ? (
                          <div className="flex items-center gap-2">
                            <div className="h-8 flex-1 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs px-2.5 flex items-center truncate">
                              <span className="truncate">{eligibleParentsError}</span>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void fetchEligibleParents()}
                              className="h-8 text-xs shrink-0 border-destructive/30 text-destructive hover:bg-destructive/10 px-2"
                            >
                              <RefreshCw className="w-3.5 h-3.5 mr-1" />
                              Tentar
                            </Button>
                          </div>
                        ) : (
                          <Popover open={parentSelectOpen} onOpenChange={setParentSelectOpen}>
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                role="combobox"
                                aria-expanded={parentSelectOpen}
                                disabled={submitting || fetchingAccount}
                                className="w-full h-8 justify-between font-normal text-left text-xs sm:text-sm bg-background border-border hover:bg-muted/10 truncate px-3"
                              >
                                <span className="truncate">
                                  {(() => {
                                    if (selectedParentId) {
                                      const found = eligibleParents.find(
                                        (p) => p.id === selectedParentId,
                                      )
                                      if (found) {
                                        return `${found.codigo} — ${found.nome}`
                                      }
                                      if (
                                        selectedParentId === accountData.conta_pai &&
                                        accountData.conta_pai_nome
                                      ) {
                                        return `${accountData.conta_pai_codigo} — ${accountData.conta_pai_nome}`
                                      }
                                      return `Conta pai: ${selectedParentId}`
                                    }
                                    return 'Selecione uma conta pai...'
                                  })()}
                                </span>
                                <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[340px] sm:w-[380px] p-0" align="start">
                              <Command>
                                <CommandInput placeholder="Buscar por código ou nome..." />
                                <CommandList>
                                  {eligibleParents.length === 0 ? (
                                    <CommandEmpty className="py-4 px-3 text-center text-xs text-muted-foreground">
                                      Nenhum pai elegível foi encontrado. O pai deve ser criado
                                      primeiro.
                                    </CommandEmpty>
                                  ) : (
                                    <CommandGroup heading="Pais Elegíveis (Nível imediatamente acima)">
                                      {/* Pai atual se não estiver nos elegíveis */}
                                      {accountData.conta_pai &&
                                        !eligibleParents.some(
                                          (p) => p.id === accountData.conta_pai,
                                        ) && (
                                          <CommandItem
                                            value={`${accountData.conta_pai_codigo} ${accountData.conta_pai_nome} atual`}
                                            onSelect={() => {
                                              setSelectedParentId(accountData.conta_pai || '')
                                              setParentSelectOpen(false)
                                            }}
                                            className="text-xs cursor-pointer"
                                          >
                                            <Check
                                              className={cn(
                                                'mr-2 h-4 w-4',
                                                selectedParentId === accountData.conta_pai
                                                  ? 'opacity-100 text-primary'
                                                  : 'opacity-0',
                                              )}
                                            />
                                            <span className="font-mono mr-1.5">
                                              {accountData.conta_pai_codigo}
                                            </span>
                                            <span className="truncate">
                                              {accountData.conta_pai_nome}
                                            </span>
                                            <span className="ml-auto text-[0.6875rem] text-muted-foreground/60">
                                              (atual)
                                            </span>
                                          </CommandItem>
                                        )}
                                      {eligibleParents.map((parent) => {
                                        const isCurrent = parent.id === accountData.conta_pai
                                        const isSelected = parent.id === selectedParentId
                                        return (
                                          <CommandItem
                                            key={parent.id}
                                            value={`${parent.codigo} ${parent.nome}`}
                                            onSelect={() => {
                                              setSelectedParentId(parent.id)
                                              setParentSelectOpen(false)
                                            }}
                                            className="text-xs cursor-pointer"
                                          >
                                            <Check
                                              className={cn(
                                                'mr-2 h-4 w-4',
                                                isSelected
                                                  ? 'opacity-100 text-primary'
                                                  : 'opacity-0',
                                              )}
                                            />
                                            <span className="font-mono mr-1.5">
                                              {parent.codigo}
                                            </span>
                                            <span className="truncate">{parent.nome}</span>
                                            {isCurrent && (
                                              <span className="ml-auto text-[0.6875rem] text-muted-foreground/60">
                                                (atual)
                                              </span>
                                            )}
                                          </CommandItem>
                                        )
                                      })}
                                    </CommandGroup>
                                  )}
                                </CommandList>
                              </Command>
                            </PopoverContent>
                          </Popover>
                        )}
                      </div>
                    ) : (
                      /* Não-administrador ou Nível 1: read-only exatamente como antes */
                      <div
                        className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center truncate cursor-default select-none"
                        title={
                          accountData.conta_pai_nome
                            ? `${accountData.conta_pai_codigo} — ${accountData.conta_pai_nome}`
                            : 'Nenhuma (Raiz)'
                        }
                      >
                        <span className="truncate">
                          {accountData.conta_pai_nome
                            ? `${accountData.conta_pai_codigo} — ${accountData.conta_pai_nome}`
                            : 'Nenhuma (Raiz)'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Natureza */}
                  <div className="min-w-0">
                    <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                      Natureza
                    </label>
                    <div
                      className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate"
                      title={displayNatureza}
                    >
                      <span className="truncate">{displayNatureza}</span>
                    </div>
                  </div>

                  {/* Grupo */}
                  <div className="min-w-0">
                    <label className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1">
                      Grupo
                    </label>
                    <div
                      className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs sm:text-sm px-3 flex items-center cursor-default select-none truncate"
                      title={displayGrupo}
                    >
                      <span className="truncate">{displayGrupo}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Campos Editáveis em Grid: Nome da Conta, Ordem de Exibição e Unidade Padrão compartilhando uma única linha de 3 colunas (redução em ~60% de largura individual) */}
            <div
              className={cn(
                'grid gap-4',
                accountData.nivel > 1 ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2',
              )}
            >
              {/* Nome da Conta */}
              <div className="min-w-0">
                <Label
                  htmlFor="edit-nome"
                  className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                >
                  Nome da Conta *
                </Label>
                <Input
                  id="edit-nome"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={120}
                  required
                  disabled={submitting || fetchingAccount}
                  placeholder="Informe o nome da conta"
                  className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus-visible:ring-0 focus-visible:border-primary"
                />
              </div>

              {/* Ordem de Exibição */}
              <div className="min-w-0">
                <Label
                  htmlFor="edit-ordem"
                  className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                >
                  Ordem de Exibição
                </Label>
                <Input
                  id="edit-ordem"
                  type="number"
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value)}
                  disabled={submitting || fetchingAccount}
                  placeholder="1"
                  className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus-visible:ring-0 focus-visible:border-primary"
                />
              </div>

              {/* Unidade Padrão: exibida para contas com nível > 1 (N2, N3 e N4) */}
              {accountData.nivel > 1 && (
                <div className="min-w-0">
                  <Label
                    htmlFor="edit-unidade"
                    className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                  >
                    Unidade Padrão
                  </Label>
                  {loadingUnidades ? (
                    <div className="h-8 rounded-lg border border-border bg-muted/20 text-muted-foreground text-sm px-3 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Carregando unidades...</span>
                    </div>
                  ) : unidades.length === 0 ? (
                    <div className="h-8 rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground text-xs px-3 flex items-center">
                      Nenhuma unidade cadastrada
                    </div>
                  ) : (
                    <Select
                      value={unidadePadraoId || 'none'}
                      onValueChange={(val) => setUnidadePadraoId(val === 'none' ? '' : val)}
                      disabled={submitting || fetchingAccount}
                    >
                      <SelectTrigger
                        id="edit-unidade"
                        className="h-8 rounded-lg border border-border bg-background text-sm px-3 min-w-0 focus:ring-0 focus:border-primary"
                      >
                        <SelectValue placeholder="Nenhuma (sem unidade)" />
                      </SelectTrigger>
                      <SelectContent className="max-h-[220px]">
                        <SelectItem value="none" className="text-sm italic text-muted-foreground">
                          Nenhuma (sem unidade)
                        </SelectItem>
                        {unidades.map((u) => (
                          <SelectItem key={u.id} value={u.id} className="text-sm">
                            {u.sigla} — {u.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>

            {/* Toggle de Compromissos: apenas para contas SEM ITEM.
                (Fábio, 14/11/2026) Uma conta que representa insumo ou produto é
                alimentada por compra, produção ou venda — compromisso e recorrência
                não se aplicam. Nas 146 preparadas e 367 insumos nunca foram ligados.
                Em `sem_item` continuam disponíveis: lá são usados (29 e 37 contas). */}
            {/* FIX v0.0.1958: neste componente comportamentoItem é ComportamentoItem
                (nunca '') — comparar com '' não tem sobreposição de tipos. */}
            {!isAnalitica && comportamentoItem === 'sem_item' && (
              <div className="pt-2 border-t border-border/60">
                <div className="p-3.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-3 min-h-[44px]">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <Label
                        htmlFor="toggle-compromissos"
                        className="text-sm font-semibold text-foreground cursor-pointer block"
                      >
                        Habilitar para Compromissos
                      </Label>
                      <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed">
                        Permite vincular compromissos a esta conta
                      </p>
                    </div>
                    <Switch
                      id="toggle-compromissos"
                      checked={habilitaCompromissos}
                      onCheckedChange={setHabilitaCompromissos}
                      disabled={submitting || fetchingAccount}
                      aria-label="Habilitar para Compromissos"
                      className="shrink-0"
                    />
                  </div>

                  {!isAnalitica && (
                    <div className="space-y-2 pt-3 mt-3 border-t border-border/40">
                      <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed">
                        Para contas sintéticas, habilitar ou desabilitar subcontas filhas:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label="Habilitar grupo para compromissos"
                          disabled={runningGroupAction || submitting || fetchingAccount}
                          onClick={() => setConfirmHabilitarOpen(true)}
                          className="min-h-[38px] flex-1 justify-center text-xs font-medium"
                        >
                          {runningGroupAction ? (
                            <Loader2 className="w-4 h-4 animate-spin mr-2" />
                          ) : null}
                          Habilitar Grupo
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label="Desabilitar grupo para compromissos"
                          disabled={runningGroupAction || submitting || fetchingAccount}
                          onClick={() => setConfirmDesabilitarOpen(true)}
                          className="min-h-[38px] flex-1 justify-center text-xs font-medium text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/10"
                        >
                          {runningGroupAction ? (
                            <Loader2 className="w-4 h-4 animate-spin mr-2" />
                          ) : null}
                          Desabilitar Grupo
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Recorrência para contas de nível 3 (sintéticas): a seção Classificação só existe para analíticas */}
            {!isAnalitica && (accountData.nivel ?? node.nivel) === 3 && (
              <div className="pt-2 border-t border-border/60">
                <div className="p-3.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors flex flex-col gap-2">
                  {fetchingAccount ? (
                    <div className="space-y-1">
                      <Skeleton className="h-4 w-36" />
                      <Skeleton className="h-3 w-48" />
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3 min-h-[44px]">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor="toggle-recorrencia"
                            className="text-sm font-semibold text-foreground cursor-pointer"
                          >
                            Habilitar para Recorrência
                          </Label>
                          <Badge
                            variant={habilitaRecorrenciaState ? 'default' : 'secondary'}
                            className="text-[0.6875rem] font-medium px-2 py-0.5 pointer-events-none"
                          >
                            {habilitaRecorrenciaState ? 'Habilitada' : 'Não habilitada'}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {runningRecorrenciaAction === 'toggle' && (
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                        )}
                        <Switch
                          id="toggle-recorrencia"
                          checked={habilitaRecorrenciaState}
                          onCheckedChange={(checked) => void handleToggleRecorrencia(checked)}
                          disabled={
                            runningRecorrenciaAction !== null || submitting || fetchingAccount
                          }
                          aria-label="Habilitar para Recorrência"
                        />
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed">
                    Ao habilitar, a recorrência também será aplicada a todas as subcontas filhas.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4">
              {/* Bloco de Confirmação Inline para Movimentação de Pai por Administrador */}
              {isAdmin &&
                selectedParentId &&
                selectedParentId !== (accountData.conta_pai || '') && (
                  <div
                    aria-live="polite"
                    className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 space-y-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-1 text-xs">
                        <span className="font-bold text-sm block text-amber-950 dark:text-amber-100">
                          Reclassificação de Lançamentos Históricos
                        </span>
                        <p className="leading-relaxed">
                          Mover esta conta para outro pai reclassifica os lançamentos históricos
                          vinculados a ela.
                        </p>
                        <div className="pt-1 space-y-0.5 font-medium">
                          <div>
                            <span className="text-muted-foreground">Pai atual:</span>{' '}
                            <strong>
                              {accountData.conta_pai_nome
                                ? `${accountData.conta_pai_codigo} — ${accountData.conta_pai_nome}`
                                : 'Nenhum (Raiz)'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Novo pai:</span>{' '}
                            <strong>
                              {(() => {
                                const novo = eligibleParents.find((p) => p.id === selectedParentId)
                                return novo ? `${novo.codigo} — ${novo.nome}` : selectedParentId
                              })()}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 pt-2 border-t border-amber-500/20">
                      <Checkbox
                        id="confirm-move-parent"
                        checked={confirmMoveChecked}
                        onCheckedChange={(checked) => setConfirmMoveChecked(Boolean(checked))}
                        disabled={submitting}
                        className="data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                      />
                      <Label
                        htmlFor="confirm-move-parent"
                        className="text-xs font-semibold cursor-pointer select-none text-foreground"
                      >
                        Estou ciente de que esta alteração reclassifica lançamentos históricos
                        vinculados a esta conta
                      </Label>
                    </div>
                  </div>
                )}

              {/* Seção Comportamento do item: renderizada somente quando o nível da conta é 4 (Analítica) */}
              {isAnalitica && (
                <div className="pt-2 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[0.875rem] font-bold text-foreground">
                      Comportamento do item
                    </h4>
                    {loadingComportamento && (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                        <span>Carregando comportamento...</span>
                      </div>
                    )}
                  </div>

                  {loadingComportamento ? (
                    <div className="p-4 rounded-lg bg-muted/20 border border-border/50 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span>Carregando dados de comportamento...</span>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="min-w-0">
                          <Label
                            htmlFor="edit-comportamento-select"
                            className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                          >
                            Comportamento
                          </Label>
                          <Select
                            value={comportamentoItem}
                            onValueChange={(val) => {
                              const comp = val as ComportamentoItem
                              setComportamentoItem(comp)
                              setComportamentoError(null)
                              const autoGalho = comp ? GALHO_POR_COMPORTAMENTO[comp] : ''
                              setGalho(autoGalho)
                              if (autoGalho === 'conta_contabil') {
                                setDestinadoVenda(false)
                                setParticipaFt(false)
                                setControlaEstoque(false)
                              } else if (autoGalho === 'insumo') {
                                setDestinadoVenda(false)
                              }
                              // DEFAULTS ao trocar de comportamento (Fábio, 08/12/2026):
                              // participa_ft nasce DESMARCADO no galho de produto.
                              // Ver comentário no formulário de criação.
                              if (comp === 'produto_venda' || comp === 'produto_revenda') {
                                setParticipaFt(false)
                              }
                              // DEFAULTS do PRODUTO PREPARADO (Fábio, 14/11/2026) —
                              // ver comentário no formulário de criação.
                              if (comp === 'produto_preparado') {
                                setDestinadoVenda(true)
                                setControlaEstoque(false)
                                setParticipaFt(false)
                              }
                            }}
                            disabled={submitting || fetchingAccount}
                          >
                            <SelectTrigger
                              id="edit-comportamento-select"
                              className={cn(
                                'h-8 rounded-lg border border-border bg-background text-sm px-3 focus:ring-0 focus:border-primary',
                                comportamentoError
                                  ? 'border-destructive focus:border-destructive'
                                  : '',
                              )}
                            >
                              <SelectValue placeholder="Selecione o comportamento..." />
                            </SelectTrigger>
                            <SelectContent className="max-h-[240px]">
                              {COMPORTAMENTO_ITEM_OPCOES.map((opt) => (
                                <SelectItem key={opt.valor} value={opt.valor} className="text-sm">
                                  {opt.rotulo}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {comportamentoError ? (
                            <p className="text-[0.6875rem] text-destructive mt-1 font-medium truncate">
                              {comportamentoError}
                            </p>
                          ) : (
                            <p className="text-[0.6875rem] text-muted-foreground/45 mt-1 truncate">
                              Este campo define o comportamento do item vinculado a esta conta
                              analítica.
                            </p>
                          )}
                        </div>

                        <div className="min-w-0">
                          <Label
                            htmlFor="edit-comportamento-detalhe"
                            className="block text-[0.8125rem] font-semibold text-muted-foreground mb-1.5"
                          >
                            Detalhes do comportamento (opcional)
                          </Label>
                          <Textarea
                            id="edit-comportamento-detalhe"
                            rows={2}
                            maxLength={200}
                            value={comportamentoDetalhe}
                            onChange={(e) => setComportamentoDetalhe(e.target.value)}
                            placeholder="Nota curta sobre o comportamento do item..."
                            disabled={submitting || fetchingAccount}
                            className="min-h-0 h-14 rounded-lg border border-border bg-background text-sm px-3 py-1.5 placeholder:text-muted-foreground/45 focus-visible:ring-0 focus-visible:border-primary resize-none"
                          />
                        </div>
                      </div>

                      {/* PASSO 4 — AVISO DE ALINHAMENTO DE TIPO */}
                      {/* Caso 1: Comportamento é "Produto preparado com ficha" e o produto vinculado tem tipo diferente de Producao */}
                      {comportamentoItem === 'produto_preparado' &&
                        itemVinculadoInfo?.produto &&
                        itemVinculadoInfo.produto.tipo !== 'Producao' && (
                          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-800 dark:text-amber-300">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              <div className="space-y-0.5">
                                <span className="font-semibold text-amber-900 dark:text-amber-200">
                                  Tipo de produto não corresponde ao comportamento escolhido:
                                </span>
                                <p className="text-xs text-amber-800 dark:text-amber-300">
                                  O produto vinculado atual possui tipo &quot;
                                  {itemVinculadoInfo.produto.tipo || 'Desconhecido'}&quot;, mas o
                                  comportamento exige &quot;Producao&quot;.
                                </p>
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={alinhandoTipo || submitting}
                              onClick={async () => {
                                if (!itemVinculadoInfo?.produto?.id) return
                                setAlinhandoTipo(true)
                                try {
                                  const res = await alinharTipoProdutoParaProducao(
                                    itemVinculadoInfo.produto.id,
                                  )
                                  if (res.sucesso) {
                                    toast({
                                      title: 'Tipo do produto ajustado para Produção com sucesso!',
                                    })
                                    setItemVinculadoInfo((prev) =>
                                      prev && prev.produto
                                        ? {
                                            ...prev,
                                            produto: { ...prev.produto, tipo: 'Producao' },
                                          }
                                        : prev,
                                    )
                                  } else {
                                    toast({
                                      variant: 'destructive',
                                      title:
                                        res.motivo || 'Não foi possível alinhar o tipo do produto.',
                                    })
                                  }
                                } catch (errAlign) {
                                  console.error('Erro ao alinhar tipo:', errAlign)
                                  toast({
                                    variant: 'destructive',
                                    title: 'Não foi possível alinhar o tipo do produto.',
                                  })
                                } finally {
                                  setAlinhandoTipo(false)
                                }
                              }}
                              className="h-8 px-3 text-xs font-medium border-amber-500/40 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200 shrink-0 self-start sm:self-center"
                            >
                              {alinhandoTipo ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                              ) : null}
                              Alinhar tipo para Produção
                            </Button>
                          </div>
                        )}

                      {/* Caso 2: Comportamento é "Insumo com estoque" e o item vinculado vive em produtos */}
                      {comportamentoItem === 'insumo_estoque' &&
                        (accountData.origem_tipo === 'produto' ||
                          (itemVinculadoInfo?.produto && !itemVinculadoInfo?.sku)) && (
                          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs flex items-start gap-2.5 text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <span className="font-semibold text-amber-900 dark:text-amber-200">
                                Conversão de PRODUTO → INSUMO
                              </span>
                              <p className="text-xs text-amber-800 dark:text-amber-300">
                                Esta conta está vinculada a um <strong>produto ativo</strong>. Um
                                item não vira outro (um item, um código) — mas a conversão é
                                permitida quando o item <strong>nunca teve uso real</strong>.
                                <br />
                                <br />
                                <strong>
                                  Clique em &quot;Converter produto em insumo&quot;
                                </strong> e
                                ela executa os 3 passos de uma vez, <strong>revertendo tudo</strong>{' '}
                                se algo falhar:
                                <br />
                                <strong>1.</strong> desativa o produto;
                                <br />
                                <strong>2.</strong> salva esta conta como &quot;Insumo com
                                estoque&quot;;
                                <br />
                                <strong>3.</strong> garante o insumo (SKU) ativo apontando para esta
                                conta.
                                <br />
                                <br />🚫 <strong>A conversão é recusada</strong> se o item tiver
                                venda ou movimentação de estoque — o histórico pertence ao produto e
                                o certo é <strong>criar uma conta nova</strong>.
                              </p>
                              {itemVinculadoInfo?.produto?.id && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={async () => {
                                    setConvertendoProduto(true)
                                    setComportamentoError(null)
                                    setFormError(null)
                                    try {
                                      const r = await converterProdutoParaInsumo({
                                        conta: accountData,
                                        produtoId: itemVinculadoInfo.produto!.id,
                                        comportamentoItem,
                                        overrides: {
                                          nome: nome.trim() || undefined,
                                          // Fora do handleSubmit o `parentChanged` não existe:
                                          // recalcular aqui é a forma correta de preservar a
                                          // eventual troca de pai que o operador fez na tela.
                                          conta_pai:
                                            isAdmin &&
                                            selectedParentId !== (accountData.conta_pai || '')
                                              ? selectedParentId
                                              : undefined,
                                          habilita_compromissos: habilitaCompromissos,
                                          destinado_venda: destinadoVenda,
                                          participa_ft: participaFt,
                                          controla_estoque: controlaEstoque,
                                          apura_custo_medio: apuraCustoMedio,
                                          habilita_lancamentos: habilitaLancamentos,
                                          comportamento_detalhe:
                                            comportamentoDetalhe?.trim() || undefined,
                                          // showUnidadePadrao vive no escopo de handleSubmit;
                                          // aqui a condição equivalente é recalculada.
                                          unidade_padrao:
                                            (accountData.nivel ?? 1) > 1
                                              ? unidadePadraoId || null
                                              : undefined,
                                          ordem: ordem ? Number(ordem) : undefined,
                                        },
                                      })
                                      toast({
                                        title: 'Produto convertido em insumo com sucesso.',
                                        description: `${r.totalMovimentos} movimento(s) de estoque relido(s) · SKU ${r.skuCodigo} vinculado.`,
                                      })
                                      onOpenChange(false)
                                      await onSaved?.()
                                    } catch (errConv) {
                                      const m = getErrorMessage(errConv)
                                      setComportamentoError(
                                        m || 'Não foi possível concluir a conversão.',
                                      )
                                    } finally {
                                      setConvertendoProduto(false)
                                    }
                                  }}
                                  disabled={convertendoProduto}
                                  className="mt-1 h-8 px-3 text-xs font-medium border-amber-600/50 hover:bg-amber-500/20 text-amber-900 dark:text-amber-200"
                                >
                                  {convertendoProduto ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                  ) : null}
                                  Converter produto em insumo
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                    </>
                  )}
                </div>
              )}

              {/* FLAG DE GESTAO DO CAIXA DIARIO (Fabio, 09/12/2026).
                  Fica FORA da matriz do tronco de proposito: e decisao de gestao
                  (o que aparece no plano restrito do caixa), nao comportamento de item. */}
              {isAnalitica && (
                <div className="md:col-span-2 pt-2 border-t border-border/60">
                  <div className="p-3.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors">
                    <div className="flex items-start justify-between gap-3 min-h-[44px]">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor="edit-switch-caixa-diario"
                            className="text-sm font-semibold text-foreground cursor-pointer"
                          >
                            Exibir no Caixa Diário
                          </Label>
                          <Badge
                            variant={caixaDiario ? 'default' : 'secondary'}
                            className="text-[0.6875rem] font-medium px-2 py-0.5 pointer-events-none"
                          >
                            {caixaDiario ? 'No caixa' : 'Fora do caixa'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed">
                          Disponibiliza esta conta no plano restrito do Caixa Diário
                        </p>
                      </div>
                      <Switch
                        id="edit-switch-caixa-diario"
                        checked={caixaDiario}
                        onCheckedChange={setCaixaDiario}
                        disabled={submitting || fetchingAccount}
                        aria-label="Exibir no Caixa Diário"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Seção Classificação: renderizada APENAS quando nivel === 4 && tipo === 'Analitica' */}
              {isAnalitica && (
                <div className="md:col-span-2 pt-2.5 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[0.875rem] font-bold text-foreground">Classificação</h4>
                  </div>

                  {fetchingAccount ? (
                    <div className="space-y-3 p-4 rounded-lg bg-muted/20 border border-border/50">
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-20" />
                        <Skeleton className="h-10 w-full rounded-lg" />
                      </div>
                      <div className="space-y-3 pt-2">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="flex items-center justify-between gap-4">
                            <div className="space-y-1">
                              <Skeleton className="h-3.5 w-32" />
                              <Skeleton className="h-3 w-56" />
                            </div>
                            <Skeleton className="h-6 w-11 rounded-full" />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Grid de classificação */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {GALHO_SWITCHES.map((sw) => {
                          const isDestinado = sw.campo === 'destinado_venda'
                          const isParticipaFt = sw.campo === 'participa_ft'
                          const isControlaEstoque = sw.campo === 'controla_estoque'
                          const isHabilitaLanc = sw.campo === 'habilita_lancamentos'

                          // Switches dependentes desabilitados até um comportamento ser escolhido
                          const isDependentField = isDestinado || isParticipaFt || isControlaEstoque
                          const isAwaitingComportamento = !comportamentoItem && isDependentField

                          // MATRIZ DO TRONCO (11/11/2026) — mesmo tratamento do criar.
                          // Antes: triângulo de `if` cobrindo só sem_item e insumo_estoque.
                          // Agora: a tabela MATRIZ_TRONCO governa; null = livre.
                          // QUEM MANDA É O TOGGLE (Fábio, 09/12/2026).
                          // A matriz é o DESENHO; o valor gravado pelo operador é
                          // soberano. O switch lê o banco e é editável — era isto que
                          // fazia a conta 3012807 (Lenha) aparecer ON com o banco em
                          // false, sem o operador poder corrigir.
                          const shouldShowTooltip = isAwaitingComportamento
                          const isSwitchDisabled =
                            submitting || fetchingAccount || shouldShowTooltip

                          const tooltipText = GALHO_TOOLTIP_DESABILITADO

                          const valorEstado =
                            sw.campo === 'destinado_venda'
                              ? destinadoVenda
                              : sw.campo === 'participa_ft'
                                ? participaFt
                                : sw.campo === 'controla_estoque'
                                  ? controlaEstoque
                                  : sw.campo === 'apura_custo_medio'
                                    ? apuraCustoMedio
                                    : habilitaLancamentos
                          // O switch mostra o ESTADO REAL da conta (o banco), nunca a matriz.
                          const checkedValue = valorEstado

                          const handleCheckedChange = (val: boolean) => {
                            if (sw.campo === 'destinado_venda') setDestinadoVenda(val)
                            else if (sw.campo === 'participa_ft') setParticipaFt(val)
                            else if (sw.campo === 'controla_estoque') setControlaEstoque(val)
                            else if (sw.campo === 'apura_custo_medio') setApuraCustoMedio(val)
                            else if (sw.campo === 'habilita_lancamentos') {
                              setHabilitaLancamentos(val)
                            }
                          }

                          const switchElement = (
                            <Switch
                              id={`edit-switch-${sw.campo}`}
                              checked={checkedValue}
                              onCheckedChange={handleCheckedChange}
                              disabled={isSwitchDisabled}
                              aria-label={sw.rotulo}
                              aria-description={sw.descricao}
                            />
                          )

                          return (
                            <div
                              key={sw.campo}
                              className="flex items-start justify-between gap-2 py-2 px-2.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors"
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <Label
                                  htmlFor={`edit-switch-${sw.campo}`}
                                  className="text-[0.8125rem] font-semibold text-foreground cursor-pointer block"
                                >
                                  {sw.rotulo}
                                </Label>
                                <p className="text-[0.6875rem] text-muted-foreground/45 leading-tight line-clamp-1">
                                  {sw.descricao}
                                </p>
                              </div>

                              {shouldShowTooltip ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span tabIndex={0} className="inline-flex cursor-not-allowed">
                                      {switchElement}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top">{tooltipText}</TooltipContent>
                                </Tooltip>
                              ) : (
                                switchElement
                              )}
                            </div>
                          )
                        })}

                        {/* Toggle de Compromissos: linha 3, coluna 2 do grid da Classificação */}
                        {/* COMPROMISSOS E RECORRÊNCIA NÃO SE APLICAM A CONTA COM ITEM
                            (Fábio, 14/11/2026). São toggles de conta contábil: uma conta que
                            representa insumo/produto já é alimentada por compra, produção ou
                            venda, não por compromisso nem por série de recorrência. Nos 146
                            preparados e nos 367 insumos nunca foram ligados uma única vez.
                            `sem_item` continua livre — lá são usados de verdade (29 e 37 contas). */}
                        <div className="flex items-start justify-between gap-2 py-2 px-2.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors">
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <Label
                              htmlFor="toggle-compromissos"
                              className="text-sm font-semibold text-foreground cursor-pointer block"
                            >
                              Habilitar para Compromissos
                            </Label>
                            <p
                              className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed line-clamp-1"
                              title="Permite vincular compromissos a esta conta"
                            >
                              Permite vincular compromissos a esta conta
                            </p>
                          </div>
                          <Switch
                            id="toggle-compromissos"
                            checked={habilitaCompromissos}
                            onCheckedChange={setHabilitaCompromissos}
                            disabled={submitting || fetchingAccount}
                            aria-label="Habilitar para Compromissos"
                            className="shrink-0"
                          />
                        </div>

                        {/* Bloco Recorrência: 7ª célula dentro da Classificação (linha 4, coluna 1) */}
                        <div className="flex items-start justify-between gap-2 py-2 px-2.5 rounded-lg border border-border/60 bg-muted/10 hover:bg-muted/20 transition-colors">
                          {fetchingAccount ? (
                            <div className="space-y-1 flex-1">
                              <Skeleton className="h-4 w-36" />
                              <Skeleton className="h-3 w-48" />
                            </div>
                          ) : (
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <Label
                                  htmlFor="toggle-recorrencia"
                                  className="text-sm font-semibold text-foreground cursor-pointer"
                                >
                                  Habilitar para Recorrência
                                </Label>
                                <Badge
                                  variant={habilitaRecorrenciaState ? 'default' : 'secondary'}
                                  className="text-[0.6875rem] font-medium px-2 py-0.5 pointer-events-none"
                                >
                                  {habilitaRecorrenciaState ? 'Habilitada' : 'Não habilitada'}
                                </Badge>
                              </div>
                              <p
                                className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed line-clamp-1"
                                title="Permite marcar lançamentos desta conta como recorrentes"
                              >
                                Permite marcar lançamentos desta conta como recorrentes
                              </p>
                            </div>
                          )}
                          <div className="flex items-center gap-2 shrink-0">
                            {runningRecorrenciaAction === 'toggle' && (
                              <Loader2 className="w-4 h-4 animate-spin text-primary" />
                            )}
                            <Switch
                              id="toggle-recorrencia"
                              checked={habilitaRecorrenciaState}
                              onCheckedChange={(checked) => void handleToggleRecorrencia(checked)}
                              disabled={
                                runningRecorrenciaAction !== null || submitting || fetchingAccount
                              }
                              aria-label="Habilitar para Recorrência"
                            />
                          </div>
                        </div>

                        {(accountData.nivel ?? node.nivel) !== 4 && (
                          <div className="sm:col-span-2 space-y-2 pt-3 mt-1 border-t border-border/40">
                            <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40 leading-relaxed">
                              Para contas sintéticas, habilitar ou desabilitar subcontas filhas:
                            </p>
                            <div className="flex flex-col sm:flex-row gap-2 pt-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label="Habilitar Grupo para Recorrência"
                                disabled={
                                  runningRecorrenciaAction !== null || submitting || fetchingAccount
                                }
                                onClick={() => void handleRecorrenciaGrupo(true)}
                                className="min-h-[38px] flex-1 justify-center text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {runningRecorrenciaAction === 'enableGroup' ? (
                                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                                ) : null}
                                Habilitar Grupo
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-label="Desabilitar Grupo para Recorrência"
                                disabled={
                                  runningRecorrenciaAction !== null || submitting || fetchingAccount
                                }
                                onClick={() => void handleRecorrenciaGrupo(false)}
                                className="min-h-[38px] flex-1 justify-center text-xs font-medium text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {runningRecorrenciaAction === 'disableGroup' ? (
                                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                                ) : null}
                                Desabilitar Grupo
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </form>
        </div>

        {/* Footer: padding 20px, border-top 1px solid --border, flex row justify-end, gap 12px */}
        <div className="px-6 py-3.5 border-t border-border flex flex-row justify-end items-center gap-3 shrink-0 bg-card">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-9 px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="edit-conta-form"
            disabled={
              submitting ||
              fetchingAccount ||
              Boolean(
                isAdmin &&
                selectedParentId &&
                selectedParentId !== (accountData.conta_pai || '') &&
                !confirmMoveChecked,
              )
            }
            className="h-9 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Salvar
          </Button>
        </div>

        {/* Diálogo de confirmação: Habilitar Grupo */}
        <AlertDialog open={confirmHabilitarOpen} onOpenChange={setConfirmHabilitarOpen}>
          <AlertDialogContent className="max-w-[480px] w-[90%] p-6 bg-card border border-border rounded-xl shadow-xl">
            <AlertDialogHeader className="space-y-2">
              <AlertDialogTitle className="text-lg font-bold text-foreground">
                Habilitar grupo para compromissos
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-muted-foreground">
                Isso vai habilitar todas as contas analiticas (nivel 4) filhas deste grupo para
                vinculo com compromissos. Deseja continuar?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 mt-4">
              <AlertDialogCancel
                disabled={runningGroupAction}
                className="min-h-[44px] px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30"
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmHabilitarGrupo}
                disabled={runningGroupAction}
                className="min-h-[44px] px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm"
              >
                {runningGroupAction ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Confirmar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Diálogo de confirmação: Desabilitar Grupo */}
        <AlertDialog open={confirmDesabilitarOpen} onOpenChange={setConfirmDesabilitarOpen}>
          <AlertDialogContent className="max-w-[480px] w-[90%] p-6 bg-card border border-border rounded-xl shadow-xl">
            <AlertDialogHeader className="space-y-2">
              <AlertDialogTitle className="text-lg font-bold text-foreground">
                Desabilitar grupo para compromissos
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-muted-foreground">
                Isso vai desabilitar todas as contas analiticas (nivel 4) filhas deste grupo para
                vinculo com compromissos. Deseja continuar?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 mt-4">
              <AlertDialogCancel
                disabled={runningGroupAction}
                className="min-h-[44px] px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30"
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmDesabilitarGrupo}
                disabled={runningGroupAction}
                className="min-h-[44px] px-5 rounded-lg bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold text-sm"
              >
                {runningGroupAction ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                Confirmar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}

const EditContaSheet = EditContaModal
/* =========================================================================
   Diálogo de Confirmação: Desativação de Conta
   ========================================================================= */

interface DeactivateConfirmDialogProps {
  node: PlanoContasTreeNode
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
  activeChildrenCount: number
  mirrorChildrenCount: number
}

function DeactivateConfirmDialog({
  node,
  open,
  onOpenChange,
  onConfirm,
  activeChildrenCount,
  mirrorChildrenCount,
}: DeactivateConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false)
  const [loadingDetalhes, setLoadingDetalhes] = useState(true)
  const [caminhoCompleto, setCaminhoCompleto] = useState('')
  const [paiCodigo, setPaiCodigo] = useState<number | null>(node.conta_pai_codigo ?? null)
  const [paiNome, setPaiNome] = useState<string | null>(node.conta_pai_nome ?? null)

  useEffect(() => {
    let active = true
    if (open && node) {
      setLoadingDetalhes(true)
      fetchCaminhoEContaPai(node)
        .then((res) => {
          if (!active) return
          setCaminhoCompleto(res.caminhoCompleto)
          setPaiCodigo(res.contaPaiCodigo)
          setPaiNome(res.contaPaiNome)
        })
        .catch((err) => {
          console.error('[DeactivateConfirmDialog] erro ao carregar caminho:', err)
          if (!active) return
          setCaminhoCompleto(node.nome)
        })
        .finally(() => {
          if (active) setLoadingDetalhes(false)
        })
    }
    return () => {
      active = false
    }
  }, [open, node])

  const handleConfirm = async () => {
    setSubmitting(true)
    try {
      await onConfirm()
    } finally {
      setSubmitting(false)
    }
  }

  const isLeafN4 = Number(node.nivel ?? 0) === 4

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[520px] w-[92%] p-6 bg-card border border-border rounded-xl shadow-xl max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader className="space-y-2">
          <div className="w-10 h-10 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mb-1">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <AlertDialogTitle className="text-lg font-bold text-foreground">
            Desativar conta {node.nome}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            {isLeafN4 ? (
              <>
                Desativar esta conta? Ela deixará de aparecer na seleção de novos lançamentos, mas o
                histórico será mantido.
              </>
            ) : (
              <>
                Tem certeza que deseja desativar a conta{' '}
                <strong className="text-foreground font-semibold">{node.nome}</strong>? A conta será
                ocultada mas os dados serão preservados.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {/* Bloco de Metadados: Código, Nome, Conta Pai e Caminho Completo */}
        <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-2.5 my-2 text-xs">
          <div>
            <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
              Conta
            </span>
            <div className="font-mono text-xs text-foreground font-medium mt-0.5">
              <strong>{node.codigo}</strong> — {node.nome}
            </div>
          </div>

          <div>
            <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
              Conta Pai
            </span>
            <div className="text-xs text-foreground mt-0.5">
              {paiCodigo != null || paiNome ? (
                <span>
                  <strong className="font-mono">{paiCodigo ?? '—'}</strong> —{' '}
                  {paiNome || 'Sem nome'}
                </span>
              ) : (
                <span className="text-muted-foreground/45">Conta raiz (sem pai)</span>
              )}
            </div>
          </div>

          <div>
            <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
              Caminho completo da raiz
            </span>
            {loadingDetalhes ? (
              <Skeleton className="h-4 w-3/4 mt-1 bg-muted/40" />
            ) : (
              <div className="text-xs text-foreground font-medium mt-0.5 break-words">
                {caminhoCompleto || node.nome}
              </div>
            )}
          </div>
        </div>

        {!isLeafN4 && activeChildrenCount > 0 && (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5 my-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold text-amber-900 dark:text-amber-200">Atenção:</span>
              <p>
                Esta conta possui <strong>{activeChildrenCount} conta(s) filha(s) ativa(s)</strong>.
                Desativar a conta pai não desativa as filhas sintéticas automaticamente.
              </p>
            </div>
          </div>
        )}

        {!isLeafN4 && mirrorChildrenCount > 0 && (
          <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-xs text-destructive flex items-start gap-2.5 my-2">
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold text-destructive">Desativação em cascata:</span>
              <p>
                <strong>{mirrorChildrenCount} conta(s) espelho</strong> (produtos/insumos
                vinculados) serão desativadas em cascata junto com esta conta.
              </p>
            </div>
          </div>
        )}

        <AlertDialogFooter className="gap-2 mt-4">
          <AlertDialogCancel
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-primary/20"
          >
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={submitting}
            className="min-h-[44px] px-5 rounded-lg bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold text-sm focus-visible:ring-2 focus-visible:ring-destructive/30"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Sim, desativar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/* =========================================================================
   Diálogo de Confirmação: Reativação de Conta com Snapshot e Rastreabilidade
   ========================================================================= */

interface ReactivateConfirmDialogProps {
  item: PlanoContasItem
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => Promise<void>
}

function ReactivateConfirmDialog({
  item,
  open,
  onOpenChange,
  onConfirm,
}: ReactivateConfirmDialogProps) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [detalhes, setDetalhes] = useState<PlanoContaDetalheReativacao | null>(null)

  const carregarDados = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await fetchDetalhesParaReativacao(item)
      setDetalhes(data)
    } catch (err) {
      console.error('[ReactivateConfirmDialog] Erro ao carregar detalhes:', err)
      setError(true)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar os dados da conta',
      })
    } finally {
      setLoading(false)
    }
  }, [item, toast])

  useEffect(() => {
    if (open && item) {
      void carregarDados()
    }
  }, [open, item, carregarDados])

  const handleConfirm = async () => {
    setSubmitting(true)
    try {
      await onConfirm()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[540px] w-[92%] p-6 bg-card border border-border rounded-xl shadow-xl max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader className="space-y-2">
          <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-1">
            <RefreshCw className="w-5 h-5" />
          </div>
          <AlertDialogTitle className="text-lg font-bold text-foreground">
            Reativar conta {item.nome}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            Tem certeza que deseja reativar a conta{' '}
            <strong className="text-foreground font-semibold">
              {item.codigo} — {item.nome}
            </strong>
            ? Ela voltará a aparecer na árvore ativa do Plano de Contas.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {/* Estado 1: Loading com Skeleton no mesmo formato */}
        {loading && (
          <div className="space-y-3 py-3 animate-in fade-in-0 duration-150">
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-2.5">
              <div className="space-y-1">
                <Skeleton className="h-3 w-16 bg-muted/40" />
                <Skeleton className="h-4 w-48 bg-muted/40" />
              </div>
              <div className="space-y-1">
                <Skeleton className="h-3 w-20 bg-muted/40" />
                <Skeleton className="h-4 w-40 bg-muted/40" />
              </div>
              <div className="space-y-1">
                <Skeleton className="h-3 w-32 bg-muted/40" />
                <Skeleton className="h-4 w-full bg-muted/40" />
              </div>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-1.5">
              <Skeleton className="h-3 w-24 bg-muted/40" />
              <Skeleton className="h-4 w-3/4 bg-muted/40" />
            </div>
          </div>
        )}

        {/* Estado 2: Error com botão retry */}
        {!loading && error && (
          <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 my-2 space-y-3 text-destructive">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span className="text-sm font-medium">
                Não foi possível carregar os dados da conta.
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void carregarDados()}
              className="min-h-[44px] border-destructive/30 text-destructive hover:bg-destructive/10 text-xs focus-visible:ring-2 focus-visible:ring-destructive/30"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Tentar novamente
            </Button>
          </div>
        )}

        {/* Estado 3: Sucesso com os dados carregados antes da confirmação */}
        {!loading && !error && detalhes && (
          <div className="space-y-3 my-2 text-xs">
            {/* Bloco 1: Identificação, Pai direto e Caminho completo */}
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-2.5">
              <div>
                <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
                  Conta
                </span>
                <div className="font-mono text-xs text-foreground font-medium mt-0.5">
                  <strong>{detalhes.codigo}</strong> — {detalhes.nome}
                </div>
              </div>

              <div>
                <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
                  Conta Pai
                </span>
                <div className="text-xs text-foreground mt-0.5">
                  {detalhes.contaPaiCodigo != null || detalhes.contaPaiNome ? (
                    <span>
                      <strong className="font-mono">{detalhes.contaPaiCodigo ?? '—'}</strong> —{' '}
                      {detalhes.contaPaiNome || 'Sem nome'}
                    </span>
                  ) : (
                    <span className="text-muted-foreground/45">Conta raiz (sem pai)</span>
                  )}
                </div>
              </div>

              <div>
                <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
                  Caminho completo da raiz
                </span>
                <div className="text-xs text-foreground font-medium mt-0.5 break-words">
                  {detalhes.caminhoCompleto}
                </div>
              </div>
            </div>

            {/* Bloco 2: Contas descendentes reativadas em cascata */}
            {detalhes.descendentes.length > 0 && (
              <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-1.5">
                <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
                  Descendentes reativados em cascata ({detalhes.descendentes.length})
                </span>
                <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                  {detalhes.descendentes.map((desc) => (
                    <div
                      key={desc.id}
                      className="font-mono text-[0.6875rem] text-foreground flex items-center gap-1.5"
                    >
                      <span className="text-muted-foreground/45">N{desc.nivel}</span>
                      <span>
                        <strong>{desc.codigo}</strong> — {desc.nome}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Bloco 3: Item vinculado (sku ou produto) */}
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3.5 space-y-1.5">
              <span className="text-muted-foreground/45 block text-[0.6875rem] uppercase tracking-wider font-semibold">
                Item vinculado
              </span>
              {detalhes.itemVinculado ? (
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-muted-foreground/45 capitalize font-medium">
                      {detalhes.itemVinculado.tipo === 'sku' ? 'SKU (Insumo)' : 'Produto'}:
                    </span>
                    <strong className="text-foreground">{detalhes.itemVinculado.nome}</strong>
                    <span className="font-mono text-muted-foreground/45">
                      (código {detalhes.itemVinculado.codigo})
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[0.6875rem] text-muted-foreground pt-0.5">
                    <span>
                      Status:{' '}
                      <strong
                        className={
                          detalhes.itemVinculado.ativo
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-muted-foreground'
                        }
                      >
                        {detalhes.itemVinculado.ativo ? 'Ativo' : 'Inativo'}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Estoque atual:{' '}
                      <strong className="text-foreground font-mono">
                        {detalhes.itemVinculado.estoque_atual}
                      </strong>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-muted-foreground/45 italic">
                  Nenhum item (sku ou produto) vinculado diretamente.
                </div>
              )}
            </div>

            {/* Aviso âmbar quando o item está ativo mas a conta estava inativa */}
            {detalhes.itemAtivoComContaInativa && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Este item está ativo mas a conta estava inativa. Ao reativar, o item volta a
                  receber compras e movimentos.
                </p>
              </div>
            )}
          </div>
        )}

        <AlertDialogFooter className="gap-2 mt-4">
          <AlertDialogCancel
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-lg border border-border bg-transparent text-foreground font-medium text-sm hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-primary/20"
          >
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={submitting || loading}
            className="min-h-[44px] px-5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-sm focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Sim, reativar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
