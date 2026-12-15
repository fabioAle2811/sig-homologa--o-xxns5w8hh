import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Link2, RefreshCw, Unlink, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/components/ui/use-toast'
import {
  listRecebiveis,
  listVendasSemRecebivel,
  resumoPorDia,
  contadoresMatch,
  desmarcarMatch,
  matchManual,
  type RecebivelMatch,
  type ResumoDia,
  type VendaParaConciliar,
} from '@/services/conciliacaoVendas'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'

function fmtBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function fmtData(iso: string): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return d ? `${d}/${m}` : iso
}

const METODO_LABEL: Record<string, string> = {
  cupom: 'Cupom',
  nsu: 'NSU',
  valor_hora: 'Valor',
  manual: 'Manual',
}

export default function ConciliacaoVendas() {
  const [filial, setFilial] = useState<string>('')
  const [filiaisList, setFiliaisList] = useState<FilialListItem[]>([])
  const [filiaisLoading, setFiliaisLoading] = useState(false)
  const [filiaisMap, setFiliaisMap] = useState<Record<string, string>>({})
  const [dataDe, setDataDe] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() - 7)
    return d.toISOString().slice(0, 10)
  })
  const [dataAte, setDataAte] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [estado, setEstado] = useState<'todos' | 'com' | 'sem' | 'ifood'>('todos')
  const [page, setPage] = useState(1)
  const [records, setRecords] = useState<RecebivelMatch[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [resumo, setResumo] = useState<ResumoDia[]>([])
  const [contadores, setContadores] = useState({ com: 0, sem: 0, ifood: 0 })
  const [loading, setLoading] = useState(true)
  const perPage = 50

  useEffect(() => {
    const carregarFiliais = async () => {
      setFiliaisLoading(true)
      try {
        const lista = await fetchFiliais()
        setFiliaisList(lista)
        const map: Record<string, string> = {}
        for (const f of lista) {
          if (f.id && f.nome) {
            map[f.id] = f.nome
          }
        }
        setFiliaisMap(map)
      } catch (err) {
        console.error('[conciliacao-vendas] erro ao carregar filiais:', err)
        toast({
          title: 'Não foi possível carregar as filiais.',
          variant: 'destructive',
        })
      } finally {
        setFiliaisLoading(false)
      }
    }
    carregarFiliais()
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    const filters = {
      filial: filial || undefined,
      dataDe: dataDe || undefined,
      dataAte: dataAte || undefined,
      matchEstado: estado === 'todos' ? undefined : estado,
      page,
      perPage,
    }
    const [list, res, cont] = await Promise.all([
      listRecebiveis(filters),
      resumoPorDia({ filial: filters.filial, dataDe: filters.dataDe, dataAte: filters.dataAte }),
      contadoresMatch({ filial: filters.filial, dataDe: filters.dataDe, dataAte: filters.dataAte }),
    ])
    setRecords(list.records)
    setTotalItems(list.totalItems)
    setTotalPages(list.totalPages)
    setResumo(res)
    setContadores(cont)
    setLoading(false)
  }, [filial, dataDe, dataAte, estado, page])

  useEffect(() => {
    load()
  }, [load])

  const resumoTotal = useMemo(() => {
    const bruto = resumo.reduce((s, r) => s + r.adquirente_bruto, 0)
    const liq = resumo.reduce((s, r) => s + r.adquirente_liquido, 0)
    return { bruto, liq }
  }, [resumo])

  // ---- Modo interativo F360: duas listas lado a lado com seleção ----
  const [vendasPainel, setVendasPainel] = useState<VendaParaConciliar[]>([])
  const [selVendas, setSelVendas] = useState<Set<string>>(new Set())
  const [selRecebiveis, setSelRecebiveis] = useState<Set<string>>(new Set())
  const [conciliando, setConciliando] = useState(false)

  const loadVendasPainel = useCallback(async () => {
    const v = await listVendasSemRecebivel({
      filial: filial || undefined,
      dataDe: dataDe || undefined,
      dataAte: dataAte || undefined,
    })
    setVendasPainel(v)
  }, [filial, dataDe, dataAte])

  useEffect(() => {
    loadVendasPainel()
  }, [loadVendasPainel])

  const toggleSelVenda = (id: string) =>
    setSelVendas((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const toggleSelRecebivel = (id: string) =>
    setSelRecebiveis((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const somaVendasSel = useMemo(
    () =>
      Math.round(
        vendasPainel.filter((v) => selVendas.has(v.id)).reduce((s, v) => s + v.valor, 0) * 100,
      ) / 100,
    [vendasPainel, selVendas],
  )
  const somaRecebiveisSel = useMemo(
    () =>
      Math.round(
        records.filter((r) => selRecebiveis.has(r.id)).reduce((s, r) => s + r.valor_bruto, 0) * 100,
      ) / 100,
    [records, selRecebiveis],
  )

  const handleConciliarManual = async () => {
    if (selVendas.size === 0 || selRecebiveis.size === 0) return
    setConciliando(true)
    const recsSel = records.filter((r) => selRecebiveis.has(r.id))
    const vendasSel = vendasPainel.filter((v) => selVendas.has(v.id))
    // casamento guloso 1:1: cada recebível casa com a venda de valor mais próximo
    // (com as somas iguais dos dois lados, o guloso por proximidade fecha 1:1)
    let ok = 0
    let erro = 0
    const paresRV: Array<{ rec: RecebivelMatch; venda: VendaParaConciliar }> = []
    const vendasRestantes2 = [...vendasSel]
    for (const r of recsSel) {
      let melhorIdx = -1
      let melhorDif = Infinity
      for (let i = 0; i < vendasRestantes2.length; i++) {
        const dif = Math.abs(vendasRestantes2[i].valor - r.valor_bruto)
        if (dif < melhorDif) {
          melhorDif = dif
          melhorIdx = i
        }
      }
      if (melhorIdx >= 0) {
        paresRV.push({ rec: r, venda: vendasRestantes2[melhorIdx] })
        vendasRestantes2.splice(melhorIdx, 1)
      }
    }
    for (const p of paresRV) {
      try {
        await matchManual(p.rec.id, p.venda.id)
        ok++
      } catch {
        erro++
      }
    }
    setConciliando(false)
    if (ok > 0) {
      toast({
        title: `${ok} recebível(is) casado(s) manualmente`,
        description: erro > 0 ? `${erro} falharam.` : undefined,
      })
      setSelVendas(new Set())
      setSelRecebiveis(new Set())
      load()
      loadVendasPainel()
    } else {
      toast({ title: 'Nenhum casamento realizado', variant: 'destructive' })
    }
  }

  const handleDesmarcar = async (r: RecebivelMatch) => {
    try {
      await desmarcarMatch(r.id)
      toast({
        title: 'Match desfeito',
        description: `${r.adquirente} ${fmtBRL(r.valor_liquido)} voltou pra fila.`,
      })
      load()
    } catch (err) {
      toast({ title: 'Erro ao desmarcar', variant: 'destructive' })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Conciliação de Vendas</h1>
        <p className="text-sm text-muted-foreground">
          Recebíveis (F360) × Vendas (Mogo). Match por cupom PDV → NSU → valor+modalidade.
        </p>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={filial}
          disabled={filiaisLoading}
          onChange={(e) => {
            setFilial(e.target.value)
            setPage(1)
          }}
        >
          <option value="">Todas as filiais</option>
          {filiaisList.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nome}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <CalendarDays className="w-4 h-4 text-muted-foreground" />
          <Input
            type="date"
            className="w-40 h-9"
            value={dataDe}
            onChange={(e) => {
              setDataDe(e.target.value)
              setPage(1)
            }}
          />
          <span className="text-muted-foreground text-sm">até</span>
          <Input
            type="date"
            className="w-40 h-9"
            value={dataAte}
            onChange={(e) => {
              setDataAte(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <div className="flex items-center gap-1">
          {(['todos', 'com', 'sem', 'ifood'] as const).map((e) => (
            <Button
              key={e}
              variant={estado === e ? 'default' : 'outline'}
              size="sm"
              onClick={() => {
                setEstado(e)
                setPage(1)
              }}
            >
              {e === 'todos' && 'Todos'}
              {e === 'com' && `Casados (${contadores.com})`}
              {e === 'sem' && `Sem match (${contadores.sem})`}
              {e === 'ifood' && `iFood agg. (${contadores.ifood})`}
            </Button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          Atualizar
        </Button>
      </div>

      {/* Resumo do período */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Recebível bruto (7d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold">{fmtBRL(resumoTotal.bruto)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Recebível líquido
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold">{fmtBRL(resumoTotal.liq)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Casados por regra
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold text-green-700">{contadores.com}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Sem match (fila)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold text-amber-600">
              {contadores.sem}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                + {contadores.ifood} iFood agg.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Calendário Adquirente × Pendente por dia */}
      {resumo.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Por dia de venda</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dia</TableHead>
                  <TableHead className="text-right">Bruto</TableHead>
                  <TableHead className="text-right">Líquido</TableHead>
                  <TableHead className="text-right">Sem match</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resumo.map((r) => (
                  <TableRow key={r.data}>
                    <TableCell className="font-medium">{fmtData(r.data)}</TableCell>
                    <TableCell className="text-right">{fmtBRL(r.adquirente_bruto)}</TableCell>
                    <TableCell className="text-right">{fmtBRL(r.adquirente_liquido)}</TableCell>
                    <TableCell className="text-right">
                      {r.pendente > 0 ? (
                        <Badge variant="destructive">{r.pendente}</Badge>
                      ) : (
                        <span className="text-green-600">✓</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Modo interativo F360: Vendas × Adquirentes lado a lado */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            Conciliar manualmente{' '}
            <span className="text-muted-foreground font-normal">
              — selecione vendas de um lado, recebíveis do outro (somas devem bater)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Esquerda: vendas de cartão sem recebível */}
            <div className="rounded-lg border">
              <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/40">
                <span className="text-xs font-semibold">Movimentos de Vendas</span>
                <span className="text-xs text-muted-foreground">
                  {vendasPainel.length} · {fmtBRL(vendasPainel.reduce((s, v) => s + v.valor, 0))}
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y">
                {vendasPainel.map((v) => (
                  <label
                    key={v.id}
                    className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-muted/40"
                  >
                    <input
                      type="checkbox"
                      className="accent-[#C2410C]"
                      checked={selVendas.has(v.id)}
                      onChange={() => toggleSelVenda(v.id)}
                    />
                    <span className="font-mono">{v.numero_pedido || '—'}</span>
                    <span className="flex-1 truncate">
                      {v.modalidade}
                      {v.cliente ? ` · ${v.cliente}` : ''}
                      {v.hora ? ` · ${v.hora}` : ''}
                    </span>
                    <span className="font-semibold whitespace-nowrap">{fmtBRL(v.valor)}</span>
                  </label>
                ))}
                {vendasPainel.length === 0 && (
                  <div className="px-3 py-6 text-center text-muted-foreground text-xs">
                    Todas as vendas de cartão do período têm recebível.
                  </div>
                )}
              </div>
            </div>
            {/* Direita: recebíveis sem match */}
            <div className="rounded-lg border">
              <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/40">
                <span className="text-xs font-semibold">Movimento das Adquirentes</span>
                <span className="text-xs text-muted-foreground">
                  {
                    records.filter((r) => !r.match_venda_id && r.adquirente !== 'IFood - API')
                      .length
                  }{' '}
                  pendentes
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y">
                {records
                  .filter((r) => !r.match_venda_id && r.adquirente !== 'IFood - API')
                  .map((r) => (
                    <label
                      key={r.id}
                      className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        className="accent-[#C2410C]"
                        checked={selRecebiveis.has(r.id)}
                        onChange={() => toggleSelRecebivel(r.id)}
                      />
                      <span className="font-mono">{r.numero_pedido_pdv || r.nsu || '—'}</span>
                      <span className="flex-1 truncate">
                        {r.adquirente} · {r.modalidade} · {fmtData(r.data_venda)}
                      </span>
                      <span className="font-semibold whitespace-nowrap">
                        {fmtBRL(r.valor_bruto)}
                      </span>
                    </label>
                  ))}
                {records.filter((r) => !r.match_venda_id && r.adquirente !== 'IFood - API')
                  .length === 0 && (
                  <div className="px-3 py-6 text-center text-muted-foreground text-xs">
                    Nenhum recebível pendente no filtro.
                  </div>
                )}
              </div>
            </div>
          </div>
          {/* Barra de ação com somas */}
          <div className="flex items-center justify-between mt-3 pt-2 border-t">
            <span className="text-xs text-muted-foreground">
              Soma vendas: <strong>{fmtBRL(somaVendasSel)}</strong>
            </span>
            <Button
              size="sm"
              disabled={
                conciliando ||
                selVendas.size === 0 ||
                selRecebiveis.size === 0 ||
                Math.abs(somaVendasSel - somaRecebiveisSel) > 0.005
              }
              onClick={handleConciliarManual}
            >
              {conciliando ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              Conciliar selecionados
            </Button>
            <span className="text-xs text-muted-foreground">
              Soma adquirente: <strong>{fmtBRL(somaRecebiveisSel)}</strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Tabela de recebíveis */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            Recebíveis{' '}
            <span className="text-muted-foreground font-normal">({totalItems} no filtro)</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dia venda</TableHead>
                <TableHead>Adquirente</TableHead>
                <TableHead>Modalidade</TableHead>
                <TableHead>Cupom/NSU</TableHead>
                <TableHead className="text-right">Bruto</TableHead>
                <TableHead className="text-right">Taxa</TableHead>
                <TableHead className="text-right">Líquido</TableHead>
                <TableHead>Vencimento</TableHead>
                <TableHead>Match</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{fmtData(r.data_venda)}</TableCell>
                  <TableCell>
                    <div className="text-sm font-medium">{r.adquirente || '—'}</div>
                    <div className="text-xs text-muted-foreground">{r.bandeira || ''}</div>
                  </TableCell>
                  <TableCell className="text-sm">{r.modalidade || '—'}</TableCell>
                  <TableCell>
                    <div className="text-sm">{r.numero_pedido_pdv || '—'}</div>
                    <div className="text-xs text-muted-foreground">{r.nsu || ''}</div>
                  </TableCell>
                  <TableCell className="text-right">{fmtBRL(r.valor_bruto)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {r.taxa > 0 ? fmtBRL(r.taxa) : '—'}
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    {fmtBRL(r.valor_liquido)}
                  </TableCell>
                  <TableCell className="text-sm">{fmtData(r.vencimento)}</TableCell>
                  <TableCell>
                    {r.venda ? (
                      <div>
                        <Badge variant="outline" className="text-green-700 border-green-300">
                          {METODO_LABEL[r.match_metodo] || r.match_metodo}
                        </Badge>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {r.venda.numero_pedido || '—'} · {r.venda.canal} · {fmtBRL(r.venda.valor)}
                          {r.venda.desconto > 0 && ` · desc ${fmtBRL(r.venda.desconto)}`}
                        </div>
                      </div>
                    ) : r.adquirente === 'IFood - API' ? (
                      <Badge variant="secondary">Consolidador</Badge>
                    ) : (
                      <Badge variant="destructive">sem match</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {r.venda && (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Desfazer match"
                        onClick={() => handleDesmarcar(r)}
                      >
                        <Unlink className="w-4 h-4 text-muted-foreground" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {records.length === 0 && !loading && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                    Nenhum recebível no filtro.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-3">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                Anterior
              </Button>
              <span className="text-sm text-muted-foreground">
                Página {page} de {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                Próxima
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
