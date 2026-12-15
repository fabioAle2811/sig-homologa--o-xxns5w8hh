import React, { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RotateCcw,
  Search,
  Copy,
  Check,
  FileText,
  AlertCircle,
  ExternalLink,
  Inbox,
  Info,
  Calendar,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Card, CardContent } from '@/components/ui/card'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { useToast } from '@/hooks/use-toast'
import useRecebimentos from '@/hooks/use-recebimentos'
import type { NfeRecebimento, NfeRecebimentoResultado } from '@/services/nfe-recebimentos'

const RESULTADO_CONFIG: Record<NfeRecebimentoResultado, { label: string; badgeClass: string }> = {
  criado: {
    label: 'Criado',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
  },
  duplicado: {
    label: 'Duplicado',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
  },
  erro: {
    label: 'Erro',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100',
  },
  ignorado: {
    label: 'Ignorado',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200',
  },
}

function formatCurrencyBRL(val?: number): string {
  if (typeof val !== 'number' || isNaN(val)) return '—'
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val)
}

function formatDateTimePTBR(dateStr?: string): string {
  if (!dateStr) return '—'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return dateStr
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d)
  } catch {
    return dateStr
  }
}

function truncateKey(chave?: string): string {
  if (!chave) return '—'
  if (chave.length <= 16) return chave
  return `${chave.substring(0, 8)}...${chave.substring(chave.length - 8)}`
}

export default function NfeRecebimentos() {
  const navigate = useNavigate()
  const { toast } = useToast()

  // Filtros
  const [resultadoFiltro, setResultadoFiltro] = useState<NfeRecebimentoResultado | 'todos'>('todos')
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [dataDe, setDataDe] = useState('')
  const [dataAte, setDataAte] = useState('')

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  const filters = useMemo(
    () => ({
      resultado: resultadoFiltro,
      search: debouncedSearch,
      dataDe: dataDe || undefined,
      dataAte: dataAte || undefined,
    }),
    [resultadoFiltro, debouncedSearch, dataDe, dataAte],
  )

  const {
    recebimentos,
    loading,
    error,
    refresh,
    page,
    perPage,
    setPerPage,
    totalPages,
    totalItems,
    setPage,
  } = useRecebimentos(filters, 1, 25)

  // Estado do modal de detalhes
  const [detalhesItem, setDetalhesItem] = useState<NfeRecebimento | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Disparo de toast de erro caso ocorra falha no carregamento
  useEffect(() => {
    if (error) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar os dados',
        description: 'Ocorreu um erro ao buscar os recebimentos automáticos. Tente novamente.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => refresh()}
            className="border-white/20 text-foreground hover:bg-white/10"
          >
            Tentar novamente
          </Button>
        ),
      })
    }
  }, [error, toast, refresh])

  const handleCopyChave = async (chave: string, id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (!chave) return
    try {
      await navigator.clipboard.writeText(chave)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
      toast({
        title: 'Chave copiada!',
        description: 'A chave de acesso foi copiada para a área de transferência.',
      })
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro ao copiar',
        description: 'Não foi possível copiar a chave de acesso.',
      })
    }
  }

  const handleRowClick = (item: NfeRecebimento) => {
    if (item.lancamento_id) {
      navigate(`/lancamentos?lancamento_id=${item.lancamento_id}`)
    } else {
      setDetalhesItem(item)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">
            Recebimentos Automáticos de NF-e
          </h1>
          <p className="text-sm text-[#78716C] mt-1">
            Histórico e status de processamento das notas fiscais entregues automaticamente pelo
            webhook Sefaz.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refresh()}
            disabled={loading}
            className="border-[#E7E5E4] text-[#1C1917] hover:bg-[#F5F5F4]"
          >
            <RotateCcw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <Card className="border-[#E7E5E4] shadow-xs">
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Busca textual */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#78716C]" />
              <Input
                placeholder="Buscar fornecedor, nota, chave, arquivo..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                disabled={loading}
                className="pl-9 bg-white border-[#E7E5E4]"
              />
            </div>

            {/* Filtro por Resultado */}
            <Select
              value={resultadoFiltro}
              onValueChange={(val) => setResultadoFiltro(val as NfeRecebimentoResultado | 'todos')}
              disabled={loading}
            >
              <SelectTrigger className="bg-white border-[#E7E5E4]">
                <SelectValue placeholder="Resultado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os resultados</SelectItem>
                <SelectItem value="criado">Criado</SelectItem>
                <SelectItem value="duplicado">Duplicado</SelectItem>
                <SelectItem value="erro">Erro</SelectItem>
                <SelectItem value="ignorado">Ignorado</SelectItem>
              </SelectContent>
            </Select>

            {/* Data inicial */}
            <div className="relative">
              <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#78716C]" />
              <Input
                type="date"
                value={dataDe}
                onChange={(e) => setDataDe(e.target.value)}
                disabled={loading}
                aria-label="Data inicial de recebimento"
                className="pl-9 bg-white border-[#E7E5E4]"
              />
            </div>

            {/* Data final */}
            <div className="relative">
              <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#78716C]" />
              <Input
                type="date"
                value={dataAte}
                onChange={(e) => setDataAte(e.target.value)}
                disabled={loading}
                aria-label="Data final de recebimento"
                className="pl-9 bg-white border-[#E7E5E4]"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* CONTEÚDO PRINCIPAL (Estados: LOADING, EMPTY, ERROR, SUCCESS) */}
      {loading ? (
        // ESTADO 1: LOADING (Skeletons no formato de tabela / cards)
        <div className="space-y-4">
          <div className="hidden md:block rounded-md border border-border bg-card overflow-hidden">
            <Table className="grafite-head">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[140px]">Data e Hora</TableHead>
                  <TableHead className="w-[110px]">Resultado</TableHead>
                  <TableHead className="w-[100px]">Nota</TableHead>
                  <TableHead>Fornecedor</TableHead>
                  <TableHead className="w-[120px]">Valor</TableHead>
                  <TableHead className="w-[110px]">Origem</TableHead>
                  <TableHead className="w-[180px]">Chave de Acesso</TableHead>
                  <TableHead className="w-[90px] text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Array.from({ length: 6 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-6 w-20 rounded-full" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-16" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-40" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="h-8 w-16 ml-auto rounded-md" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="md:hidden space-y-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Card key={idx} className="border-[#E7E5E4] p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-32" />
              </Card>
            ))}
          </div>
        </div>
      ) : recebimentos.length === 0 ? (
        // ESTADO 2: EMPTY (Centralizado com mensagem e ação de recarregar)
        <Card className="border-[#E7E5E4] bg-white">
          <CardContent className="py-16 px-6 text-center max-w-md mx-auto space-y-4">
            <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto shadow-2xs">
              <Inbox className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                Nenhum recebimento automático ainda
              </h3>
              <p className="text-sm text-[#78716C] leading-relaxed">
                As notas fiscais recebidas aparecerão aqui automaticamente quando o webhook da Sefaz
                entregá-las ao sistema.
              </p>
            </div>
            <div className="pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => refresh()}
                className="border-[#E7E5E4] text-[#1C1917] hover:bg-[#F5F5F4]"
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Verificar novamente
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        // ESTADO 4: SUCCESS (Tabela em desktop / Cards no mobile com transição sutil)
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* Visualização Desktop (Tabela) */}
          <div className="hidden md:block rounded-lg border border-border bg-card overflow-hidden shadow-2xs">
            {/* Cabecalho no padrao Grafite (21/11). Antes: TableRow com
                `bg-[#F5F5F4]/70` (cinza claro) e CADA TableHead com
                `text-[#1C1917]` (quase preto) — o cinza sobre cinza que o Fabio
                apontou. As cores estavam declaradas por elemento, vencendo o
                componente; `.grafite-head` poe tinta + Papel e forca
                `color: inherit` em button/span/svg. */}
            <Table className="grafite-head">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[150px] font-semibold">Data e Hora</TableHead>
                  <TableHead className="w-[120px] font-semibold">Resultado</TableHead>
                  <TableHead className="w-[100px] font-semibold">Nota</TableHead>
                  <TableHead className="font-semibold">Fornecedor</TableHead>
                  <TableHead className="w-[130px] font-semibold">Valor</TableHead>
                  <TableHead className="w-[110px] font-semibold">Origem</TableHead>
                  <TableHead className="w-[190px] font-semibold">Chave de Acesso</TableHead>
                  <TableHead className="w-[130px] text-right font-semibold">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recebimentos.map((item) => {
                  const cfg = RESULTADO_CONFIG[item.resultado] || RESULTADO_CONFIG.ignorado
                  return (
                    <TableRow
                      key={item.id}
                      onClick={() => handleRowClick(item)}
                      className={`cursor-pointer transition-colors ${
                        item.lancamento_id ? 'hover:bg-primary/10' : 'hover:bg-muted/30'
                      }`}
                      title={
                        item.lancamento_id
                          ? 'Clique para ir ao Lançamento correspondente'
                          : 'Clique para ver detalhes do recebimento'
                      }
                    >
                      {/* Data e hora PT-BR */}
                      <TableCell className="text-xs text-[#1C1917] font-medium whitespace-nowrap">
                        {formatDateTimePTBR(item.data_recebimento)}
                      </TableCell>

                      {/* Badge de resultado PT-BR */}
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`font-medium text-xs px-2.5 py-0.5 rounded-full ${cfg.badgeClass}`}
                        >
                          {cfg.label}
                        </Badge>
                      </TableCell>

                      {/* Nota */}
                      <TableCell className="text-xs font-mono font-medium text-[#1C1917]">
                        {item.numero_nota ? `#${item.numero_nota}` : '—'}
                      </TableCell>

                      {/* Fornecedor */}
                      <TableCell
                        className="text-xs text-[#1C1917] font-medium max-w-[220px] truncate"
                        title={item.fornecedor || ''}
                      >
                        {item.fornecedor || '—'}
                      </TableCell>

                      {/* Valor formatado BRL */}
                      <TableCell className="text-xs font-medium text-[#1C1917] whitespace-nowrap">
                        {formatCurrencyBRL(item.valor)}
                      </TableCell>

                      {/* Origem */}
                      <TableCell className="text-xs text-[#78716C] capitalize truncate max-w-[110px]">
                        {item.origem || 'automática'}
                      </TableCell>

                      {/* Chave de acesso truncada + botão de cópia */}
                      <TableCell>
                        {item.chave_acesso ? (
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#78716C]">
                              {truncateKey(item.chave_acesso)}
                            </span>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-[#78716C] hover:text-[#1C1917]"
                              onClick={(e) => handleCopyChave(item.chave_acesso, item.id, e)}
                              aria-label="Copiar chave de acesso"
                              title="Copiar chave de acesso"
                            >
                              {copiedId === item.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#78716C]">—</span>
                        )}
                      </TableCell>

                      {/* Ações */}
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {item.lancamento_id ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-primary hover:bg-primary/10 px-2 font-medium"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigate(`/lancamentos?lancamento_id=${item.lancamento_id}`)
                              }}
                              title="Abrir lançamento"
                            >
                              Lançamento
                              <ExternalLink className="w-3 h-3 ml-1" />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-[#78716C] hover:text-[#1C1917] px-2 font-medium"
                              onClick={(e) => {
                                e.stopPropagation()
                                setDetalhesItem(item)
                              }}
                              title="Ver detalhes"
                            >
                              Detalhes
                              <Info className="w-3.5 h-3.5 ml-1" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {/* Visualização Mobile (Cards) */}
          <div className="md:hidden space-y-3">
            {recebimentos.map((item) => {
              const cfg = RESULTADO_CONFIG[item.resultado] || RESULTADO_CONFIG.ignorado
              return (
                <Card
                  key={item.id}
                  onClick={() => handleRowClick(item)}
                  className={`border-[#E7E5E4] p-4 cursor-pointer transition-colors ${
                    item.lancamento_id ? 'hover:bg-primary/10' : 'hover:bg-muted/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-medium text-[#78716C]">
                      {formatDateTimePTBR(item.data_recebimento)}
                    </span>
                    <Badge
                      variant="outline"
                      className={`font-medium text-[11px] px-2 py-0.5 rounded-full ${cfg.badgeClass}`}
                    >
                      {cfg.label}
                    </Badge>
                  </div>

                  <div className="mt-2 space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#1C1917] truncate">
                        {item.fornecedor || 'Fornecedor não identificado'}
                      </span>
                      {item.numero_nota && (
                        <span className="font-mono text-xs font-medium text-[#78716C] shrink-0">
                          #{item.numero_nota}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-[#1C1917]">
                      {formatCurrencyBRL(item.valor)}
                    </div>
                  </div>

                  {item.chave_acesso && (
                    <div className="mt-3 pt-3 border-t border-[#E7E5E4]/70 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-[#78716C] truncate">
                        {truncateKey(item.chave_acesso)}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-[#78716C] hover:text-[#1C1917] shrink-0"
                        onClick={(e) => handleCopyChave(item.chave_acesso, item.id, e)}
                        aria-label="Copiar chave de acesso"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </Button>
                    </div>
                  )}

                  <div className="mt-3 pt-2 flex items-center justify-between text-xs text-[#78716C]">
                    <span className="truncate">Origem: {item.origem || 'automática'}</span>
                    {item.lancamento_id ? (
                      <span
                        className="text-primary font-medium flex items-center gap-1"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate(`/lancamentos?lancamento_id=${item.lancamento_id}`)
                        }}
                      >
                        Ver lançamento <ExternalLink className="w-3 h-3" />
                      </span>
                    ) : (
                      <span className="text-[#1C1917] font-medium flex items-center gap-1">
                        Detalhes <Info className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </Card>
              )
            })}
          </div>

          {/* PAGINADOR PADRAO DO SISTEMA (Fabio, 21/11).
              Antes: "Pagina X de Y (N registros) | Anterior | Proxima" escrito a
              mao, sem primeira/ultima e sem itens por pagina. Com centenas de
              recebimentos navegar era so de um em um. */}
          <PaginadorGrafite
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            shown={recebimentos.length}
            perPage={perPage}
            onPageChange={setPage}
            onPerPageChange={(novo) => {
              setPerPage(novo)
              setPage(1)
            }}
            itemLabel="recebimentos"
            loading={loading}
            idSuffix="nfe-recebimentos"
          />
        </div>
      )}

      {/* DIALOG DE DETALHES DO RECEBIMENTO */}
      <Dialog open={!!detalhesItem} onOpenChange={(open) => !open && setDetalhesItem(null)}>
        <DialogContent className="max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#1C1917] flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              Detalhes do Recebimento Automático
            </DialogTitle>
            <DialogDescription className="text-xs text-[#78716C]">
              Informações completas do XML recebido e do processamento realizado.
            </DialogDescription>
          </DialogHeader>

          {detalhesItem && (
            <div className="space-y-4 pt-2">
              {/* Status e identificação */}
              <div className="flex items-center justify-between pb-3 border-b border-[#E7E5E4]">
                <div>
                  <span className="text-xs text-[#78716C] block">Resultado</span>
                  <Badge
                    variant="outline"
                    className={`mt-1 font-medium text-xs px-2.5 py-0.5 rounded-full ${
                      (RESULTADO_CONFIG[detalhesItem.resultado] || RESULTADO_CONFIG.ignorado)
                        .badgeClass
                    }`}
                  >
                    {(RESULTADO_CONFIG[detalhesItem.resultado] || RESULTADO_CONFIG.ignorado).label}
                  </Badge>
                </div>
                <div className="text-right">
                  <span className="text-xs text-[#78716C] block">Data e Hora</span>
                  <span className="text-xs font-medium text-[#1C1917] block mt-1">
                    {formatDateTimePTBR(detalhesItem.data_recebimento)}
                  </span>
                </div>
              </div>

              {/* Mensagem humanizada PT-BR */}
              <div className="rounded-lg bg-[#F5F5F4] p-3 border border-[#E7E5E4]/80 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                  <AlertCircle className="w-4 h-4 text-primary" />
                  Resumo do Processamento
                </div>
                <p className="text-xs text-[#1C1917] leading-relaxed">
                  {detalhesItem.mensagem || 'Nenhuma observação informada.'}
                </p>
              </div>

              {/* Metadados da Nota */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[#78716C] block">Nota Fiscal</span>
                  <span className="font-semibold text-[#1C1917] font-mono mt-0.5 block">
                    {detalhesItem.numero_nota ? `#${detalhesItem.numero_nota}` : 'Não informada'}
                  </span>
                </div>
                <div>
                  <span className="text-[#78716C] block">Valor Total</span>
                  <span className="font-semibold text-[#1C1917] mt-0.5 block">
                    {formatCurrencyBRL(detalhesItem.valor)}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#78716C] block">Fornecedor</span>
                  <span className="font-medium text-[#1C1917] mt-0.5 block">
                    {detalhesItem.fornecedor || 'Não identificado'}
                  </span>
                </div>
                <div>
                  <span className="text-[#78716C] block">Arquivo XML</span>
                  <span
                    className="font-mono text-[#1C1917] mt-0.5 block truncate"
                    title={detalhesItem.arquivo}
                  >
                    {detalhesItem.arquivo || 'arquivo.xml'}
                  </span>
                </div>
                <div>
                  <span className="text-[#78716C] block">Origem</span>
                  <span className="text-[#1C1917] mt-0.5 block capitalize">
                    {detalhesItem.origem || 'automática'}
                  </span>
                </div>
              </div>

              {/* Chave de Acesso */}
              {detalhesItem.chave_acesso && (
                <div className="space-y-1 pt-1">
                  <span className="text-xs text-[#78716C] block">
                    Chave de Acesso Sefaz (44 dígitos)
                  </span>
                  <div className="flex items-center gap-2 p-2 bg-[#F5F5F4] rounded-md border border-[#E7E5E4]">
                    <span className="font-mono text-xs text-[#1C1917] break-all select-all flex-1">
                      {detalhesItem.chave_acesso}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-[#78716C] hover:text-[#1C1917] shrink-0"
                      onClick={() => handleCopyChave(detalhesItem.chave_acesso, detalhesItem.id)}
                      aria-label="Copiar chave de acesso"
                      title="Copiar chave de acesso"
                    >
                      {copiedId === detalhesItem.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              )}

              {/* Botões do Dialog */}
              <div className="pt-3 border-t border-[#E7E5E4] flex justify-end gap-2">
                {detalhesItem.lancamento_id && (
                  <Button
                    onClick={() => {
                      const targetId = detalhesItem.lancamento_id
                      setDetalhesItem(null)
                      navigate(`/lancamentos?lancamento_id=${targetId}`)
                    }}
                    className="bg-primary hover:bg-[#731e34] text-primary-foreground text-xs h-9"
                  >
                    Abrir Lançamento
                    <ExternalLink className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={() => setDetalhesItem(null)}
                  className="border-[#E7E5E4] text-xs h-9"
                >
                  Fechar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
