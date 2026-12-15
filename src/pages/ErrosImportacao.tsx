import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Search,
  X,
  RefreshCw,
  Trash2,
  CheckCircle2,
  Pencil,
  Save,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  PackageX,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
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
import useRealtime from '@/hooks/use-realtime'
import {
  fetchImportErros,
  reimportErro,
  discardImportErro,
  discardImportErrosBatch,
  deleteImportErro,
} from '@/services/importErros'
import type { ImportErro, ImportErroStatus, ImportErroTipo } from '@/types/inventory'

const STATUS_LABEL: Record<ImportErroStatus, string> = {
  pendente: 'Pendente',
  corrigido: 'Corrigido',
  descartado: 'Descartado',
}

const STATUS_COLOR: Record<ImportErroStatus, string> = {
  pendente: 'bg-[#FEE2E2] text-[#DC2626] border-[#FCA5A5]',
  corrigido: 'bg-[#F0F7E8] text-[#15803D] border-[#86EFAC]',
  descartado: 'bg-[#F5F5F4] text-[#78716C] border-[#E7E5E4]',
}

export interface ErrosImportacaoContentProps {
  embedded?: boolean
}

export function ErrosImportacaoContent({ embedded = false }: ErrosImportacaoContentProps) {
  const navigate = useNavigate()
  const { toast } = useToast()

  const [search, setSearch] = useState('')
  const [tipoFilter, setTipoFilter] = useState<ImportErroTipo | 'todos'>('todos')
  const [statusFilter, setStatusFilter] = useState<ImportErroStatus | 'todos'>('pendente')
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(50)

  const [erros, setErros] = useState<ImportErro[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)

  // Drawer p/ editar e reimportar
  const [selected, setSelected] = useState<ImportErro | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editData, setEditData] = useState<Record<string, any>>({})
  const [reimporting, setReimporting] = useState(false)

  // Descarte em lote
  const [clearOpen, setClearOpen] = useState(false)
  const [clearingAll, setClearingAll] = useState(false)

  const loadErros = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchImportErros({
        search,
        tipo: tipoFilter,
        status: statusFilter,
        page,
        perPage,
      })
      setErros(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (e) {
      console.error('Erro ao carregar erros de importação', e)
    } finally {
      setLoading(false)
    }
  }, [search, tipoFilter, statusFilter, page, perPage])

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1)
      loadErros()
    }, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, tipoFilter, statusFilter, perPage])

  useEffect(() => {
    loadErros()
  }, [page, loadErros])

  useRealtime('import_erros', () => loadErros())

  const openDrawer = (erro: ImportErro) => {
    setSelected(erro)
    setEditData({ ...(erro.dados || {}) })
    setDrawerOpen(true)
  }

  const handleReimport = async () => {
    if (!selected) return
    setReimporting(true)
    try {
      const result = await reimportErro(selected.id, editData, selected.tipo)
      if (result.success) {
        toast({ title: 'Item reimportado com sucesso!' })
        setDrawerOpen(false)
        loadErros()
      } else {
        toast({
          title: 'Falha ao reimportar',
          description: result.message,
          variant: 'destructive',
        })
        // recarrega para pegar motivo atualizado
        loadErros()
      }
    } finally {
      setReimporting(false)
    }
  }

  const handleDiscard = async (id: string) => {
    try {
      await discardImportErro(id)
      toast({ title: 'Item descartado.' })
      loadErros()
    } catch (e: any) {
      toast({
        title: 'Erro ao descartar',
        description: e?.message,
        variant: 'destructive',
      })
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteImportErro(id)
      toast({ title: 'Item removido da lista.' })
      loadErros()
    } catch (e: any) {
      toast({
        title: 'Erro ao remover',
        description: e?.message,
        variant: 'destructive',
      })
    }
  }

  const handleDiscardAllVisible = async () => {
    setClearingAll(true)
    try {
      // Descarta todos os pendentes atualmente filtrados (página atual) em
      // uma única operação server-side — evita 429 "Too Many Requests".
      const ids = erros.map((e) => e.id)
      const { deleted } = await discardImportErrosBatch(ids)
      toast({ title: `${deleted} itens descartados.` })
      setClearOpen(false)
      loadErros()
    } catch (e: any) {
      toast({
        title: 'Erro ao descartar em lote',
        description: e?.message,
        variant: 'destructive',
      })
    } finally {
      setClearingAll(false)
    }
  }

  // Campos editáveis conforme o tipo
  const editableFields = useMemo(() => {
    if (!selected) return []
    if (selected.tipo === 'skus') {
      return [
        { key: 'codigo', label: 'Código', type: 'number' },
        { key: 'item', label: 'Item', type: 'text' },
        { key: 'cod_grupo', label: 'CODGrupo', type: 'number' },
        { key: 'grupo', label: 'Grupo', type: 'text' },
        { key: 'cod_chave', label: 'CODChave', type: 'number' },
        { key: 'chave', label: 'Chave', type: 'text' },
      ]
    }
    return [
      { key: 'cod_grupo', label: 'CODGrupo', type: 'number' },
      { key: 'grupo', label: 'Grupo', type: 'text' },
      { key: 'cod_chave', label: 'CODChave', type: 'number' },
      { key: 'chave', label: 'Chave', type: 'text' },
      { key: 'itens_de', label: 'Itens de', type: 'number' },
      { key: 'itens_ate', label: 'Itens até', type: 'number' },
      { key: 'limite_itens', label: 'Limite', type: 'number' },
    ]
  }, [selected])

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      {!embedded ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7E5E4] pb-5">
          <div>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[#1C1917]">
              Itens Não Importados
            </h1>
            <p className="text-sm text-[#78716C] mt-1">
              Linhas que falharam durante a importação. Corrija e reimporta individualmente ou
              descarte os itens irrelevantes.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={loadErros}
              className="border-[#E7E5E4] bg-white text-[#78716C] hover:text-[#1C1917]"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setClearOpen(true)}
              disabled={erros.length === 0}
              className="border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEE2E2] bg-white"
            >
              <Trash2 className="w-4 h-4 mr-2" /> Descartar Lista
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
          <div>
            <p className="text-sm text-[#78716C]">
              Linhas que falharam durante a importação. Corrija e reimporta individualmente ou
              descarte os itens irrelevantes.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={loadErros}
              className="border-[#E7E5E4] bg-white text-[#78716C] hover:text-[#1C1917]"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setClearOpen(true)}
              disabled={erros.length === 0}
              className="border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEE2E2] bg-white"
            >
              <Trash2 className="w-4 h-4 mr-2" /> Descartar Lista
            </Button>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-[#E7E5E4] shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#A8A29E]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por motivo ou arquivo…"
            className="pl-9 bg-[#FAFAF9] border-[#E7E5E4] focus-visible:ring-primary"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A8A29E] hover:text-[#1C1917]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="w-full sm:w-[180px]">
          <Select
            value={tipoFilter}
            onValueChange={(v) => setTipoFilter(v as ImportErroTipo | 'todos')}
          >
            <SelectTrigger className="bg-[#FAFAF9] border-[#E7E5E4] text-xs font-medium">
              <SelectValue placeholder="Tipo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os tipos</SelectItem>
              <SelectItem value="skus">Insumos (SKUs)</SelectItem>
              <SelectItem value="grupos">Grupos</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="w-full sm:w-[180px]">
          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as ImportErroStatus | 'todos')}
          >
            <SelectTrigger className="bg-[#FAFAF9] border-[#E7E5E4] text-xs font-medium">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os status</SelectItem>
              <SelectItem value="pendente">Pendentes</SelectItem>
              <SelectItem value="corrigido">Corrigidos</SelectItem>
              <SelectItem value="descartado">Descartados</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Tabela */}
      <div className="bg-white rounded-xl border border-[#E7E5E4] shadow-2xs overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F5F5F4] border-b border-[#E7E5E4] text-[11px] font-bold uppercase tracking-wider text-[#78716C] select-none">
                <th className="py-3 px-4 w-[90px] text-right">Linha</th>
                <th className="py-3 px-4 w-[110px]">Tipo</th>
                <th className="py-3 px-4">Motivo do Erro</th>
                <th className="py-3 px-4 w-[160px]">Arquivo</th>
                <th className="py-3 px-4 w-[120px]">Status</th>
                <th className="py-3 px-4 w-[200px] text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={6} className="py-4 px-4">
                      <div className="h-4 bg-[#E7E5E4]/50 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : erros.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center">
                    <div className="max-w-xs mx-auto space-y-3">
                      <div className="w-12 h-12 rounded-full bg-[#F0F7E8] text-[#15803D] flex items-center justify-center mx-auto">
                        <PackageX className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-bold text-[#1C1917]">Nenhum item não importado</p>
                      <p className="text-xs text-[#78716C]">
                        Todas as linhas das últimas importações foram processadas com sucesso ou
                        ainda não houve falhas.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate('/importar')}
                        className="border-[#E7E5E4] text-[#1C1917]"
                      >
                        Ir para Importações
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                erros.map((e, idx) => (
                  <tr
                    key={e.id}
                    className={`h-[48px] cursor-pointer transition-colors duration-120 text-xs text-[#1C1917] ${
                      idx % 2 === 1 ? 'bg-[#FAFAF9]' : 'bg-white'
                    } hover:bg-primary/10`}
                    onClick={() => openDrawer(e)}
                  >
                    <td className="py-2.5 px-4 font-mono text-right text-[#78716C] tabular-nums">
                      {e.linha || '-'}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge
                        variant="outline"
                        className={
                          e.tipo === 'skus'
                            ? 'bg-primary/10 text-primary border-primary/30 text-[10px]'
                            : 'bg-[#F0F7E8] text-[#3F6212] border-[#86EFAC] text-[10px]'
                        }
                      >
                        {e.tipo === 'skus' ? 'Insumo' : 'Grupo'}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#1C1917] truncate max-w-[400px]">
                      {e.motivo}
                    </td>
                    <td className="py-2.5 px-4 text-[#78716C] truncate max-w-[160px]">
                      {e.arquivo || '-'}
                    </td>
                    <td className="py-2.5 px-4">
                      <Badge variant="outline" className={`text-[10px] ${STATUS_COLOR[e.status]}`}>
                        {STATUS_LABEL[e.status]}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 text-right" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {e.status === 'pendente' && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openDrawer(e)}
                              className="h-7 px-2 text-primary hover:bg-primary/10"
                              title="Corrigir e reimportar"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDiscard(e.id)}
                              className="h-7 px-2 text-[#78716C] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
                              title="Descartar"
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(e.id)}
                          className="h-7 px-2 text-[#DC2626] hover:bg-[#FEE2E2]"
                          title="Remover da lista"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer & Paginação */}
        <div className="p-4 bg-[#F5F5F4] border-t border-[#E7E5E4] flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="text-xs text-[#78716C] font-medium">
            Exibindo <strong className="text-[#1C1917]">{erros.length}</strong> de{' '}
            <strong className="text-[#1C1917]">{totalItems}</strong> itens
          </span>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {/* Itens por página */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#78716C] hidden sm:inline">Itens por página</span>
              <Select
                value={String(perPage)}
                onValueChange={(val) => {
                  setPerPage(Number(val))
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-8 w-[72px] text-xs bg-white border-[#E7E5E4] text-[#1C1917]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                  <SelectItem value="150">150</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="h-5 w-px bg-[#E7E5E4] hidden sm:block" />

            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage(1)}
              className="border-[#E7E5E4] bg-white h-8 text-xs text-[#1C1917] px-2"
              title="Primeira página"
            >
              <ChevronsLeft className="w-4 h-4" />
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage(page - 1)}
              className="border-[#E7E5E4] bg-white h-8 text-xs text-[#1C1917]"
            >
              <ChevronLeft className="w-4 h-4 mr-1" /> Anterior
            </Button>

            <span className="text-xs font-mono text-[#78716C] px-2">
              Página {page} de {totalPages || 1}
            </span>

            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage(page + 1)}
              className="border-[#E7E5E4] bg-white h-8 text-xs text-[#1C1917]"
            >
              Próxima <ChevronRight className="w-4 h-4 ml-1" />
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage(totalPages || 1)}
              className="border-[#E7E5E4] bg-white h-8 text-xs text-[#1C1917] px-2"
              title="Última página"
            >
              <ChevronsRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Drawer: editar e reimportar */}
      <Sheet open={drawerOpen} onOpenChange={(o) => !o && setDrawerOpen(false)}>
        <SheetContent className="w-full sm:max-w-md bg-white border-l border-[#E7E5E4] p-0 flex flex-col shadow-xl">
          <SheetHeader className="p-6 border-b border-[#E7E5E4] bg-[#F5F5F4]">
            <SheetTitle className="text-lg font-bold text-[#1C1917]">
              Corrigir Item Não Importado
            </SheetTitle>
            <SheetDescription className="text-xs text-[#78716C]">
              {selected?.tipo === 'skus' ? 'Insumo (SKU)' : 'Grupo'} • Linha{' '}
              {selected?.linha || '-'} • {selected?.arquivo || 'arquivo desconhecido'}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {selected?.motivo && (
              <div className="p-3 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <div className="text-xs text-[#1C1917]">
                  <strong className="font-bold block mb-0.5">Motivo da falha</strong>
                  {selected.motivo}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider block">
                Dados da Linha (edite antes de reimportar)
              </span>

              {editableFields.map((f) => (
                <div key={f.key} className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                    {f.label}
                  </Label>
                  <Input
                    type={f.type}
                    value={editData[f.key] ?? ''}
                    onChange={(e) => setEditData({ ...editData, [f.key]: e.target.value })}
                    className="bg-[#FAFAF9] border-[#E7E5E4] font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 border-t border-[#E7E5E4] bg-[#F5F5F4] flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => setDrawerOpen(false)} className="text-[#78716C]">
              Cancelar
            </Button>
            <Button
              onClick={handleReimport}
              disabled={reimporting}
              className="bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs"
            >
              {reimporting ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Reimportando…
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Save className="w-4 h-4" /> Corrigir e Reimportar
                </span>
              )}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Dialog: descartar em lote */}
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent className="bg-white border border-[#E7E5E4]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-[#1C1917] flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
              Descartar itens da lista
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-[#78716C]">
              Isto vai <strong>remover definitivamente</strong> os {erros.length} itens atualmente
              visíveis na lista, em uma única operação no servidor. Eles não aparecerão mais na tela
              de "Não Importados" e não poderão ser reimportados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-[#E7E5E4] text-[#78716C]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDiscardAllVisible}
              disabled={clearingAll}
              className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
            >
              {clearingAll ? 'Descartando…' : `Descartar ${erros.length} itens`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default function ErrosImportacao() {
  return <ErrosImportacaoContent />
}
