import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Filter,
  Loader2,
  Pizza,
  UtensilsCrossed,
  Users,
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import {
  fetchRelatorioItens,
  type ItemVendidoRow,
  type SaboresRow,
  type CombinacaoRow,
  type AgrupadoRow,
} from '@/services/relatorio-itens'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'
import { toast } from '@/components/ui/use-toast'

type SortField = 'nome' | 'qtde' | 'valorTotal' | 'valorMedio' | 'custo' | 'cmv'
type SortDirection = 'asc' | 'desc'
const STORAGE_KEY_SORT = 'itens-vendidos-sort'

const GRUPOS = [
  'Todos',
  'PIZZAS',
  'BEBIDAS',
  'BEBIDAS ALCOÓLICAS',
  'PRATOS',
  'SOBREMESAS',
  'ENTRADAS',
  'ENTRADAS & SALADAS',
  'ACOMPANHAMENTOS',
  'IFOOD',
]

function brl(n: number): string {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function hojeISO(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function primeiroDiaMesISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

interface Props {
  embedded?: boolean
}

export default function ItensVendidos({ embedded = false }: Props) {
  const [dataDe, setDataDe] = useState(primeiroDiaMesISO())
  const [dataAte, setDataAte] = useState(hojeISO())
  const [filial, setFilial] = useState('Todas')
  const [filiaisList, setFiliaisList] = useState<FilialListItem[]>([])
  const [filiaisLoading, setFiliaisLoading] = useState(false)
  const [grupo, setGrupo] = useState('Todos')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchRelatorioItens>> | null>(null)

  useEffect(() => {
    const carregarFiliais = async () => {
      setFiliaisLoading(true)
      try {
        const lista = await fetchFiliais()
        setFiliaisList(lista)
      } catch (err) {
        console.error('[itens-vendidos] erro ao carregar filiais:', err)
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

  const [sortField, setSortField] = useState<SortField | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SORT)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (
          parsed &&
          (parsed.field === 'nome' ||
            parsed.field === 'qtde' ||
            parsed.field === 'valorTotal' ||
            parsed.field === 'valorMedio' ||
            parsed.field === 'custo' ||
            parsed.field === 'cmv')
        ) {
          return parsed.field as SortField
        }
      }
    } catch (e) {
      console.error('Erro ao ler ordenação do localStorage', e)
    }
    return null
  })

  const [sortDirection, setSortDirection] = useState<SortDirection | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SORT)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed && (parsed.direction === 'asc' || parsed.direction === 'desc')) {
          return parsed.direction as SortDirection
        }
      }
    } catch (e) {
      console.error('Erro ao ler ordenação do localStorage', e)
    }
    return null
  })

  useEffect(() => {
    try {
      if (sortField && sortDirection) {
        localStorage.setItem(
          STORAGE_KEY_SORT,
          JSON.stringify({ field: sortField, direction: sortDirection }),
        )
      } else {
        localStorage.removeItem(STORAGE_KEY_SORT)
      }
    } catch (e) {
      console.error('Erro ao salvar ordenação no localStorage', e)
    }
  }, [sortField, sortDirection])

  const handleSort = (field: SortField) => {
    if (sortField !== field) {
      setSortField(field)
      // Nome: 1º clique A→Z (pedido do dono); numéricas mantêm 1º clique decrescente.
      setSortDirection(field === 'nome' ? 'asc' : 'desc')
    } else if (sortDirection === 'desc') {
      setSortDirection('asc')
    } else {
      setSortField(null)
      setSortDirection(null)
    }
  }

  const renderSortCaret = (field: SortField) => {
    /* As SETAS tambem tinham cor propria (`text-muted-foreground` no inativo,
       `text-primary` no ativo). Sobre o thead de TINTA as duas desapareciam:
       o `text-primary` e a propria tinta, e o muted e um cinza que some no
       fundo escuro. Agora herdam do th (Papel) e a diferenca entre ativo e
       inativo e so de OPACIDADE. */
    if (sortField !== field || !sortDirection) {
      return <ArrowUpDown className="w-3.5 h-3.5 ml-1 opacity-40 transition-opacity" aria-hidden />
    }
    return sortDirection === 'asc' ? (
      <ChevronUp className="w-3.5 h-3.5 ml-1" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 ml-1" />
    )
  }

  const renderSortableHeader = (
    field: SortField,
    label: string,
    tooltip?: string,
    align: 'left' | 'right' = 'right',
    headClassName?: string,
  ) => {
    const isActive = sortField === field
    const ariaSortVal = !isActive ? 'none' : sortDirection === 'asc' ? 'ascending' : 'descending'

    return (
      <TableHead
        className={`${align === 'right' ? 'text-right' : ''} ${headClassName ?? ''}`.trim()}
        aria-sort={ariaSortVal}
      >
        <button
          type="button"
          onClick={() => handleSort(field)}
          aria-label={`Ordenar por ${label}`}
          title={tooltip}
          /* SEM cor propria: quem manda no cabecalho e o `.grafite-head`
             (tinta + Papel). Antes o inativo saia `text-muted-foreground` e o
             ativo `text-foreground` — os dois ESCUROS sobre o thead de tinta
             (queixa do Fabio, 21/11). A unica diferenca entre ativo e inativo
             passa a ser o PESO, nao a cor. */
          /* SEM `min-h-[36px]`: esse minimo, somado ao py do `.grafite-head`,
             dava **52px** de cabecalho (o padrao do sistema e 30–32px). O
             alvo de toque fica garantido pela linha inteira do th, que ja e
             clicavel; o botao nao precisa ditar altura. */
          className={`inline-flex items-center whitespace-nowrap group transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-sm px-0.5 ${
            align === 'right' ? 'justify-end ml-auto' : 'justify-start'
          } ${isActive ? 'font-semibold' : 'font-normal'}`}
        >
          <span>{label}</span>
          {renderSortCaret(field)}
        </button>
      </TableHead>
    )
  }

  const carregar = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetchRelatorioItens({ data_de: dataDe, data_ate: dataAte, filial, grupo })
      setData(res)
    } catch (err: unknown) {
      setError(getErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const agrupadosOrdenados = useMemo(() => {
    const list = data?.agrupados ?? []
    if (!sortField || !sortDirection) return list

    return [...list].sort((a, b) => {
      if (sortField === 'nome') {
        const cmp = a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })
        return sortDirection === 'asc' ? cmp : -cmp
      }
      const getVal = (r: AgrupadoRow): number | null | undefined => {
        if (sortField === 'qtde') return r.qtde
        if (sortField === 'valorTotal') return r.valorTotal
        if (sortField === 'valorMedio') {
          return r.qtde > 0 ? r.valorTotal / r.qtde : null
        }
        if (sortField === 'custo') return r.custo ?? null
        if (sortField === 'cmv') {
          return r.custo != null && r.qtde > 0 ? r.custo / (r.valorTotal / r.qtde) : null
        }
        return null
      }
      const va = getVal(a)
      const vb = getVal(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      return sortDirection === 'asc' ? va - vb : vb - va
    })
  }, [data, sortField, sortDirection])

  const itensOrdenados = useMemo(() => {
    const list = data?.itens ?? []
    if (!sortField || !sortDirection) return list

    return [...list].sort((a, b) => {
      if (sortField === 'nome') {
        const cmp = a.produto.localeCompare(b.produto, 'pt-BR', { sensitivity: 'base' })
        return sortDirection === 'asc' ? cmp : -cmp
      }
      const va = a[sortField]
      const vb = b[sortField]
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      return sortDirection === 'asc' ? va - vb : vb - va
    })
  }, [data, sortField, sortDirection])

  const saboresOrdenados = useMemo(() => {
    const list = data?.sabores ?? []
    if (sortField === 'nome' && sortDirection) {
      return [...list].sort((a, b) => {
        const cmp = a.sabor.localeCompare(b.sabor, 'pt-BR', { sensitivity: 'base' })
        return sortDirection === 'asc' ? cmp : -cmp
      })
    }
    return list
  }, [data, sortField, sortDirection])
  const combinacoesOrdenadas = useMemo(() => {
    const list = data?.combinacoes ?? []
    if (sortField === 'nome' && sortDirection) {
      return [...list].sort((a, b) => {
        const cmp = a.combinacao.localeCompare(b.combinacao, 'pt-BR', { sensitivity: 'base' })
        return sortDirection === 'asc' ? cmp : -cmp
      })
    }
    return list
  }, [data, sortField, sortDirection])

  // Mapa id→nome das filiais para resolver a coluna "Filial" da tabela
  // (o relatório traz o id cru da relação; exibimos o nome — v0.0.print Filial).
  const nomesFiliais = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of filiaisList) map.set(f.id, f.nome)
    return map
  }, [filiaisList])

  // Sem filial vinculada (caso agregado) => "Todas"; id conhecido => nome;
  // id inexistente na coleção => mostra o próprio id como fallback.
  const nomeFilial = (filialId: string | undefined): string => {
    if (!filialId) return 'Todas'
    return nomesFiliais.get(filialId) ?? filialId
  }

  const header = (
    <div className="flex flex-col gap-1">
      <h1 className="text-2xl font-bold tracking-tight">Itens Vendidos</h1>
      <p className="text-sm text-muted-foreground">
        Espelho do relatório de itens do Mogo — sabores combinados por fração.
      </p>
    </div>
  )

  const filtros = (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground">Filial</label>
        <Select value={filial} onValueChange={setFilial} disabled={filiaisLoading}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Filial" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Todas">Todas</SelectItem>
            {filiaisList.map((f) => (
              <SelectItem key={f.id} value={f.nome}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground">De</label>
        <Input
          type="date"
          value={dataDe}
          onChange={(e) => setDataDe(e.target.value)}
          className="w-[150px]"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground">Até</label>
        <Input
          type="date"
          value={dataAte}
          onChange={(e) => setDataAte(e.target.value)}
          className="w-[150px]"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-muted-foreground">Grupo</label>
        <Select value={grupo} onValueChange={setGrupo}>
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="Grupo" />
          </SelectTrigger>
          <SelectContent>
            {GRUPOS.map((g) => (
              <SelectItem key={g} value={g}>
                {g}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button
        onClick={carregar}
        disabled={loading}
        className="bg-foreground text-background hover:bg-foreground/90"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Filter className="w-4 h-4" />}
        Gerar relatório
      </Button>
    </div>
  )

  // Mesmo padrão visual do bloco de filtros de Vendas (painel branco com borda e sombra)
  const filtrosBox = (
    <div className="bg-white dark:bg-stone-900 rounded-lg border border-stone-200/80 shadow-sm p-3">
      {filtros}
    </div>
  )

  const resumo = data ? (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      <Card>
        <CardContent className="pt-4 pb-3">
          <p className="text-xs text-muted-foreground">Valor Total</p>
          <p className="text-xl font-bold">{brl(data.totals.valorTotal)}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-4 pb-3">
          <p className="text-xs text-muted-foreground">Quantidade</p>
          <p className="text-xl font-bold">{data.totals.qtde.toLocaleString('pt-BR')}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-4 pb-3">
          <p className="text-xs text-muted-foreground">Pizzas com sabores</p>
          <p className="text-xl font-bold">{data.totals.pizzas.toLocaleString('pt-BR')}</p>
          <p className="text-[11px] text-muted-foreground">
            {data.totals.pctMultiSabor}% com 2+ sabores
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="pt-4 pb-3">
          <p className="text-xs text-muted-foreground">Linhas distintas</p>
          <p className="text-xl font-bold">{data.totals.linhas.toLocaleString('pt-BR')}</p>
        </CardContent>
      </Card>
    </div>
  ) : null

  const conteudo = data ? (
    <Tabs defaultValue="agrupados">
      <TabsList>
        <TabsTrigger value="agrupados">
          <UtensilsCrossed className="w-4 h-4 mr-1" /> Agrupados ({agrupadosOrdenados.length})
        </TabsTrigger>
        <TabsTrigger value="itens">
          <Filter className="w-4 h-4 mr-1" /> Itens ({itensOrdenados.length})
        </TabsTrigger>
        <TabsTrigger value="sabores">
          <Pizza className="w-4 h-4 mr-1" /> Sabores ({saboresOrdenados.length})
        </TabsTrigger>
        <TabsTrigger value="combinacoes">
          <Users className="w-4 h-4 mr-1" /> Combinações ({combinacoesOrdenadas.length})
        </TabsTrigger>
      </TabsList>

      <TabsContent value="agrupados">
        <div className="rounded-md border max-h-[62vh] overflow-auto">
          <Table className="iv-tabela grafite-head">
            {/* `bg-background` no TableHeader vencia o `bg-foreground` do
                ui/table e deixava o thead em Papel com texto Papel — invisivel
                (levantado em 20/11; mesma classe de defeito do Kardex, que ja
                virou lei no Hades). Cor: do `.grafite-head`, nunca da tela. */}
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead className="text-right">#</TableHead>
                {renderSortableHeader(
                  'nome',
                  'Item',
                  undefined,
                  'left',
                  'max-w-[165px] min-w-[165px]',
                )}
                {renderSortableHeader('qtde', 'Qtde')}
                {renderSortableHeader('valorTotal', 'Valor Total')}
                {renderSortableHeader('valorMedio', 'Valor Médio')}
                {renderSortableHeader('custo', 'Custo')}
                {renderSortableHeader(
                  'cmv',
                  'CMV T',
                  'CMV Teórico = Custo ÷ Valor Médio (% do preço médio que o item custa, pela ficha técnica/custo médio). Clique para ordenar.',
                )}
                <TableHead>Tipo</TableHead>
                <TableHead className="pr-1">Grupo</TableHead>
                <TableHead className="pl-1">Filial</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agrupadosOrdenados.map((r: AgrupadoRow, i: number) => (
                <TableRow
                  key={i}
                  className="bg-white dark:bg-stone-900 hover:bg-[hsl(152_30%_94%)] dark:hover:bg-muted/40"
                >
                  <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                  <TableCell
                    className="font-medium max-w-[165px] min-w-[165px] truncate"
                    title={r.nome}
                  >
                    {r.nome}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.qtde.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {brl(r.valorTotal)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {r.qtde > 0 ? brl(r.valorTotal / r.qtde) : '—'}
                  </TableCell>
                  <TableCell
                    className="text-right tabular-nums text-muted-foreground"
                    title={
                      r.custo != null
                        ? `Fonte: ${r.tipo === 'pizza_sabor' ? 'Ficha Técnica' : 'Ficha Técnica/Custo Médio'} · cobertura ${r.custoCobertura ?? 0}% da quantidade`
                        : 'Sem fonte de custo (ficha técnica não populada ou custo médio zerado)'
                    }
                  >
                    {r.custo != null ? brl(r.custo) : '—'}
                  </TableCell>
                  <TableCell
                    className={`text-right tabular-nums ${
                      r.custo != null && r.qtde > 0 ? 'font-medium' : 'text-muted-foreground'
                    }`}
                    title={
                      r.custo != null && r.qtde > 0
                        ? `CMV Teórico = Custo ÷ Valor Médio = ${brl(r.custo)} ÷ ${brl(r.valorTotal / r.qtde)}${
                            r.cmvPrev != null
                              ? ` · Janela anterior: ${r.cmvPrev.toLocaleString('pt-BR', {
                                  minimumFractionDigits: 1,
                                  maximumFractionDigits: 1,
                                })}% (${r.cmvDelta != null && r.cmvDelta > 0 ? '+' : ''}${(r.cmvDelta ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.)`
                              : ''
                          }`
                        : 'Sem custo (ficha técnica/custo médio indisponível) — CMV T não calculável'
                    }
                  >
                    {r.custo != null && r.qtde > 0 ? (
                      <span className="inline-flex items-center justify-end gap-1">
                        {((r.custo / (r.valorTotal / r.qtde)) * 100).toLocaleString('pt-BR', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                        %
                        {r.cmvClass === 'cresc' && (
                          <span
                            className="text-[10px] leading-none text-red-600"
                            title={`CMV cresceu ${(r.cmvDelta ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p. vs janela anterior`}
                          >
                            ▲
                          </span>
                        )}
                        {r.cmvClass === 'decresc' && (
                          <span
                            className="text-[10px] leading-none text-emerald-600"
                            title={`CMV caiu ${Math.abs(r.cmvDelta ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p. vs janela anterior`}
                          >
                            ▼
                          </span>
                        )}
                        {r.cmvClass === 'estavel' && (
                          <span
                            className="text-[10px] leading-none text-muted-foreground"
                            title="CMV estável vs janela anterior (±0,5 p.p.)"
                          >
                            ≈
                          </span>
                        )}
                      </span>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>
                    {r.tipo === 'pizza_sabor' ? (
                      <Badge variant="default">Pizza (sabor)</Badge>
                    ) : (
                      <Badge variant="secondary">Produto</Badge>
                    )}
                  </TableCell>
                  <TableCell className="pr-1">
                    <Badge variant="outline">{r.grupo || '—'}</Badge>
                  </TableCell>
                  <TableCell className="text-xs pl-1">{nomeFilial(r.filial)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>

      <TabsContent value="itens">
        <div className="rounded-md border max-h-[62vh] overflow-auto">
          <Table className="grafite-head">
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead className="text-right">#</TableHead>
                {renderSortableHeader('nome', 'Produto', undefined, 'left')}
                <TableHead>Sabores</TableHead>
                <TableHead>Grupo</TableHead>
                <TableHead>Filial</TableHead>
                {renderSortableHeader('qtde', 'Qtde')}
                {renderSortableHeader('valorMedio', 'Valor Médio')}
                {renderSortableHeader('valorTotal', 'Valor Total')}
              </TableRow>
            </TableHeader>
            <TableBody>
              {itensOrdenados.map((r: ItemVendidoRow, i: number) => (
                <TableRow
                  key={i}
                  className="bg-white dark:bg-stone-900 hover:bg-[hsl(152_30%_94%)] dark:hover:bg-muted/40"
                >
                  <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                  <TableCell className="font-medium">{r.produto}</TableCell>
                  <TableCell className="max-w-[280px]">
                    {r.sabores ? (
                      <span className="text-xs">{r.sabores}</span>
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{r.grupo || '—'}</Badge>
                  </TableCell>
                  <TableCell className="text-xs">{nomeFilial(r.filial)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.qtde.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{brl(r.valorMedio)}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {brl(r.valorTotal)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>

      <TabsContent value="sabores">
        <div className="rounded-md border max-h-[62vh] overflow-auto">
          <Table className="grafite-head">
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead className="text-right">#</TableHead>
                {renderSortableHeader('nome', 'Sabor', undefined, 'left')}
                <TableHead className="text-right">Mencões</TableHead>
                <TableHead className="text-right">Pizzas equivalentes</TableHead>
                <TableHead className="text-right">Valor atribuído</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {saboresOrdenados.map((r: SaboresRow, i: number) => (
                <TableRow
                  key={i}
                  className="bg-white dark:bg-stone-900 hover:bg-[hsl(152_30%_94%)] dark:hover:bg-muted/40"
                >
                  <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                  <TableCell className="font-medium">{r.sabor}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.mencoes.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.equivalentes.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{brl(r.valorAtribuido)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>

      <TabsContent value="combinacoes">
        <div className="rounded-md border max-h-[62vh] overflow-auto">
          <Table className="grafite-head">
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead className="text-right">#</TableHead>
                {renderSortableHeader('nome', 'Combinação', undefined, 'left')}
                <TableHead className="text-right">Sabores</TableHead>
                <TableHead>Tamanhos</TableHead>
                <TableHead className="text-right">Qtde</TableHead>
                <TableHead className="text-right">Valor Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {combinacoesOrdenadas.map((r: CombinacaoRow, i: number) => (
                <TableRow
                  key={i}
                  className="bg-white dark:bg-stone-900 hover:bg-[hsl(152_30%_94%)] dark:hover:bg-muted/40"
                >
                  <TableCell className="text-right text-muted-foreground">{i + 1}</TableCell>
                  <TableCell className="font-medium">{r.combinacao}</TableCell>
                  <TableCell className="text-right">{r.nSabores}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.tamanhos}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.qtde.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {brl(r.valorTotal)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </TabsContent>
    </Tabs>
  ) : null

  if (embedded) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        {filtrosBox}
        {error ? (
          <Card>
            <CardContent className="pt-4 text-sm text-destructive">{error}</CardContent>
          </Card>
        ) : null}
        {resumo}
        {conteudo}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      {filtrosBox}
      {error ? (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      ) : null}
      {resumo}
      {conteudo}
    </div>
  )
}
