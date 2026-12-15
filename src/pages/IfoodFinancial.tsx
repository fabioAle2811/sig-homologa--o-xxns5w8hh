import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  RefreshCw,
  Download,
  ArrowDownCircle,
  ArrowUpCircle,
  Wallet,
  Loader2,
  Inbox,
  FilterX,
  Receipt,
  Landmark,
  CalendarClock,
  FileSpreadsheet,
  ShoppingBag,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToastAction } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import { fetchActiveBranches } from '@/services/branch'
import type { BranchOption } from '@/types/caixa'
import {
  listFinEvents,
  resumoFinPorDia,
  totaisFin,
  dispararPull,
  exportCsv,
  type IfoodFinEvent,
  type ResumoFinDia,
} from '@/services/ifoodFinancial'
import {
  listSales,
  listSettlements,
  listAnticipations,
  listRecon,
  resumoRecon,
  dispararPullSales,
  dispararPullSettlements,
  dispararPullAnticipations,
  dispararPullRecon,
  exportReconCsv,
  type IfoodFinSale,
  type IfoodFinSettlement,
  type IfoodFinAnticipation,
  type IfoodFinRecon,
  type ReconResumo,
} from '@/services/ifoodFinancialFamilies'

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}
function daysAgoStr(n: number): string {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
}
function mesAnteriorStr(): string {
  const d = new Date()
  const m = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`
}

/** Estado vazio padrão — nunca "R$ 0,00" sem dizer que a consulta rodou. */
function EmptyState({
  titulo,
  descricao,
  onLimpar,
}: {
  titulo: string
  descricao: string
  onLimpar?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center max-w-md mx-auto text-center space-y-3 py-12">
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
        <Inbox className="w-6 h-6" />
      </div>
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-foreground">{titulo}</h3>
        <p className="text-sm text-muted-foreground/80">{descricao}</p>
      </div>
      {onLimpar && (
        <Button onClick={onLimpar} className="min-h-[44px] focus-visible:ring-2">
          <FilterX className="w-4 h-4 mr-2" /> Limpar filtros
        </Button>
      )}
    </div>
  )
}

export default function IfoodFinancial() {
  const { toast } = useToast()

  const [branches, setBranches] = useState<BranchOption[]>([])
  const [loadingBranches, setLoadingBranches] = useState(true)
  const [aba, setAba] = useState('events')

  const [filial, setFilial] = useState<string>('')
  const [dataDe, setDataDe] = useState<string>(daysAgoStr(30))
  const [dataAte, setDataAte] = useState<string>(todayStr())
  const [direcao, setDirecao] = useState<string>('')
  const [impacto, setImpacto] = useState<string>('')
  const [busca, setBusca] = useState<string>('')
  const [buscaDeb, setBuscaDeb] = useState<string>('')

  // ── Events ──
  const [events, setEvents] = useState<IfoodFinEvent[]>([])
  const [resumo, setResumo] = useState<ResumoFinDia[]>([])
  const [totais, setTotais] = useState({ creditos: 0, debitos: 0, saldo: 0, total: 0 })
  const [totalItems, setTotalItems] = useState(0)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(75)
  const [loading, setLoading] = useState(true)
  const [pulling, setPulling] = useState(false)
  const [pullMsg, setPullMsg] = useState('')
  const [ultimoLote, setUltimoLote] = useState('')

  // ── Sales ──
  const [sales, setSales] = useState<IfoodFinSale[]>([])
  const [salesTotal, setSalesTotal] = useState(0)
  const [loadingSales, setLoadingSales] = useState(false)

  // ── Settlements ──
  const [settlements, setSettlements] = useState<IfoodFinSettlement[]>([])
  const [settTotal, setSettTotal] = useState(0)
  const [loadingSett, setLoadingSett] = useState(false)

  // ── Anticipations ──
  const [anticips, setAnticips] = useState<IfoodFinAnticipation[]>([])
  const [anticipTotal, setAnticipTotal] = useState(0)
  const [loadingAnt, setLoadingAnt] = useState(false)

  // ── Reconciliation ──
  const [recons, setRecons] = useState<IfoodFinRecon[]>([])
  const [reconTotal, setReconTotal] = useState(0)
  const [reconResumo, setReconResumo] = useState<ReconResumo>({
    total: 0,
    sim: 0,
    nao: 0,
    indeterminado: 0,
    pedidos: 0,
    semPedido: 0,
    competencias: [],
  })
  const [loadingRecon, setLoadingRecon] = useState(false)
  const [competencia, setCompetencia] = useState<string>(mesAnteriorStr())
  const [reconImpacto, setReconImpacto] = useState<string>('')
  const [reconBusca, setReconBusca] = useState<string>('')

  const branchMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const b of branches) map.set(b.id, b.nome)
    return map
  }, [branches])

  const carregarFiliais = useCallback(async () => {
    setLoadingBranches(true)
    try {
      setBranches(await fetchActiveBranches())
    } catch (err) {
      console.error('[IfoodFinancial] Erro ao carregar filiais:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar as filiais',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => void carregarFiliais()}>
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setLoadingBranches(false)
    }
  }, [toast])

  useEffect(() => {
    void carregarFiliais()
  }, [carregarFiliais])

  const filters = useMemo(
    () => ({
      filial: filial || undefined,
      dataDe: dataDe || undefined,
      dataAte: dataAte ? dataAte + ' 23:59:59' : undefined,
      direcao: (direcao || undefined) as 'CREDIT' | 'DEBIT' | undefined,
      impacto: impacto || undefined,
      busca: buscaDeb || undefined,
      page,
      perPage,
    }),
    [filial, dataDe, dataAte, direcao, impacto, buscaDeb, page, perPage],
  )

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const [ev, rz, tt] = await Promise.all([
        listFinEvents(filters, branchMap),
        resumoFinPorDia({ ...filters, page: undefined, perPage: undefined }),
        totaisFin({ ...filters, page: undefined, perPage: undefined }),
      ])
      setEvents(ev.records)
      setTotalItems(ev.totalItems)
      setResumo(rz)
      setTotais(tt)
      if (ev.records.length > 0) setUltimoLote(ev.records[0].lote_id || '')
    } catch (err) {
      console.error('[IfoodFinancial] Erro ao carregar eventos:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar os eventos financeiros',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => void carregar()}>
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setLoading(false)
    }
  }, [filters, branchMap, toast])

  const carregarSales = useCallback(async () => {
    setLoadingSales(true)
    try {
      const r = await listSales({ perPage: 50 }, branchMap)
      setSales(r.records)
      setSalesTotal(r.totalItems)
    } finally {
      setLoadingSales(false)
    }
  }, [branchMap])

  const carregarSett = useCallback(async () => {
    setLoadingSett(true)
    try {
      const r = await listSettlements({ perPage: 50 }, branchMap)
      setSettlements(r.records)
      setSettTotal(r.totalItems)
    } finally {
      setLoadingSett(false)
    }
  }, [branchMap])

  const carregarAnt = useCallback(async () => {
    setLoadingAnt(true)
    try {
      const r = await listAnticipations({ perPage: 50 }, branchMap)
      setAnticips(r.records)
      setAnticipTotal(r.totalItems)
    } finally {
      setLoadingAnt(false)
    }
  }, [branchMap])

  const carregarRecon = useCallback(async () => {
    setLoadingRecon(true)
    try {
      const [r, rz] = await Promise.all([
        listRecon(
          {
            perPage: 50,
            competencia: competencia || undefined,
            impacto: reconImpacto || undefined,
            busca: reconBusca || undefined,
          },
          branchMap,
        ),
        resumoRecon(competencia || undefined),
      ])
      setRecons(r.records)
      setReconTotal(r.totalItems)
      setReconResumo(rz)
    } finally {
      setLoadingRecon(false)
    }
  }, [branchMap, competencia, reconImpacto, reconBusca])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // carrega a aba ativa
  useEffect(() => {
    if (aba === 'sales' && sales.length === 0) void carregarSales()
    if (aba === 'settlements' && settlements.length === 0) void carregarSett()
    if (aba === 'anticipations' && anticips.length === 0) void carregarAnt()
    if (aba === 'reconciliation' && recons.length === 0) void carregarRecon()
  }, [
    aba,
    sales.length,
    settlements.length,
    anticips.length,
    recons.length,
    carregarSales,
    carregarSett,
    carregarAnt,
    carregarRecon,
  ])

  useEffect(() => {
    const t = setTimeout(() => setBuscaDeb(busca), 400)
    return () => clearTimeout(t)
  }, [busca])

  const handlePull = async () => {
    setPulling(true)
    setPullMsg('')
    try {
      const r = (await dispararPull({ dias: 7 })) as Record<string, unknown>
      if (r && r.success === false) {
        setPullMsg('Erro: ' + String(r.error || 'falha no pull'))
      } else {
        const ev =
          (r as { events?: { criados?: number; atualizados?: number; recebidos?: number } })
            .events || {}
        setPullMsg(
          `Pull OK: ${ev.recebidos ?? 0} eventos recebidos (+${ev.criados ?? 0} novos, ~${ev.atualizados ?? 0} atualizados)`,
        )
        await carregar()
      }
    } catch (err) {
      setPullMsg('Erro no pull: ' + String(err))
    } finally {
      setPulling(false)
    }
  }

  const pullSales = async () => {
    setLoadingSales(true)
    try {
      const r = (await dispararPullSales()) as Record<string, unknown>
      toast({ title: 'Sales: pull concluído', description: JSON.stringify(r).slice(0, 220) })
      await carregarSales()
    } catch (err) {
      toast({ variant: 'destructive', title: 'Falha no pull de Sales', description: String(err) })
    } finally {
      setLoadingSales(false)
    }
  }

  const pullSett = async () => {
    setLoadingSett(true)
    try {
      const r = (await dispararPullSettlements(dataDe, dataAte)) as Record<string, unknown>
      toast({ title: 'Settlements: pull concluído', description: JSON.stringify(r).slice(0, 220) })
      await carregarSett()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Falha no pull de Settlements',
        description: String(err),
      })
    } finally {
      setLoadingSett(false)
    }
  }

  const pullAnt = async () => {
    setLoadingAnt(true)
    try {
      const r = (await dispararPullAnticipations(dataDe, dataAte)) as Record<string, unknown>
      toast({
        title: 'Anticipations: consulta concluída',
        description: JSON.stringify(r).slice(0, 220),
      })
      await carregarAnt()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Falha na consulta de Anticipations',
        description: String(err),
      })
    } finally {
      setLoadingAnt(false)
    }
  }

  const pullRecon = async (onDemand = false) => {
    setLoadingRecon(true)
    try {
      const r = (await dispararPullRecon(competencia, onDemand)) as Record<string, unknown>
      toast({
        title: 'Reconciliation: pull concluído',
        description: JSON.stringify(r).slice(0, 220),
      })
      await carregarRecon()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Falha no pull de Reconciliation',
        description: String(err),
      })
    } finally {
      setLoadingRecon(false)
    }
  }

  const limparFiltros = useCallback(() => {
    setFilial('')
    setDataDe(daysAgoStr(30))
    setDataAte(todayStr())
    setDirecao('')
    setImpacto('')
    setBusca('')
    setBuscaDeb('')
    setPage(1)
  }, [])

  const maxAbs = useMemo(
    () => Math.max(1, ...resumo.map((r) => Math.max(r.creditos, r.debitos))),
    [resumo],
  )

  const somaSales = useMemo(() => sales.reduce((a, s) => a + s.saldo_venda, 0), [sales])
  const somaRepasse = useMemo(
    () => settlements.filter((s) => s.e_repasse).reduce((a, s) => a + s.valor, 0),
    [settlements],
  )
  const somaAntecip = useMemo(() => anticips.reduce((a, s) => a + s.valor, 0), [anticips])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Financial iFood (API oficial)</h1>
          <p className="text-sm text-muted-foreground">
            As 6 famílias do Financial v3 via merchant-api — eventos, vendas, repasses, antecipações
            e a conciliação oficial.{' '}
            {ultimoLote && <span className="font-mono text-xs">Último pull: {ultimoLote}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pullMsg && (
            <span className="text-xs text-muted-foreground max-w-[280px]">{pullMsg}</span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (aba === 'sales') void carregarSales()
              else if (aba === 'settlements') void carregarSett()
              else if (aba === 'anticipations') void carregarAnt()
              else if (aba === 'reconciliation') void carregarRecon()
              else void carregar()
            }}
            disabled={loading}
            aria-label="Recarregar"
            className="min-h-[44px] focus-visible:ring-2"
          >
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} /> Recarregar
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (aba === 'sales') void pullSales()
              else if (aba === 'settlements') void pullSett()
              else if (aba === 'anticipations') void pullAnt()
              else if (aba === 'reconciliation') void pullRecon(false)
              else void handlePull()
            }}
            disabled={pulling || loadingSales || loadingSett || loadingAnt || loadingRecon}
            aria-label="Puxar dados da API iFood"
            className="min-h-[44px] focus-visible:ring-2"
          >
            {pulling || loadingSales || loadingSett || loadingAnt || loadingRecon ? (
              <Loader2 className="w-4 h-4 mr-1 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4 mr-1" />
            )}
            Puxar da API
          </Button>
        </div>
      </div>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList className="grid w-full grid-cols-5 h-auto">
          <TabsTrigger value="events" className="gap-1.5 py-2 text-xs sm:text-sm">
            <Receipt className="w-4 h-4" /> Eventos
          </TabsTrigger>
          <TabsTrigger value="sales" className="gap-1.5 py-2 text-xs sm:text-sm">
            <ShoppingBag className="w-4 h-4" /> Vendas
          </TabsTrigger>
          <TabsTrigger value="settlements" className="gap-1.5 py-2 text-xs sm:text-sm">
            <Landmark className="w-4 h-4" /> Repasses
          </TabsTrigger>
          <TabsTrigger value="anticipations" className="gap-1.5 py-2 text-xs sm:text-sm">
            <CalendarClock className="w-4 h-4" /> Antecipações
          </TabsTrigger>
          <TabsTrigger value="reconciliation" className="gap-1.5 py-2 text-xs sm:text-sm">
            <FileSpreadsheet className="w-4 h-4" /> Conciliação
          </TabsTrigger>
        </TabsList>

        {/* ══════════════ EVENTOS ══════════════ */}
        <TabsContent value="events" className="space-y-6 mt-6">
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                  <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" /> Créditos
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-emerald-700">{fmtBRL(totais.creditos)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                  <ArrowDownCircle className="w-3.5 h-3.5 text-red-600" /> Débitos
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-red-700">{fmtBRL(totais.debitos)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                  <Wallet className="w-3.5 h-3.5 text-[#2e6073]" /> Saldo do repasse
                  {impacto === 'SIM' ? '' : ' (todos os eventos)'}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{fmtBRL(totais.saldo)}</div>
                {impacto !== 'SIM' && (
                  <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                    Soma eventos COM e SEM impacto. Para o repasse, filtre{' '}
                    <span className="font-medium">Com impacto</span>.
                  </p>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">Eventos</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{totais.total.toLocaleString('pt-BR')}</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="pt-4 grid gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <Label className="text-xs">Filial</Label>
                <Select
                  value={filial || 'todas'}
                  disabled={loadingBranches}
                  onValueChange={(v) => {
                    setFilial(v === 'todas' ? '' : v)
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="min-h-[44px] focus-visible:ring-2">
                    {loadingBranches ? (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Carregando...</span>
                      </div>
                    ) : (
                      <SelectValue placeholder="Todas" />
                    )}
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todos</SelectItem>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">De</Label>
                <Input
                  type="date"
                  value={dataDe}
                  className="min-h-[44px] focus-visible:ring-2"
                  onChange={(e) => {
                    setDataDe(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Até</Label>
                <Input
                  type="date"
                  value={dataAte}
                  className="min-h-[44px] focus-visible:ring-2"
                  onChange={(e) => {
                    setDataAte(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Direção</Label>
                <Select
                  value={direcao || 'todas'}
                  onValueChange={(v) => {
                    setDirecao(v === 'todas' ? '' : v)
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="min-h-[44px] focus-visible:ring-2">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas</SelectItem>
                    <SelectItem value="CREDIT">Crédito</SelectItem>
                    <SelectItem value="DEBIT">Débito</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Impacto repasse</Label>
                <Select
                  value={impacto || 'todos'}
                  onValueChange={(v) => {
                    setImpacto(v === 'todos' ? '' : v)
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="min-h-[44px] focus-visible:ring-2">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="SIM">Com impacto</SelectItem>
                    <SelectItem value="NAO">Sem impacto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Buscar</Label>
                <Input
                  placeholder="descrição, categoria, pedido…"
                  value={busca}
                  className="min-h-[44px] focus-visible:ring-2 placeholder:text-muted-foreground/45"
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          {resumo.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Movimento por dia</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {resumo.slice(-14).map((r) => (
                  <div key={r.data} className="flex items-center gap-2 text-xs">
                    <span className="w-20 shrink-0 font-mono text-muted-foreground">
                      {r.data.slice(5)}
                    </span>
                    <div className="flex-1 flex items-center gap-0.5">
                      <div
                        className="h-3 rounded-l bg-emerald-500/80"
                        style={{ width: `${(r.creditos / maxAbs) * 100}%` }}
                        title={`Créditos ${fmtBRL(r.creditos)}`}
                      />
                      <div
                        className="h-3 rounded-r bg-red-500/80"
                        style={{ width: `${(r.debitos / maxAbs) * 100}%` }}
                        title={`Débitos ${fmtBRL(r.debitos)}`}
                      />
                    </div>
                    <span className="w-24 shrink-0 text-right font-mono font-medium">
                      {fmtBRL(r.saldo)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm">Eventos financeiros</CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="font-mono text-xs">
                  {totalItems.toLocaleString('pt-BR')} registros
                </Badge>
                <Select
                  value={String(perPage)}
                  onValueChange={(v) => {
                    setPerPage(Number(v))
                    setPage(1)
                  }}
                >
                  <SelectTrigger className="h-9 w-[88px] text-xs min-h-[44px] focus-visible:ring-2">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[50, 75, 150, 300].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}/pág
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportCsv(events, `ifood-eventos-${dataDe}_${dataAte}.csv`)}
                  disabled={events.length === 0}
                  className="min-h-[44px] focus-visible:ring-2"
                >
                  <Download className="w-4 h-4 mr-1" /> CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Data</th>
                      <th className="px-3 py-2 font-medium">Filial</th>
                      <th className="px-3 py-2 font-medium">Direção</th>
                      <th className="px-3 py-2 font-medium text-right">Valor</th>
                      <th className="px-3 py-2 font-medium">Categoria</th>
                      <th className="px-3 py-2 font-medium">Descrição</th>
                      <th className="px-3 py-2 font-medium">Pedido</th>
                      <th className="px-3 py-2 font-medium">Pagto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading &&
                      Array.from({ length: 8 }).map((_, i) => (
                        <tr key={`sk${i}`} className="border-b">
                          {Array.from({ length: 8 }).map((__, j) => (
                            <td key={j} className="px-3 py-2">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          ))}
                        </tr>
                      ))}
                    {!loading && events.length === 0 && (
                      <tr>
                        <td colSpan={8}>
                          <EmptyState
                            titulo="Nenhum evento encontrado"
                            descricao="Não há eventos financeiros para os filtros selecionados. Tente ajustar o período ou limpar os filtros."
                            onLimpar={limparFiltros}
                          />
                        </td>
                      </tr>
                    )}
                    {!loading &&
                      events.map((ev) => (
                        <tr key={ev.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                            {ev.created_at_event.slice(0, 10)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {ev.filial || (
                              <span className="text-muted-foreground/45 italic">Sem filial</span>
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {ev.direcao === 'CREDIT' ? (
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                                Crédito
                              </Badge>
                            ) : (
                              <Badge className="bg-red-100 text-red-800 hover:bg-red-100">
                                Débito
                              </Badge>
                            )}
                          </td>
                          <td
                            className={`px-3 py-1.5 text-right font-mono font-medium ${ev.direcao === 'DEBIT' ? 'text-red-700' : 'text-emerald-700'}`}
                          >
                            {fmtBRL(ev.amount)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">{ev.category_name || '—'}</td>
                          <td
                            className="px-3 py-1.5 text-xs max-w-[260px] truncate"
                            title={ev.description}
                          >
                            {ev.description || '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">
                            {ev.order_id ? ev.order_id.slice(0, 8) : '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">
                            {ev.payment_date || '—'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              {totalPagesNav(totalItems, perPage, page, setPage)}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ══════════════ VENDAS ══════════════ */}
        <TabsContent value="sales" className="space-y-6 mt-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Vendas no recorte
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{salesTotal.toLocaleString('pt-BR')}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Saldo das vendas (página)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-emerald-700">{fmtBRL(somaSales)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Cobertura
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xs text-muted-foreground">{sales[0]?.cobertura || '—'}</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm">Vendas (Sales)</CardTitle>
              <Badge variant="outline" className="font-mono text-xs">
                {salesTotal.toLocaleString('pt-BR')} registros
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Data</th>
                      <th className="px-3 py-2 font-medium">Pedido</th>
                      <th className="px-3 py-2 font-medium">Filial</th>
                      <th className="px-3 py-2 font-medium text-right">Cesta</th>
                      <th className="px-3 py-2 font-medium text-right">Entrega</th>
                      <th className="px-3 py-2 font-medium text-right">Taxa serviço</th>
                      <th className="px-3 py-2 font-medium text-right">Comissão</th>
                      <th className="px-3 py-2 font-medium text-right">Tx transação</th>
                      <th className="px-3 py-2 font-medium text-right">Benefício</th>
                      <th className="px-3 py-2 font-medium text-right">Saldo</th>
                      <th className="px-3 py-2 font-medium">Pgto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingSales &&
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={`sk${i}`} className="border-b">
                          {Array.from({ length: 11 }).map((__, j) => (
                            <td key={j} className="px-3 py-2">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          ))}
                        </tr>
                      ))}
                    {!loadingSales && sales.length === 0 && (
                      <tr>
                        <td colSpan={11}>
                          <EmptyState
                            titulo="Nenhuma venda neste recorte"
                            descricao="A consulta rodou e não retornou vendas. No ambiente de homologação a API declara 2 vendas e entrega 1 — ausência aqui não significa zero de faturamento."
                          />
                        </td>
                      </tr>
                    )}
                    {!loadingSales &&
                      sales.map((s) => (
                        <tr key={s.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                            {s.data_venda || '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">{s.short_id || '—'}</td>
                          <td className="px-3 py-1.5 text-xs">
                            {s.filial || (
                              <span className="text-muted-foreground/45 italic">Sem filial</span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs">
                            {fmtBRL(s.valor_cesta)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs">
                            {fmtBRL(s.valor_entrega)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs">
                            {fmtBRL(s.valor_taxa_servico)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-red-700">
                            {fmtBRL(s.comissao)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-red-700">
                            {fmtBRL(s.taxa_transacao)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-emerald-700">
                            {fmtBRL(s.beneficio_ifood)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-medium">
                            {fmtBRL(s.saldo_venda)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {s.pgto_metodo || '—'}
                            {s.pgto_responsavel && (
                              <span className="ml-1 text-muted-foreground">
                                ({s.pgto_responsavel})
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ══════════════ REPASSES ══════════════ */}
        <TabsContent value="settlements" className="space-y-6 mt-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Componentes
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{settTotal.toLocaleString('pt-BR')}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Repasse (só type=REPASSE)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-emerald-700">{fmtBRL(somaRepasse)}</div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Somar todos os componentes dobra o valor
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Conta de destino
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xs text-muted-foreground leading-relaxed">
                  {settlements.find((s) => s.e_repasse)?.banco || '—'}
                  {settlements.find((s) => s.e_repasse) && (
                    <>
                      <br />
                      ag {settlements.find((s) => s.e_repasse)?.agencia} · cc{' '}
                      {settlements.find((s) => s.e_repasse)?.conta}
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm">Repasses (Settlements)</CardTitle>
              <Badge variant="outline" className="font-mono text-xs">
                {settTotal.toLocaleString('pt-BR')} registros
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Pagamento</th>
                      <th className="px-3 py-2 font-medium">Filial</th>
                      <th className="px-3 py-2 font-medium">Tipo</th>
                      <th className="px-3 py-2 font-medium text-right">Valor</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Apuração</th>
                      <th className="px-3 py-2 font-medium">Banco</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingSett &&
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={`sk${i}`} className="border-b">
                          {Array.from({ length: 7 }).map((__, j) => (
                            <td key={j} className="px-3 py-2">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          ))}
                        </tr>
                      ))}
                    {!loadingSett && settlements.length === 0 && (
                      <tr>
                        <td colSpan={7}>
                          <EmptyState
                            titulo="Nenhum repasse neste recorte"
                            descricao="A consulta rodou e não retornou repasses para o período. Ajuste as datas e puxe da API."
                          />
                        </td>
                      </tr>
                    )}
                    {!loadingSett &&
                      settlements.map((s) => (
                        <tr key={s.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                            {s.data_pagamento || '—'}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {s.filial || (
                              <span className="text-muted-foreground/45 italic">Sem filial</span>
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            {s.e_repasse ? (
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                                {s.tipo}
                              </Badge>
                            ) : (
                              <Badge variant="outline">{s.tipo}</Badge>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-medium">
                            {fmtBRL(s.valor)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">{s.status || '—'}</td>
                          <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">
                            {s.calculo_inicio && s.calculo_fim
                              ? `${s.calculo_inicio.slice(5)} → ${s.calculo_fim.slice(5)}`
                              : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {s.banco ? (
                              <>
                                {s.banco}
                                {s.agencia && (
                                  <span className="text-muted-foreground">
                                    {' '}
                                    ag {s.agencia} cc {s.conta}
                                  </span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ══════════════ ANTECIPAÇÕES ══════════════ */}
        <TabsContent value="anticipations" className="space-y-6 mt-6">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Títulos antecipados
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{anticipTotal.toLocaleString('pt-BR')}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Valor antecipado
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{fmtBRL(somaAntecip)}</div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm">Antecipações (Anticipations)</CardTitle>
              <Badge variant="outline" className="font-mono text-xs">
                {anticipTotal.toLocaleString('pt-BR')} registros
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Pagamento</th>
                      <th className="px-3 py-2 font-medium">Antecipado em</th>
                      <th className="px-3 py-2 font-medium">Filial</th>
                      <th className="px-3 py-2 font-medium">Tipo</th>
                      <th className="px-3 py-2 font-medium text-right">Bruto</th>
                      <th className="px-3 py-2 font-medium text-right">Taxa</th>
                      <th className="px-3 py-2 font-medium text-right">Líquido</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingAnt &&
                      Array.from({ length: 4 }).map((_, i) => (
                        <tr key={`sk${i}`} className="border-b">
                          {Array.from({ length: 8 }).map((__, j) => (
                            <td key={j} className="px-3 py-2">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          ))}
                        </tr>
                      ))}
                    {!loadingAnt && anticips.length === 0 && (
                      <tr>
                        <td colSpan={8}>
                          <EmptyState
                            titulo="Nenhuma antecipação neste recorte"
                            descricao="A consulta ao iFood rodou com sucesso e não há títulos antecipados no período. Isso é um fato apurado, não uma falha de leitura."
                          />
                        </td>
                      </tr>
                    )}
                    {!loadingAnt &&
                      anticips.map((a) => (
                        <tr key={a.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                            {a.data_pagamento || '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">
                            {a.data_antecipada || '—'}
                          </td>
                          <td className="px-3 py-1.5 text-xs">
                            {a.filial || (
                              <span className="text-muted-foreground/45 italic">Sem filial</span>
                            )}
                          </td>
                          <td className="px-3 py-1.5">
                            <Badge variant="outline">{a.tipo || '—'}</Badge>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs">
                            {fmtBRL(a.valor_bruto)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-red-700">
                            {fmtBRL(a.taxa_antecipacao)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-medium">
                            {fmtBRL(a.valor)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">{a.status || '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ══════════════ CONCILIAÇÃO ══════════════ */}
        <TabsContent value="reconciliation" className="space-y-6 mt-6">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Total do extrato
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">{fmtBRL(reconResumo.total)}</div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {reconTotal.toLocaleString('pt-BR')} lançamentos
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Com impacto (SIM)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-emerald-700">{fmtBRL(reconResumo.sim)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Sem impacto (NAO)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-muted-foreground">
                  {fmtBRL(reconResumo.nao)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-medium text-muted-foreground">
                  Pedidos / sem pedido
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold">
                  {reconResumo.pedidos.toLocaleString('pt-BR')}
                  <span className="text-sm font-normal text-muted-foreground">
                    {' '}
                    / {reconResumo.semPedido}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="pt-4 grid gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <Label className="text-xs">Competência</Label>
                <div className="flex gap-1">
                  <Input
                    type="month"
                    value={competencia}
                    className="min-h-[44px] focus-visible:ring-2"
                    onChange={(e) => setCompetencia(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Impacto no repasse</Label>
                <Select
                  value={reconImpacto || 'todos'}
                  onValueChange={(v) => setReconImpacto(v === 'todos' ? '' : v)}
                >
                  <SelectTrigger className="min-h-[44px] focus-visible:ring-2">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="SIM">Com impacto</SelectItem>
                    <SelectItem value="NAO">Sem impacto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Buscar</Label>
                <Input
                  placeholder="fato gerador, descrição, pedido, título…"
                  value={reconBusca}
                  className="min-h-[44px] focus-visible:ring-2 placeholder:text-muted-foreground/45"
                  onChange={(e) => setReconBusca(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">&nbsp;</Label>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void carregarRecon()}
                    disabled={loadingRecon}
                    className="min-h-[44px] w-full focus-visible:ring-2"
                  >
                    {loadingRecon ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => exportReconCsv(recons, `ifood-conciliacao-${competencia}.csv`)}
                    disabled={recons.length === 0}
                    className="min-h-[44px] w-full focus-visible:ring-2"
                    title="Exportar CSV"
                  >
                    <Download className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => void pullRecon(false)}
              disabled={loadingRecon}
              className="min-h-[44px] focus-visible:ring-2"
            >
              <FileSpreadsheet className="w-4 h-4 mr-1.5" /> Baixar arquivo da competência
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void pullRecon(true)}
              disabled={loadingRecon}
              className="min-h-[44px] focus-visible:ring-2"
              title="Pede ao iFood a geração do arquivo (on-demand) e consulta o mesmo requestId"
            >
              <CalendarClock className="w-4 h-4 mr-1.5" /> Gerar on-demand
            </Button>
            {reconResumo.competencias.length > 0 && (
              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-xs text-muted-foreground">Competências:</span>
                {reconResumo.competencias.slice(0, 6).map((c) => (
                  <Badge
                    key={c}
                    variant={c === competencia ? 'default' : 'outline'}
                    className="font-mono text-xs cursor-pointer"
                    onClick={() => setCompetencia(c)}
                  >
                    {c}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <Card>
            <CardHeader className="pb-2 flex-row items-center justify-between">
              <CardTitle className="text-sm">Conciliação oficial (extrato iFood)</CardTitle>
              <Badge variant="outline" className="font-mono text-xs">
                {reconTotal.toLocaleString('pt-BR')} lançamentos
              </Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Data</th>
                      <th className="px-3 py-2 font-medium">Fato gerador</th>
                      <th className="px-3 py-2 font-medium">Descrição</th>
                      <th className="px-3 py-2 font-medium text-right">Valor</th>
                      <th className="px-3 py-2 font-medium text-right">Base</th>
                      <th className="px-3 py-2 font-medium text-right">%</th>
                      <th className="px-3 py-2 font-medium">Pedido</th>
                      <th className="px-3 py-2 font-medium">Impacto</th>
                      <th className="px-3 py-2 font-medium">Repasse</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingRecon &&
                      Array.from({ length: 6 }).map((_, i) => (
                        <tr key={`sk${i}`} className="border-b">
                          {Array.from({ length: 9 }).map((__, j) => (
                            <td key={j} className="px-3 py-2">
                              <Skeleton className="h-5 w-full" />
                            </td>
                          ))}
                        </tr>
                      ))}
                    {!loadingRecon && recons.length === 0 && (
                      <tr>
                        <td colSpan={9}>
                          <EmptyState
                            titulo="Nenhuma linha de conciliação"
                            descricao="Não há extrato carregado para esta competência. Use “Baixar arquivo da competência” para puxar o CSV oficial do iFood."
                          />
                        </td>
                      </tr>
                    )}
                    {!loadingRecon &&
                      recons.map((r) => (
                        <tr key={r.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">
                            {r.data_fato_gerador.slice(0, 10)}
                          </td>
                          <td className="px-3 py-1.5 text-xs">{r.fato_gerador || '—'}</td>
                          <td
                            className="px-3 py-1.5 text-xs max-w-[280px] truncate"
                            title={r.descricao_lancamento}
                          >
                            {r.descricao_lancamento || '—'}
                          </td>
                          <td
                            className={`px-3 py-1.5 text-right font-mono font-medium ${r.valor < 0 ? 'text-red-700' : 'text-emerald-700'}`}
                          >
                            {fmtBRL(r.valor)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-muted-foreground">
                            {r.base_calculo ? fmtBRL(r.base_calculo) : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs text-muted-foreground">
                            {r.percentual_taxa ? `${r.percentual_taxa}%` : '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">{r.pedido_curto || '—'}</td>
                          <td className="px-3 py-1.5">
                            {r.impacto_no_repasse === 'SIM' ? (
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                                SIM
                              </Badge>
                            ) : r.impacto_no_repasse === 'NAO' ? (
                              <Badge variant="outline">NAO</Badge>
                            ) : (
                              <Badge variant="outline" className="text-amber-700 border-amber-300">
                                indeterminado
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-xs">
                            {r.data_repasse_esperada || '—'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function totalPagesNav(total: number, perPage: number, page: number, setPage: (n: number) => void) {
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  if (totalPages <= 1) return null
  return (
    <div className="flex items-center justify-between px-3 py-2 border-t text-xs text-muted-foreground">
      <span>
        Página {page} de {totalPages}
      </span>
      <div className="flex gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
          className="min-h-[44px] focus-visible:ring-2"
        >
          Anterior
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => setPage(page + 1)}
          className="min-h-[44px] focus-visible:ring-2"
        >
          Próxima
        </Button>
      </div>
    </div>
  )
}
