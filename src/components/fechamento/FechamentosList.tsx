import React from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatCurrencyValue } from '@/lib/mascara-moeda'
import type { FechamentoEstoque, StatusFechamentoEstoque } from '@/types/estoque'
import type { Filial } from '@/types/inventory'
import { Calendar, ChevronRight, DollarSign, Layers } from 'lucide-react'

interface FechamentosListProps {
  fechamentos: FechamentoEstoque[]
  filiais: Filial[]
  filialFiltro: string
  anoFiltro: string
  anosDisponiveis: string[]
  onFilialChange: (val: string) => void
  onAnoChange: (val: string) => void
  onSelectFechamento: (fechamento: FechamentoEstoque) => void
  selectedId?: string
}

export const StatusBadge: React.FC<{ status: StatusFechamentoEstoque }> = ({ status }) => {
  switch (status) {
    case 'Consolidado':
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800 font-medium"
        >
          Consolidado
        </Badge>
      )
    case 'Rascunho':
      return (
        <Badge
          variant="outline"
          className="bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800 font-medium"
        >
          Rascunho
        </Badge>
      )
    case 'Cancelado':
      return (
        <Badge
          variant="outline"
          className="bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800 font-medium"
        >
          Cancelado
        </Badge>
      )
    default:
      return <Badge variant="secondary">{status}</Badge>
  }
}

export const FechamentosList: React.FC<FechamentosListProps> = ({
  fechamentos,
  filiais,
  filialFiltro,
  anoFiltro,
  anosDisponiveis,
  onFilialChange,
  onAnoChange,
  onSelectFechamento,
  selectedId,
}) => {
  const getFilialNome = (filialId: string): string => {
    const f = filiais.find((item) => item.id === filialId)
    return f ? f.nome_fantasia || f.nome : filialId || 'Sem filial'
  }

  const formatDataBr = (dataStr?: string): string => {
    if (!dataStr) return '—'
    const parts = dataStr.split('T')[0].split('-')
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`
    }
    return dataStr
  }

  const formatRef = (refStr: string): string => {
    if (!refStr) return '—'
    const parts = refStr.split('-')
    if (parts.length === 2) {
      return `${parts[1]}/${parts[0]}`
    }
    return refStr
  }

  return (
    <Card className="border-border shadow-xs">
      <CardContent className="p-4 sm:p-5 space-y-4">
        {/* Barra de Filtros por Filial e Ano */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-56">
              <Select value={filialFiltro} onValueChange={onFilialChange}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Todas as filiais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as filiais</SelectItem>
                  {filiais.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome_fantasia || f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="w-full sm:w-36">
              <Select value={anoFiltro} onValueChange={onAnoChange}>
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Todos os anos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os anos</SelectItem>
                  {anosDisponiveis.map((ano) => (
                    <SelectItem key={ano} value={ano}>
                      {ano}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="text-xs text-muted-foreground/80 self-end sm:self-center">
            {fechamentos.length}{' '}
            {fechamentos.length === 1 ? 'fechamento registrado' : 'fechamentos registrados'}
          </div>
        </div>

        {/* Visualização Desktop em Tabela */}
        <div className="hidden md:block rounded-md border border-border overflow-hidden">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="font-semibold text-xs">Referência</TableHead>
                <TableHead className="font-semibold text-xs">Filial</TableHead>
                <TableHead className="font-semibold text-xs">Data</TableHead>
                <TableHead className="font-semibold text-xs text-center">Status</TableHead>
                <TableHead className="font-semibold text-xs text-right">Valor total</TableHead>
                <TableHead className="font-semibold text-xs text-right">Itens</TableHead>
                <TableHead className="font-semibold text-xs text-right">Cobertura</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fechamentos.map((f) => {
                const isSelected = selectedId === f.id
                return (
                  <TableRow
                    key={f.id}
                    onClick={() => onSelectFechamento(f)}
                    className={`cursor-pointer transition-colors hover:bg-muted/40 ${
                      isSelected ? 'bg-primary/5 font-medium' : ''
                    }`}
                  >
                    <TableCell className="font-mono text-sm py-3.5">
                      {formatRef(f.referencia)}
                    </TableCell>
                    <TableCell className="text-sm py-3.5">{getFilialNome(f.filial)}</TableCell>
                    <TableCell className="text-sm py-3.5 text-muted-foreground">
                      {formatDataBr(f.data_fechamento || f.created)}
                    </TableCell>
                    <TableCell className="text-center py-3.5">
                      <StatusBadge status={f.status} />
                    </TableCell>
                    <TableCell className="text-sm text-right font-mono py-3.5">
                      {formatCurrencyValue(f.valor_total, true) || 'R$ 0,00'}
                    </TableCell>
                    <TableCell className="text-sm text-right font-mono py-3.5 text-muted-foreground">
                      {f.itens_total ?? 0}
                    </TableCell>
                    <TableCell className="text-sm text-right font-mono py-3.5">
                      <span
                        className={
                          (f.cobertura_percentual ?? 0) < 90
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-emerald-600 dark:text-emerald-400 font-medium'
                        }
                      >
                        {typeof f.cobertura_percentual === 'number'
                          ? `${f.cobertura_percentual.toFixed(1).replace('.', ',')}%`
                          : '0,0%'}
                      </span>
                    </TableCell>
                    <TableCell className="py-3.5 text-right">
                      <ChevronRight className="w-4 h-4 text-muted-foreground inline-block" />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {/* Visualização Mobile em Cards */}
        <div className="md:hidden space-y-3">
          {fechamentos.map((f) => {
            const isSelected = selectedId === f.id
            return (
              <div
                key={f.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectFechamento(f)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectFechamento(f)
                  }
                }}
                className={`p-4 rounded-lg border text-left transition-colors cursor-pointer min-h-[44px] ${
                  isSelected
                    ? 'border-primary bg-primary/5 shadow-xs'
                    : 'border-border bg-card hover:bg-muted/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <div className="font-semibold text-base">{formatRef(f.referencia)}</div>
                    <div className="text-xs text-muted-foreground">{getFilialNome(f.filial)}</div>
                  </div>
                  <StatusBadge status={f.status} />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border/60">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{formatDataBr(f.data_fechamento || f.created)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground justify-end">
                    <Layers className="w-3.5 h-3.5" />
                    <span>{f.itens_total ?? 0} itens</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <DollarSign className="w-3.5 h-3.5 text-primary" />
                    <span className="font-mono">
                      {formatCurrencyValue(f.valor_total, true) || 'R$ 0,00'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-muted-foreground mr-1">Cob:</span>
                    <span
                      className={
                        (f.cobertura_percentual ?? 0) < 90
                          ? 'text-amber-600 dark:text-amber-400 font-semibold'
                          : 'text-emerald-600 dark:text-emerald-400 font-medium'
                      }
                    >
                      {typeof f.cobertura_percentual === 'number'
                        ? `${f.cobertura_percentual.toFixed(1).replace('.', ',')}%`
                        : '0,0%'}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
