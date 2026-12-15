import { useMemo } from 'react'
import { Search, Plus, X, Trash2, Tag, RefreshCw, AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import type { TipoFavorecido, CorFavorecido } from '@/types/tiposFavorecido'

export const COR_DOT: Record<CorFavorecido, string> = {
  Verde: 'bg-green-500',
  Azul: 'bg-blue-500',
  Roxo: 'bg-purple-500',
  Laranja: 'bg-orange-500',
  Vermelho: 'bg-red-500',
  Cinza: 'bg-gray-400',
  Amarelo: 'bg-yellow-400',
  Rosa: 'bg-pink-500',
}

interface TipoFavorecidoTabContentProps {
  tipos: TipoFavorecido[]
  loading: boolean
  error: boolean
  searchQuery: string
  onRefetch?: () => void
  onClearSearch?: () => void
  onCreate: () => void
  onEdit: (item: TipoFavorecido) => void
  onDelete: (item: TipoFavorecido) => void
  onToggleAtivo: (id: string, newAtivo: boolean) => void
}

export default function TipoFavorecidoTabContent({
  tipos,
  loading,
  error,
  searchQuery,
  onRefetch,
  onClearSearch,
  onCreate,
  onEdit,
  onDelete,
  onToggleAtivo,
}: TipoFavorecidoTabContentProps) {
  // Estados de lista vazia
  const isFilteredEmpty = !loading && !error && tipos.length === 0 && searchQuery.trim() !== ''
  const isTotalEmpty = !loading && !error && tipos.length === 0 && searchQuery.trim() === ''

  const thCls =
    'px-4 py-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground bg-muted border-b border-border text-left'
  const cellCls = 'px-4 py-3 align-middle text-sm text-foreground'

  const descricaoTruncada = useMemo(() => {
    return (desc: string | null) => {
      if (!desc) return null
      return desc.length > 50 ? `${desc.slice(0, 50)}…` : desc
    }
  }, [])

  return (
    <div className="space-y-4">
      {/* ERROR BANNER */}
      {error && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-destructive/10 border border-destructive/30 rounded-xl px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Erro ao carregar tipos. Tente novamente.</span>
          </div>
          {onRefetch && (
            <Button
              variant="outline"
              onClick={onRefetch}
              className="h-9 rounded-lg border-destructive/40 text-destructive hover:bg-destructive/10 gap-2 shrink-0"
            >
              <RefreshCw className="w-4 h-4" /> Tentar novamente
            </Button>
          )}
        </div>
      )}

      {/* LIST */}
      {loading ? (
        <SkeletonList />
      ) : isTotalEmpty ? (
        <EmptyTotalState onAdd={onCreate} />
      ) : isFilteredEmpty ? (
        <EmptyFilteredState onClear={onClearSearch} />
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          {/* TABELA DESKTOP */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={thCls}>Nome</th>
                  <th className={thCls}>Descrição</th>
                  <th className={`${thCls} w-[120px]`}>Cor</th>
                  <th className={`${thCls} w-[100px]`}>Ordem</th>
                  <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
                  <th className={`${thCls} w-[120px] text-right`}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {tipos.map((it) => (
                  <tr
                    key={it.id}
                    className="border-b border-border hover:bg-muted/30 transition-colors"
                  >
                    <td className={`${cellCls} font-medium`}>
                      <button
                        type="button"
                        onClick={() => onEdit(it)}
                        aria-label={`Editar tipo de favorecido ${it.nome}`}
                        className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                      >
                        {it.nome}
                      </button>
                    </td>
                    <td
                      className={`${cellCls} text-muted-foreground text-xs max-w-[260px] truncate`}
                    >
                      {descricaoTruncada(it.descricao) || '—'}
                    </td>
                    <td className={cellCls}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className={`w-3 h-3 rounded-full ${COR_DOT[it.cor] ?? 'bg-gray-400'}`}
                          aria-hidden="true"
                        />
                        <span className="text-xs">{it.cor}</span>
                      </span>
                    </td>
                    <td className={cellCls}>{it.ordem != null ? it.ordem : '—'}</td>
                    <td className={`${cellCls} text-center`}>
                      <Switch
                        checked={it.ativo}
                        onCheckedChange={() => onToggleAtivo(it.id, !it.ativo)}
                        aria-label={`Alternar ativo de ${it.nome}`}
                      />
                    </td>
                    <td className={`${cellCls} text-right`}>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onDelete(it)}
                          aria-label="Excluir"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* CARDS MOBILE */}
          <div className="md:hidden divide-y divide-border">
            {tipos.map((it) => (
              <div key={it.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar tipo de favorecido ${it.nome}`}
                    className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                  >
                    {it.nome}
                  </button>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onDelete(it)}
                      aria-label="Excluir"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                {it.descricao && (
                  <div className="text-xs text-muted-foreground">{it.descricao}</div>
                )}
                <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${COR_DOT[it.cor] ?? 'bg-gray-400'}`}
                      aria-hidden="true"
                    />
                    {it.cor}
                    <span className="text-muted-foreground/60">·</span>
                    <span>Ordem: {it.ordem != null ? it.ordem : '—'}</span>
                  </span>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <span>Ativo</span>
                    <Switch
                      checked={it.ativo}
                      onCheckedChange={() => onToggleAtivo(it.id, !it.ativo)}
                      aria-label={`Alternar ativo de ${it.nome}`}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/* ---- Estados de UX ---- */

function SkeletonList() {
  const thCls =
    'px-4 py-3 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground bg-muted border-b border-border text-left'
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={thCls}>Descrição</th>
              <th className={`${thCls} w-[120px]`}>Cor</th>
              <th className={`${thCls} w-[100px]`}>Ordem</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[120px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 4 }).map((_, i) => (
              <tr key={i} className="border-b border-border">
                <td className="px-4 py-3">
                  <div className="insumos-skeleton h-4 w-32 rounded" />
                </td>
                <td className="px-4 py-3">
                  <div className="insumos-skeleton h-4 w-48 rounded" />
                </td>
                <td className="px-4 py-3">
                  <div className="insumos-skeleton h-3 w-3 rounded-full" />
                </td>
                <td className="px-4 py-3">
                  <div className="insumos-skeleton h-4 w-6 rounded" />
                </td>
                <td className="px-4 py-3 text-center">
                  <div className="insumos-skeleton h-5 w-9 rounded-full mx-auto" />
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="insumos-skeleton h-4 w-16 rounded ml-auto" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="md:hidden divide-y divide-border">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="p-4 space-y-2">
            <div className="insumos-skeleton h-4 w-40 rounded" />
            <div className="insumos-skeleton h-3 w-56 rounded" />
            <div className="insumos-skeleton h-3 w-24 rounded" />
          </div>
        ))}
      </div>
    </div>
  )
}

function EmptyTotalState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 bg-card rounded-xl border border-border text-center">
      <Tag className="w-10 h-10 text-muted-foreground" />
      <h3 className="text-base font-semibold text-foreground">Nenhum tipo cadastrado</h3>
      <p className="text-xs text-muted-foreground max-w-sm">
        Crie tipos de favorecido para classificar seus registros. Exemplos: Fornecedor, Cliente,
        Funcionário, Transportador.
      </p>
      <Button
        onClick={onAdd}
        className="mt-2 h-9 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white gap-2 text-xs hover:bg-[hsl(152_62%_38%_/_0.9)]"
      >
        <Plus className="w-3.5 h-3.5" /> Adicionar Novo
      </Button>
    </div>
  )
}

function EmptyFilteredState({ onClear }: { onClear?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 bg-card rounded-xl border border-border text-center">
      <Search className="w-10 h-10 text-muted-foreground" />
      <h3 className="text-base font-semibold text-foreground">Nenhum resultado</h3>
      <p className="text-xs text-muted-foreground max-w-sm">Tente ajustar a busca.</p>
      {onClear && (
        <Button
          onClick={onClear}
          variant="outline"
          className="mt-2 h-9 rounded-lg border-border gap-2 text-xs"
        >
          <X className="w-3.5 h-3.5" /> Limpar
        </Button>
      )}
    </div>
  )
}
