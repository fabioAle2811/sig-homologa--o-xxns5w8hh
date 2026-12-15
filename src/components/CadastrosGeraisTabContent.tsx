import { useState, useMemo } from 'react'
import { Plus, RefreshCw, AlertCircle, Calendar } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogOverlay,
} from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'
import type { CadastroGeralItem, TipoOpcaoCadastro } from '@/types/cadastrosGerais'

interface CadastrosGeraisTabContentProps {
  tipo: TipoOpcaoCadastro
  tituloAba: string
  items: CadastroGeralItem[]
  loading: boolean
  error: boolean
  searchQuery: string
  onRefetch: () => void | Promise<void>
  onCreate: (nome: string) => Promise<void>
  onToggleAtivo: (item: CadastroGeralItem) => Promise<void>
  isModalOpen?: boolean
  onCloseModal?: () => void
  onOpenModal?: () => void
}

function formatDateBR(dateStr?: string | null): string {
  if (!dateStr) return '—'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return '—'
    return d.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  } catch {
    return '—'
  }
}

export default function CadastrosGeraisTabContent({
  tipo: _tipo,
  tituloAba,
  items,
  loading,
  error,
  searchQuery,
  onRefetch,
  onCreate,
  onToggleAtivo,
  isModalOpen,
  onCloseModal,
  onOpenModal,
}: CadastrosGeraisTabContentProps) {
  const { toast } = useToast()

  // Modal interno caso não controlado por fora
  const [internalOpen, setInternalOpen] = useState(false)
  const openModal = isModalOpen !== undefined ? isModalOpen : internalOpen
  const setOpenModal = (v: boolean) => {
    if (isModalOpen !== undefined) {
      if (!v && onCloseModal) onCloseModal()
      if (v && onOpenModal) onOpenModal()
    } else {
      setInternalOpen(v)
    }
  }

  const [nome, setNome] = useState('')
  const [nomeError, setNomeError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const filteredItems = useMemo(() => {
    const term = (searchQuery || '').trim().toLowerCase()
    if (!term) return items
    return items.filter((it) => (it.nome || '').toLowerCase().includes(term))
  }, [items, searchQuery])

  const handleOpenDialog = () => {
    setNome('')
    setNomeError(null)
    setOpenModal(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = nome.trim()
    if (!trimmed) {
      setNomeError('O campo Nome é obrigatório.')
      return
    }
    setNomeError(null)
    setSaving(true)
    try {
      await onCreate(trimmed)
      toast({
        title: 'Opção criada com sucesso',
        variant: 'default',
        className: 'bg-[hsl(152_62%_38%)] text-white border-0 shadow-lg',
      })
      setNome('')
      setOpenModal(false)
    } catch (err: unknown) {
      console.error(`Erro ao criar opção em ${tituloAba}:`, err)
      const errObj = err as {
        response?: { data?: Record<string, { code?: string; message?: string }> }
        message?: string
      }
      const data = errObj.response?.data
      const isUniqueError =
        (data?.nome?.message && /unique/i.test(data.nome.message)) ||
        (data?.tipo?.message && /unique/i.test(data.tipo.message)) ||
        (typeof errObj.message === 'string' && /unique/i.test(errObj.message))

      if (isUniqueError) {
        toast({
          title: 'Já existe uma opção com este nome',
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Não foi possível criar a opção',
          description: 'Ocorreu um erro ao salvar o registro.',
          variant: 'destructive',
          action: (
            <button
              type="button"
              onClick={() => void handleSave(e)}
              className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
            >
              Tentar novamente
            </button>
          ),
        })
      }
    } finally {
      setSaving(false)
    }
  }

  const handleToggle = async (item: CadastroGeralItem) => {
    if (togglingId) return
    setTogglingId(item.id)
    try {
      await onToggleAtivo(item)
      toast({
        title: 'Status atualizado',
        description: `"${item.nome}" foi ${!item.ativo ? 'ativado' : 'desativado'}.`,
        variant: 'default',
        className: 'bg-[hsl(152_62%_38%)] text-white border-0 shadow-lg',
      })
    } catch (err) {
      console.error(`Erro ao atualizar status de ${item.nome}:`, err)
      toast({
        title: 'Não foi possível atualizar o status',
        description: 'Tente novamente.',
        variant: 'destructive',
        action: (
          <button
            type="button"
            onClick={() => void handleToggle(item)}
            className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
          >
            Tentar novamente
          </button>
        ),
      })
    } finally {
      setTogglingId(null)
    }
  }

  const thCls =
    'px-4 py-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground bg-muted border-b border-border text-left'
  const cellCls = 'px-4 py-3 align-middle text-sm text-foreground'
  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  return (
    <div className="space-y-4">
      {/* ERROR BANNER */}
      {error && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Erro ao carregar {tituloAba.toLowerCase()}. Tente novamente.</span>
          </div>
          <Button
            variant="outline"
            onClick={() => void onRefetch()}
            className="h-9 rounded-lg border-destructive/40 text-destructive hover:bg-destructive/10 gap-2 shrink-0"
          >
            <RefreshCw className="w-4 h-4" /> Tentar novamente
          </Button>
        </div>
      )}

      {/* LIST / LOADING / EMPTY */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="insumos-skeleton h-14 rounded-xl border border-border bg-card"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 bg-card rounded-xl border border-border text-center">
          <Calendar className="w-10 h-10 text-muted-foreground" />
          <h3 className="text-base font-semibold text-foreground">
            {searchQuery
              ? 'Nenhum resultado encontrado'
              : `Nenhuma opção de ${tituloAba.toLowerCase()} cadastrada`}
          </h3>
          <p className="text-xs text-muted-foreground max-w-sm">
            {searchQuery
              ? 'Tente ajustar os termos da sua busca.'
              : `Cadastre as opções de ${tituloAba.toLowerCase()} para classificar suas operações.`}
          </p>
          {!searchQuery && (
            <Button
              onClick={handleOpenDialog}
              className="mt-2 h-9 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white gap-2 text-xs hover:bg-[hsl(152_62%_38%_/_0.9)]"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar Novo
            </Button>
          )}
        </div>
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {/* TABELA DESKTOP */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thCls}>Nome</th>
                  <th className={`${thCls} w-[140px] text-center`}>Status</th>
                  <th className={`${thCls} w-[180px]`}>Data de Criação</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it) => (
                  <tr
                    key={it.id}
                    className="border-b border-border hover:bg-muted/30 transition-colors"
                  >
                    <td className={`${cellCls} font-medium`}>
                      <span className={it.ativo ? 'text-foreground' : 'text-muted-foreground'}>
                        {it.nome}
                      </span>
                    </td>
                    <td className={`${cellCls} text-center`}>
                      <div className="inline-flex items-center justify-center gap-2">
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                            it.ativo
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-muted text-muted-foreground border border-border'
                          }`}
                        >
                          {it.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                        <Switch
                          checked={it.ativo}
                          disabled={togglingId === it.id}
                          onCheckedChange={() => void handleToggle(it)}
                          aria-label={`Alternar status de ${it.nome}`}
                        />
                      </div>
                    </td>
                    <td className={`${cellCls} text-muted-foreground text-xs`}>
                      {formatDateBR(it.created)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* CARDS MOBILE */}
          <div className="md:hidden divide-y divide-border">
            {filteredItems.map((it) => (
              <div key={it.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-semibold text-sm ${
                      it.ativo ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {it.nome}
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        it.ativo
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-muted text-muted-foreground border border-border'
                      }`}
                    >
                      {it.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                    <Switch
                      checked={it.ativo}
                      disabled={togglingId === it.id}
                      onCheckedChange={() => void handleToggle(it)}
                      aria-label={`Alternar status de ${it.nome}`}
                    />
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  Criado em: {formatDateBR(it.created)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL INCLUIR NOVA OPÇÃO */}
      <Dialog open={openModal} onOpenChange={setOpenModal}>
        <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
        <DialogContent className="sm:max-w-[480px] bg-card rounded-xl shadow-2xl p-6 border border-border">
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-lg font-bold text-foreground">
              Nova Opção — {tituloAba}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 pt-3">
            <div className="space-y-1.5">
              <Label htmlFor={`cad-nome-${tituloAba}`} className="text-xs font-semibold">
                Nome *
              </Label>
              <Input
                id={`cad-nome-${tituloAba}`}
                autoFocus
                value={nome}
                onChange={(e) => {
                  setNome(e.target.value)
                  if (nomeError) setNomeError(null)
                }}
                placeholder={`Ex: Novo(a) ${tituloAba.toLowerCase()}`}
                className={`h-10 text-sm ${focusCls} ${nomeError ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                disabled={saving}
              />
              {nomeError && <p className="text-xs text-destructive mt-1">{nomeError}</p>}
            </div>

            <DialogFooter className="pt-4 border-t border-border flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpenModal(false)}
                disabled={saving}
                className="h-9 rounded-lg"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)]"
              >
                {saving ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
