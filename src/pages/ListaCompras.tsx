import { useEffect, useMemo, useState } from 'react'
import { Copy, Filter, Loader2, ShoppingCart } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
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
import { cn } from '@/lib/utils'
import { toast } from '@/components/ui/use-toast'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'
import {
  fetchNecessidadeCompra,
  type NecessidadeItem,
  type NecessidadeResponse,
} from '@/services/lista-compras'
import { ParametrosReposicao } from '@/components/compras/ParametrosReposicao'
import { useAuth } from '@/context/AuthContext'

/**
 * LISTA DE COMPRAS — fase 1 (caminho "a", Fábio, 14/12/2026).
 *
 * Substitui a planilha: a necessidade é calculada no servidor (/compras/necessidade)
 * com a fórmula da CheckListN — Regular = Mínimo + Dia × 6 − Estoque; Comprar = maior
 * entre Regular e Econômica quando Regular > 0. O Estoque parte da última contagem da
 * filial e soma o que o filme registrou depois dela (compras, vendas, transferências,
 * perdas, correções) — o que antes se completava à mão pelo WhatsApp, Excel e Mogo.
 * Tudo na unidade de contagem. Filial sempre por id.
 */

function num(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
}

function diaBR(iso: string): string {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a.slice(2)}`
}

export default function ListaCompras() {
  const [filiais, setFiliais] = useState<FilialListItem[]>([])
  const [filial, setFilial] = useState(() => {
    try {
      return localStorage.getItem('lista_compras_filial') || ''
    } catch {
      return ''
    }
  })
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState('')
  const [dados, setDados] = useState<NecessidadeResponse | null>(null)
  const [soComprar, setSoComprar] = useState(true)
  const [aba, setAba] = useState<'lista' | 'parametros'>('lista')
  const { role } = useAuth()
  const podeEditar = role === 'Admin' || role === 'Gestor'

  useEffect(() => {
    fetchFiliais()
      .then((l) => setFiliais((l || []).filter((f) => f.ativa && !f.sem_estoque_proprio)))
      .catch(() =>
        toast({ title: 'Não foi possível carregar as filiais.', variant: 'destructive' }),
      )
  }, [])

  const escolherFilial = (id: string) => {
    setFilial(id)
    setDados(null)
    try {
      localStorage.setItem('lista_compras_filial', id)
    } catch {
      /* intentionally ignored */
    }
  }

  const gerar = async () => {
    if (!filial) return
    setLoading(true)
    setErro('')
    try {
      setDados(await fetchNecessidadeCompra(filial))
    } catch (err) {
      const resp = (err as { response?: { erro?: unknown } } | null)?.response
      setErro(
        resp && typeof resp.erro === 'string'
          ? resp.erro
          : err instanceof Error
            ? err.message
            : 'Falha ao gerar a lista.',
      )
      setDados(null)
    } finally {
      setLoading(false)
    }
  }

  const grupos = useMemo(() => {
    const itens = (dados?.itens || []).filter((i) => !soComprar || i.comprar > 0)
    const mapa = new Map<string, NecessidadeItem[]>()
    for (const i of itens) {
      const k = i.fornecedor || 'Sem fornecedor'
      if (!mapa.has(k)) mapa.set(k, [])
      mapa.get(k)!.push(i)
    }
    return Array.from(mapa.entries())
  }, [dados, soComprar])

  const copiar = async (fornecedor: string, itens: NecessidadeItem[]) => {
    const linhas = itens
      .filter((i) => i.comprar > 0)
      .map((i) => `${num(i.comprar)} ${i.unidade} ${i.nome}`)
    if (linhas.length === 0) return
    const texto = `*${dados?.filial.nome} — ${fornecedor}*\n${linhas.join('\n')}`
    try {
      await navigator.clipboard.writeText(texto)
      toast({ title: `Lista de ${fornecedor} copiada.` })
    } catch {
      toast({ title: 'Não foi possível copiar.', variant: 'destructive' })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Lista de Compras</h1>
        <p className="text-xs text-muted-foreground">
          Necessidade por filial: última contagem + movimentos depois dela, contra Mínimo, consumo
          diário × 6 dias e lote econômico (fórmula da planilha).
        </p>
      </div>

      <div className="flex w-fit gap-1 rounded-sm border border-border bg-muted p-1">
        {[
          { v: 'lista' as const, r: 'Lista' },
          { v: 'parametros' as const, r: 'Parâmetros' },
        ].map((o) => (
          <button
            key={o.v}
            type="button"
            onClick={() => setAba(o.v)}
            className={cn(
              'rounded-md px-4 py-1.5 text-xs font-medium transition-colors',
              aba === o.v
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {o.r}
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">Filial</label>
              <Select value={filial} onValueChange={escolherFilial}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Escolha a filial" />
                </SelectTrigger>
                <SelectContent>
                  {filiais.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {aba === 'lista' ? (
              <Button
                onClick={gerar}
                disabled={!filial || loading}
                className="bg-foreground text-background hover:bg-foreground"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Filter className="h-4 w-4" />
                )}
                Gerar lista
              </Button>
            ) : null}
            {aba === 'lista' && dados ? (
              <div className="flex w-fit gap-1 rounded-sm border border-border bg-muted p-1">
                {[
                  { v: true, r: 'Só o que comprar' },
                  { v: false, r: 'Todos os parâmetros' },
                ].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    onClick={() => setSoComprar(o.v)}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-medium',
                      soComprar === o.v
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {o.r}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {aba === 'parametros' ? (
        <ParametrosReposicao filialId={filial} podeEditar={podeEditar} />
      ) : null}

      {aba === 'lista' && erro ? (
        <Card>
          <CardContent className="pt-4 text-xs text-destructive">{erro}</CardContent>
        </Card>
      ) : null}

      {aba === 'lista' && dados ? (
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">Itens com parâmetro</p>
              <p className="text-xl font-bold">{dados.resumo.parametros}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">A comprar</p>
              <p className="text-xl font-bold">{dados.resumo.com_compra}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">Sem contagem (usam saldo do sistema)</p>
              <p
                className={cn(
                  'text-xl font-bold',
                  dados.resumo.sem_contagem > 0 && 'text-amber-700',
                )}
              >
                {dados.resumo.sem_contagem}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {aba === 'lista' && dados && dados.resumo.parametros === 0 ? (
        <Card>
          <CardContent className="pt-6 pb-6 text-center text-xs text-muted-foreground">
            <ShoppingCart className="mx-auto mb-2 h-8 w-8 opacity-50" />
            Esta filial ainda não tem parâmetros de reposição (Mínimo, Dia, Econômica). A carga
            inicial vem da planilha CheckListN.
          </CardContent>
        </Card>
      ) : null}

      {(aba === 'lista' ? grupos : []).map(([fornecedor, itens]) => (
        <div key={fornecedor} className="rounded-md border">
          <div className="flex items-center justify-between px-3 py-2">
            <p className="text-[13px] font-semibold">
              {fornecedor}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                · {itens.filter((i) => i.comprar > 0).length} a comprar
              </span>
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => copiar(fornecedor, itens)}
              disabled={!itens.some((i) => i.comprar > 0)}
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar para WhatsApp
            </Button>
          </div>
          <Table className="table-fixed w-full">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[23%]">Item</TableHead>
                <TableHead className="w-[16%]">Estoque de partida</TableHead>
                <TableHead className="w-[8%] text-right">Estoque</TableHead>
                <TableHead className="w-[8%] text-right">Mínimo</TableHead>
                <TableHead className="w-[7%] text-right">Dia</TableHead>
                <TableHead
                  className="w-[8%] text-right"
                  title="Média diária de saídas (venda pela ficha técnica, consumo da equipe, perda) nos últimos 28 dias. Só para calibrar o Dia."
                >
                  Dia real 28d
                </TableHead>
                <TableHead className="w-[9%] text-right">Regular</TableHead>
                <TableHead className="w-[9%] text-right">Econômica</TableHead>
                <TableHead className="w-[13%] text-right">Comprar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itens.map((i) => (
                <TableRow key={i.parametro_id}>
                  <TableCell className="truncate" title={`${i.codigo} · ${i.nome}`}>
                    {i.nome}
                  </TableCell>
                  <TableCell className="text-xs">
                    {i.estoque_base !== null ? (
                      <span
                        title={`Contado ${num(i.estoque_base)} ${i.unidade} · movimento depois: ${num(i.movimento_desde_base)}`}
                      >
                        {i.fonte} {diaBR(i.dia_base)}
                      </span>
                    ) : (
                      <Badge variant="secondary" className="text-amber-700">
                        sem contagem
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.estoque)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.minimo)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.consumo_dia)}</TableCell>
                  <TableCell
                    className={cn(
                      'text-right tabular-nums text-muted-foreground',
                      i.consumo_dia > 0 &&
                        Math.abs(i.consumo_real_dia - i.consumo_dia) / i.consumo_dia > 0.3 &&
                        'text-amber-700',
                    )}
                  >
                    {num(i.consumo_real_dia)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.regular)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(i.lote_economico)}</TableCell>
                  <TableCell
                    className={cn('text-right tabular-nums', i.comprar > 0 && 'font-semibold')}
                  >
                    {i.comprar > 0 ? `${num(i.comprar)} ${i.unidade}` : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </div>
  )
}
