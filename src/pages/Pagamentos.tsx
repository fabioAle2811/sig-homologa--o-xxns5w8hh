import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  RefreshCw,
  Download,
  Wallet,
  Loader2,
  Inbox,
  FilterX,
  Link2,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { useToast } from '@/hooks/use-toast'
import { fetchActiveBranches } from '@/services/branch'
import type { BranchOption } from '@/types/caixa'
import {
  listSettlements,
  listItems,
  totais,
  movimentosCandidatos,
  conciliarBatch,
  exportCsv,
  nomeExpandido,
  type Settlement,
  type SettlementItem,
} from '@/services/settlements'

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function hoje(): string {
  return new Date().toISOString().slice(0, 10)
}
function diasAtras(n: number): string {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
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
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Inbox className="w-10 h-10 text-muted-foreground/40 mb-3" />
      <p className="text-sm font-medium">{titulo}</p>
      <p className="text-xs text-muted-foreground mt-1 max-w-md">{descricao}</p>
      {onLimpar && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onLimpar}>
          <FilterX className="w-3.5 h-3.5 mr-1" /> Limpar filtros
        </Button>
      )}
    </div>
  )
}

const STATUS_CLASS: Record<string, string> = {
  Reconciliado: 'bg-foreground text-background',
  Executado: 'bg-muted text-foreground',
  Aprovado: 'bg-muted text-foreground',
  Rascunho: 'bg-background text-muted-foreground border border-border',
  Cancelado: 'bg-background text-muted-foreground border border-border line-through',
}

export default function Pagamentos() {
  const { toast } = useToast()

  const [de, setDe] = useState(diasAtras(60))
  const [ate, setAte] = useState(hoje())
  const [statusFiltro, setStatusFiltro] = useState('')
  const [filialFiltro, setFilialFiltro] = useState('')
  const [busca, setBusca] = useState('')

  const [filiais, setFiliais] = useState<BranchOption[]>([])
  const [records, setRecords] = useState<Settlement[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [pagina, setPagina] = useState(1)
  const [loading, setLoading] = useState(true)

  const [aberto, setAberto] = useState<Settlement | null>(null)
  const [itens, setItens] = useState<SettlementItem[]>([])
  const [loadingItens, setLoadingItens] = useState(false)
  const [candidatos, setCandidatos] = useState<
    Array<{ id: string; data: string; valor: number; tipo: string; descricao: string }>
  >([])
  const [movEscolhido, setMovEscolhido] = useState('')
  const [conciliando, setConciliando] = useState(false)

  const PER_PAGE = 50

  useEffect(() => {
    fetchActiveBranches()
      .then((b) => setFiliais(b || []))
      .catch(() => setFiliais([]))
  }, [])

  const carregar = useCallback(
    async (p = 1) => {
      setLoading(true)
      try {
        const { records: r, totalItems: t } = await listSettlements({
          page: p,
          perPage: PER_PAGE,
          de,
          ate,
          status: statusFiltro,
          filial: filialFiltro,
        })
        setRecords(r)
        setTotalItems(t)
        setPagina(p)
      } finally {
        setLoading(false)
      }
    },
    [de, ate, statusFiltro, filialFiltro],
  )

  useEffect(() => {
    void carregar(1)
  }, [carregar])

  const resumo = useMemo(() => totais(records), [records])

  /** Busca local por favorecido/referência/liquidação — não gasta request. */
  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return records
    return records.filter((r) => {
      const alvo = [
        nomeExpandido(r, 'favorecido'),
        r.referencia,
        r.liquidacao_id,
        nomeExpandido(r, 'filial'),
      ]
        .join(' ')
        .toLowerCase()
      return alvo.includes(q)
    })
  }, [records, busca])

  const abrir = useCallback(async (r: Settlement) => {
    setAberto(r)
    setItens([])
    setCandidatos([])
    setMovEscolhido('')
    setLoadingItens(true)
    try {
      const its = await listItems(r.id)
      setItens(its)
      // Candidatos: mesma conta, mesmo valor, ±5 dias — a sugestão do extrato.
      if (r.status !== 'Reconciliado') {
        const cands = await movimentosCandidatos(
          r.conta_pagamento,
          r.valor_pago || r.valor_liquido,
          r.data_pagamento || r.data_compensacao,
        )
        setCandidatos(cands)
        if (cands.length === 1) setMovEscolhido(cands[0].id)
      }
    } finally {
      setLoadingItens(false)
    }
  }, [])

  const conciliar = useCallback(async () => {
    if (!aberto || !movEscolhido) return
    setConciliando(true)
    try {
      const res = await conciliarBatch(aberto.id, movEscolhido)
      if (!res.ok) {
        toast({ title: 'Não conciliou', description: res.message, variant: 'destructive' })
        return
      }
      toast({
        title: 'Pagamento conciliado',
        description: `${res.lancamentos?.length ?? 0} título(s) quitados por este movimento.`,
      })
      setAberto(null)
      void carregar(pagina)
    } finally {
      setConciliando(false)
    }
  }, [aberto, movEscolhido, carregar, pagina, toast])

  const baixarCsv = useCallback(() => {
    const csv = exportCsv(visiveis)
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `pagamentos-${de}-a-${ate}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }, [visiveis, de, ate])

  const totalPaginas = Math.max(1, Math.ceil(totalItems / PER_PAGE))

  return (
    <div className="grafite-flat space-y-4">
      {/* Cabeçalho + controles numa linha só */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold tracking-tight mr-2">Pagamentos</h1>

        <Input
          type="date"
          value={de}
          onChange={(e) => setDe(e.target.value)}
          className="h-8 w-[132px] text-xs"
          aria-label="De"
        />
        <span className="text-xs text-muted-foreground">a</span>
        <Input
          type="date"
          value={ate}
          onChange={(e) => setAte(e.target.value)}
          className="h-8 w-[132px] text-xs"
          aria-label="Até"
        />

        <Select
          value={statusFiltro || 'todos'}
          onValueChange={(v) => setStatusFiltro(v === 'todos' ? '' : v)}
        >
          <SelectTrigger className="h-8 w-[150px] text-xs">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os status</SelectItem>
            <SelectItem value="Reconciliado">Reconciliado</SelectItem>
            <SelectItem value="Executado">Executado</SelectItem>
            <SelectItem value="Rascunho">Rascunho</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={filialFiltro || 'todas'}
          onValueChange={(v) => setFilialFiltro(v === 'todas' ? '' : v)}
        >
          <SelectTrigger className="h-8 w-[150px] text-xs">
            <SelectValue placeholder="Filial" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as filiais</SelectItem>
            {filiais.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex-1" />

        <Input
          placeholder="Buscar favorecido ou referência"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="h-8 w-[220px] text-xs"
          aria-label="Buscar"
        />

        <Button
          variant="outline"
          size="sm"
          onClick={() => void carregar(1)}
          disabled={loading}
          className="h-8 w-8 p-0"
          title="Recarregar"
          aria-label="Recarregar"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={baixarCsv}
          disabled={visiveis.length === 0}
          className="h-8 w-8 p-0"
          title="Exportar CSV"
          aria-label="Exportar CSV"
        >
          <Download className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Cards */}
      <div className="grid gap-3 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Pagamentos no recorte
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-semibold">{resumo.pagamentos}</div>
            <p className="text-[10.5px] text-muted-foreground">{totalItems} no total do filtro</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Valor pago
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-semibold">{fmtBRL(resumo.pago)}</div>
            <p className="text-[10.5px] text-muted-foreground">soma desta página</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Títulos quitados
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-semibold">{resumo.titulos}</div>
            <p className="text-[10.5px] text-muted-foreground">obrigações agrupadas</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground">
              Sem conciliar
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-semibold">{resumo.semConciliar}</div>
            <p className="text-[10.5px] text-muted-foreground">no extrato bancário</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabela */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4 space-y-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : visiveis.length === 0 ? (
            <EmptyState
              titulo="Nenhum pagamento neste recorte"
              descricao="Ajuste o período ou limpe os filtros. Lista vazia não significa R$ 0,00 — significa que a consulta não achou registro."
              onLimpar={() => {
                setDe(diasAtras(60))
                setAte(hoje())
                setStatusFiltro('')
                setFilialFiltro('')
                setBusca('')
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="grafite-table w-full table-fixed text-left border-collapse">
                <thead className="bg-foreground">
                  <tr>
                    <th className="w-[10%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Data
                    </th>
                    <th className="w-[26%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Favorecido
                    </th>
                    <th className="w-[14%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Filial
                    </th>
                    <th className="w-[16%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Conta
                    </th>
                    <th className="w-[7%] px-2 py-1.5 text-right text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Tít.
                    </th>
                    <th className="w-[13%] px-2 py-1.5 text-right text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Valor pago
                    </th>
                    <th className="w-[11%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                      Status
                    </th>
                    <th className="w-[3%] px-2 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((r) => (
                    <tr
                      key={r.id}
                      className="cursor-pointer hover:bg-[var(--table-row-selected-bg)]"
                      onClick={() => void abrir(r)}
                    >
                      <td className="px-2 text-xs whitespace-nowrap">
                        {r.data_pagamento || r.data_compensacao || '—'}
                      </td>
                      <td className="px-2 text-xs">
                        <span
                          className="block w-full truncate"
                          title={nomeExpandido(r, 'favorecido')}
                        >
                          {nomeExpandido(r, 'favorecido') || (
                            <span className="text-muted-foreground">sem favorecido</span>
                          )}
                        </span>
                      </td>
                      <td className="px-2 text-xs">
                        <span className="block w-full truncate" title={nomeExpandido(r, 'filial')}>
                          {nomeExpandido(r, 'filial') || '—'}
                        </span>
                      </td>
                      <td className="px-2 text-xs">
                        <span
                          className="block w-full truncate"
                          title={nomeExpandido(r, 'conta_pagamento')}
                        >
                          {nomeExpandido(r, 'conta_pagamento') || '—'}
                        </span>
                      </td>
                      <td className="px-2 text-xs text-right tabular-nums">{r.qtd_titulos}</td>
                      <td className="px-2 text-xs text-right tabular-nums whitespace-nowrap">
                        {fmtBRL(r.valor_pago || r.valor_liquido)}
                      </td>
                      <td className="px-2">
                        <Badge
                          className={`text-[10px] px-1.5 py-0 rounded-sm ${
                            STATUS_CLASS[r.status] || 'bg-muted text-foreground'
                          }`}
                        >
                          {r.status || '—'}
                        </Badge>
                      </td>
                      <td className="px-2 text-center">
                        <ChevronRight className="w-3.5 h-3.5 text-muted-foreground inline" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Paginação */}
      {totalPaginas > 1 && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            Página {pagina} de {totalPaginas}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pagina <= 1 || loading}
              onClick={() => void carregar(pagina - 1)}
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pagina >= totalPaginas || loading}
              onClick={() => void carregar(pagina + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}

      {/* Painel do pagamento */}
      <Sheet open={!!aberto} onOpenChange={(o) => !o && setAberto(null)}>
        <SheetContent className="w-full sm:max-w-[560px] overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="text-base flex items-center gap-2">
              <Wallet className="w-4 h-4" />
              {fmtBRL(aberto?.valor_pago || aberto?.valor_liquido || 0)}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {aberto?.data_pagamento || aberto?.data_compensacao} ·{' '}
              {aberto ? nomeExpandido(aberto, 'favorecido') || 'sem favorecido' : ''} ·{' '}
              {aberto?.qtd_titulos} título(s)
            </SheetDescription>
          </SheetHeader>

          <div className="mt-4 space-y-4">
            {/* Resumo */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-sm border border-border p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Conta</p>
                <p
                  className="truncate"
                  title={aberto ? nomeExpandido(aberto, 'conta_pagamento') : ''}
                >
                  {aberto ? nomeExpandido(aberto, 'conta_pagamento') || '—' : ''}
                </p>
              </div>
              <div className="rounded-sm border border-border p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Status</p>
                <p>{aberto?.status || '—'}</p>
              </div>
              <div className="rounded-sm border border-border p-2 col-span-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                  Liquidação
                </p>
                <p className="font-mono text-[11px] truncate">{aberto?.liquidacao_id || '—'}</p>
              </div>
            </div>

            {/* Títulos */}
            <div>
              <p className="text-xs font-medium mb-2">Títulos quitados por este pagamento</p>
              {loadingItens ? (
                <div className="space-y-1.5">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-7 w-full" />
                  ))}
                </div>
              ) : itens.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhum título vinculado a este pagamento.
                </p>
              ) : (
                <table className="grafite-table w-full table-fixed text-left border-collapse">
                  <thead className="bg-foreground">
                    <tr>
                      <th className="w-[64%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                        Título
                      </th>
                      <th className="w-[18%] px-2 py-1.5 text-right text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                        Valor
                      </th>
                      <th className="w-[18%] px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background">
                        Extrato
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((it) => (
                      <tr key={it.id}>
                        <td className="px-2 text-xs">
                          <span
                            className="block w-full truncate"
                            title={it.observacao || it.lancamento}
                          >
                            {it.observacao || it.lancamento}
                          </span>
                        </td>
                        <td className="px-2 text-xs text-right tabular-nums whitespace-nowrap">
                          {fmtBRL(it.valor_bruto)}
                        </td>
                        <td className="px-2 text-xs">
                          {/* Leitura do TÍTULO real, não da cópia do backfill:
                              o item guarda o estado de quando foi criado, e um
                              pagamento pode ter sido conciliado depois. */}
                          {it.conciliado ||
                          (it.expand?.lancamento as { conciliado?: boolean } | undefined)
                            ?.conciliado ? (
                            <span className="inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> sim
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <AlertCircle className="w-3 h-3" /> não
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Conciliação */}
            {aberto?.status === 'Reconciliado' ? (
              <div className="rounded-sm border border-border p-3">
                <p className="text-xs flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Este pagamento já está conciliado no extrato.
                </p>
              </div>
            ) : (
              <div className="rounded-sm border border-border p-3 space-y-2">
                <p className="text-xs font-medium flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" /> Conciliar no extrato
                </p>
                {candidatos.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    Nenhum movimento de {fmtBRL(aberto?.valor_pago || 0)} na conta desta data
                    (janela de ±5 dias). Sem o movimento do banco, não há o que conciliar.
                  </p>
                ) : (
                  <>
                    <p className="text-[11px] text-muted-foreground">
                      {candidatos.length} movimento(s) com o mesmo valor nesta conta:
                    </p>
                    <Select value={movEscolhido} onValueChange={setMovEscolhido}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Escolha o movimento do extrato" />
                      </SelectTrigger>
                      <SelectContent>
                        {candidatos.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.data} · {c.tipo} · {fmtBRL(c.valor)} · {c.descricao.slice(0, 28)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={!movEscolhido || conciliando}
                      onClick={() => void conciliar()}
                    >
                      {conciliando ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5 mr-1" />
                      )}
                      Conciliar os {aberto?.qtd_titulos} títulos deste pagamento
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
