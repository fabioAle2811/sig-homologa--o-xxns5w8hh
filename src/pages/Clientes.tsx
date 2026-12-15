import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Search, Phone, RefreshCw, AlertCircle, History, X, Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  listClientes,
  fetchHistoricoCliente,
  fetchItensPedido,
  formataTelefone,
  type ClienteComStats,
  type VendaResumo,
  type VendaItemDetalhe,
} from '@/services/clientes'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { useToast } from '@/hooks/use-toast'

/**
 * CRM — Clientes (Bloco 2).
 * Relatório estilo eComanda: card por cliente com registro, último pedido,
 * qtd de pedidos, ticket médio e total. Clique → histórico de pedidos.
 * Fonte: fornecedores (isCliente) × vendas (por nome normalizado).
 */

const fmtBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

const fmtData = (iso: string) => {
  if (!iso) return '—'
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))
  if (isNaN(d.getTime())) return iso
  return d.toLocaleDateString('pt-BR')
}

export default function Clientes() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [apenasRevisar, setApenasRevisar] = useState(false)
  const [page, setPage] = useState(1)
  // Itens por pagina virou estado: o paginador padrao deixa o usuario escolher
  // (antes era 50 fixo e a tela mostrava 141 paginas sem controle nenhum).
  const [perPage, setPerPage] = useState(50)
  const [data, setData] = useState<{
    records: ClienteComStats[]
    totalItems: number
    totalPages: number
  }>({
    records: [],
    totalItems: 0,
    totalPages: 0,
  })
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string>('')

  // histórico (modal)
  const [histAberto, setHistAberto] = useState<ClienteComStats | null>(null)
  const [hist, setHist] = useState<VendaResumo[]>([])
  const [histLoading, setHistLoading] = useState(false)
  const [itensPorPedido, setItensPorPedido] = useState<Record<string, VendaItemDetalhe[]>>({})
  const [pedidoExpandido, setPedidoExpandido] = useState<string | null>(null)
  const [itensLoading, setItensLoading] = useState(false)

  const toggleItens = useCallback(
    async (numeroPedido: string) => {
      if (pedidoExpandido === numeroPedido) {
        setPedidoExpandido(null)
        return
      }
      setPedidoExpandido(numeroPedido)
      if (itensPorPedido[numeroPedido]) return
      setItensLoading(true)
      try {
        const itens = await fetchItensPedido(numeroPedido)
        setItensPorPedido((prev) => ({ ...prev, [numeroPedido]: itens }))
      } finally {
        setItensLoading(false)
      }
    },
    [pedidoExpandido, itensPorPedido],
  )

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => setPage(1), [debounced, apenasRevisar])

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const res = await listClientes({
        search: debounced,
        apenasRevisar,
        page,
        perPage,
      })
      setData(res)
    } catch (e) {
      setErro(String(e))
    } finally {
      setLoading(false)
    }
  }, [debounced, apenasRevisar, page, perPage])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const abrirHistorico = useCallback(async (c: ClienteComStats) => {
    setHistAberto(c)
    setHist([])
    setHistLoading(true)
    try {
      const nn = c.nome_norm || c.nome
      const vendas = await fetchHistoricoCliente(nn.toUpperCase())
      setHist(vendas)
    } finally {
      setHistLoading(false)
    }
  }, [])

  const kpis = useMemo(() => {
    const comStats = data.records.filter((c) => c.stats)
    const totalPedidos = comStats.reduce((s, c) => s + (c.stats?.qtd_pedidos || 0), 0)
    const totalFaturado = comStats.reduce((s, c) => s + (c.stats?.total || 0), 0)
    return { comStats, totalPedidos, totalFaturado }
  }, [data.records])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" />
            Clientes
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {data.totalItems} clientes na base · fonte: Mogo (rel 82) + captura diária
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void carregar()} disabled={loading}>
          <RefreshCw className={'w-4 h-4 mr-2' + (loading ? ' animate-spin' : '')} />
          Atualizar
        </Button>
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por nome ou telefone…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Button
          variant={apenasRevisar ? 'default' : 'outline'}
          size="sm"
          onClick={() => setApenasRevisar((v) => !v)}
        >
          <AlertCircle className="w-4 h-4 mr-2" />
          Revisão
        </Button>
      </div>

      {/* Erro */}
      {erro && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="py-3 text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4" /> Falha ao carregar clientes: {erro}
          </CardContent>
        </Card>
      )}

      {/* Lista */}
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : data.records.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            {apenasRevisar
              ? 'Nenhum cliente pendente de revisão. 🎉'
              : 'Nenhum cliente encontrado.' + (debounced ? ' Ajuste a busca.' : '')}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.records.map((c) => (
            <Card
              key={c.id}
              className={
                'cursor-pointer hover:shadow-md transition-shadow border-[#a7c5c9]' +
                (c.revisar ? ' border-amber-300 bg-amber-50/40' : '')
              }
              onClick={() => void abrirHistorico(c)}
            >
              <CardContent className="py-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{c.nome}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                      <Phone className="w-3 h-3" />
                      {c.telefone ? formataTelefone(c.telefone) : 'sem telefone'}
                    </p>
                  </div>
                  {c.revisar && (
                    <Badge
                      variant="outline"
                      className="bg-amber-100 border-amber-300 text-amber-800 shrink-0"
                    >
                      revisar
                    </Badge>
                  )}
                </div>

                {c.stats ? (
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <div className="rounded-lg bg-[#f6f1ea] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Último pedido
                      </p>
                      <p className="text-sm font-semibold">{fmtData(c.stats.ultimo_pedido)}</p>
                    </div>
                    <div className="rounded-lg bg-[#f6f1ea] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Pedidos
                      </p>
                      <p className="text-sm font-semibold">{c.stats.qtd_pedidos}</p>
                    </div>
                    <div className="rounded-lg bg-[#f6f1ea] px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        Ticket médio
                      </p>
                      <p className="text-sm font-semibold">{fmtBRL(c.stats.ticket_medio)}</p>
                    </div>
                    <div className="rounded-lg bg-primary/10 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-primary">Total</p>
                      <p className="text-sm font-bold text-primary">{fmtBRL(c.stats.total)}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground mt-3">
                    Sem pedidos registrados ainda (histórico nasce de out/26).
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* PAGINADOR PADRAO DO SISTEMA (pedido do Fabio, 21/11).
          Antes: "Anterior | Pagina 1 de 141 | Proxima" desenhado na mao, 28px,
          sem primeira/ultima e sem itens por pagina. Com 141 paginas navegar
          era so de um em um. Agora usa o `PaginadorGrafite` das outras telas. */}
      <PaginadorGrafite
        page={page}
        totalPages={data.totalPages}
        totalItems={data.totalItems}
        shown={data.records.length}
        perPage={perPage}
        onPageChange={setPage}
        onPerPageChange={(novo) => {
          setPerPage(novo)
          setPage(1)
        }}
        itemLabel="clientes"
        loading={loading}
        idSuffix="clientes"
      />

      {/* Modal histórico */}
      <Dialog open={!!histAberto} onOpenChange={(o) => !o && setHistAberto(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="w-5 h-5 text-primary" />
              {histAberto?.nome}
            </DialogTitle>
          </DialogHeader>
          {histAberto && (
            <p className="text-xs text-muted-foreground -mt-3">
              {histAberto.telefone ? formataTelefone(histAberto.telefone) : 'sem telefone'} ·{' '}
              histórico desde a captura diária (out/26)
            </p>
          )}
          {histLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : hist.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              Nenhum pedido encontrado para este cliente.
            </p>
          ) : (
            <div className="space-y-2">
              {hist.map((v) => {
                const np = v.numero_pedido
                const expandido = pedidoExpandido === np && np
                const itens = np ? itensPorPedido[np] : undefined
                return (
                  <div key={v.id} className="rounded-lg border border-[#a7c5c9] overflow-hidden">
                    <div
                      className={
                        'flex items-center justify-between gap-3 px-3 py-2' +
                        (np ? ' cursor-pointer hover:bg-[#f6f1ea]' : '')
                      }
                      onClick={() => np && void toggleItens(np)}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {fmtData(v.data)} · {v.canal}
                          {v.canal_detalhe ? ` (${v.canal_detalhe})` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Nº {np || '—'}
                          {v.display_id_ifood ? ` · iFood #${v.display_id_ifood}` : ''} ·{' '}
                          {v.modalidade}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold">{fmtBRL(v.valor)}</p>
                        {v.desconto > 0 && (
                          <p className="text-xs text-muted-foreground">
                            desc. {fmtBRL(v.desconto)}
                            {v.desconto_origem ? ` (${v.desconto_origem})` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                    {expandido && (
                      <div className="border-t border-[#a7c5c9] bg-[#f6f1ea] px-3 py-2">
                        {itensLoading && !itens ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Carregando itens…
                          </div>
                        ) : !itens || itens.length === 0 ? (
                          <p className="text-xs text-muted-foreground py-1">
                            Itens não detalhados (captura de itens começa em 08/10).
                          </p>
                        ) : (
                          <div className="space-y-1">
                            {itens.map((i) => (
                              <div
                                key={i.id}
                                className="flex items-start justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#6a1228]">
                                    {i.quantidade > 0 ? `${i.quantidade}× ` : ''}
                                    {i.produto}
                                    {i.sabores ? (
                                      <span className="text-muted-foreground"> · {i.sabores}</span>
                                    ) : null}
                                  </p>
                                  {i.grupo && (
                                    <p className="text-[10px] text-muted-foreground">{i.grupo}</p>
                                  )}
                                  {i.observacao && (
                                    <p className="text-[10px] italic text-amber-700">
                                      “{i.observacao}”
                                    </p>
                                  )}
                                  {(i.entregador || i.duracao_min !== null) && (
                                    <p className="text-[10px] text-muted-foreground">
                                      🛵 {i.entregador || '—'}
                                      {i.duracao_min !== null ? ` · ${i.duracao_min} min` : ''}
                                      {i.hora_entrega ? ` · entrega ${i.hora_entrega}` : ''}
                                    </p>
                                  )}
                                </div>
                                {i.valor > 0 && (
                                  <span className="shrink-0 font-medium">{fmtBRL(i.valor)}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
