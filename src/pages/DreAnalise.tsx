// Tela: /dre-analise — Casos da DRE (drill-down da dedução 2101104)
// E2: serviço REAL (régua do consolidador, src/services/dreAnalise.ts) + XLSX (2 abas).
// Trilha: o que a DRE deduz (lançamentos 2101104) × o que os casos somam.

import { Fragment, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Check, ChevronDown, ChevronRight, Download } from 'lucide-react'
import * as XLSX from 'xlsx'
import { fetchFiliais } from '@/services/filiais'
import { fetchCasosDre, type MesDreAnalise } from '@/services/dreAnalise'

// ---------- formatação (padrão da casa: pt-BR, vírgula decimal, tabular-nums) ----------
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtBRL = (v: number) => brl.format(v)
const r2 = (v: number) => Math.round(v * 100) / 100
const fmtPct = (v: number) =>
  `${v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function rotuloDia(diaISO: string): string {
  const [y, m, d] = diaISO.split('-').map(Number)
  const wd = new Date(y, m - 1, d).getDay()
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}, ${DIAS_SEMANA[wd]}`
}

// Hades xzaspe5qznkdw34: nome da filial sempre do cadastro; artigo derivado (hipótese)
function artigoDeFilial(nome: string): string {
  const n = (nome || '').trim().toLowerCase()
  if (n.startsWith('spazio') || n.startsWith('o ')) return 'no'
  return 'na'
}

function slugify(nome: string): string {
  return (nome || 'filial')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function labelMes(comp: string): string {
  const [y, m] = comp.split('-').map(Number)
  return `${MESES[m - 1]}/${String(y).slice(2)}`
}

// Últimos 6 meses fechados (o mês corrente entra quando houver movimento)
function mesesDisponiveis(): string[] {
  const hoje = new Date()
  const out: string[] = []
  for (let i = 1; i <= 6; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

// Janela STRING do mês (dia seguinte exclusivo — lição da casa)
function janelaMes(comp: string): { de: string; ate: string } {
  const [y, m] = comp.split('-').map(Number)
  const prox = new Date(y, m, 1) // m é 1-based: Date(2026, 12, 1) = jan/27 ✓
  const ate = `${prox.getFullYear()}-${String(prox.getMonth() + 1).padStart(2, '0')}-01`
  return { de: `${comp}-01`, ate }
}

function CardComposicao({
  titulo,
  valor,
  sub,
  pct,
  barraPct,
}: {
  titulo: string
  valor: number
  sub: string
  pct?: number
  barraPct: number
}) {
  return (
    <Card>
      <CardContent className="pt-4 flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{titulo}</span>
        <span className="text-xl font-semibold tabular-nums">{fmtBRL(valor)}</span>
        <span className="text-xs text-muted-foreground">
          {pct !== undefined ? `${fmtPct(pct)} do total · ${sub}` : sub}
        </span>
        <div className="h-1.5 rounded-full bg-muted mt-1.5 overflow-hidden">
          <div
            className="h-full rounded-full bg-red-600"
            style={{ width: `${Math.min(100, Math.max(0, barraPct))}%` }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

export default function DreAnalisePage() {
  // Filiais dinâmicas do cadastro (Hades xzaspe5qznkdw34)
  const [filiais, setFiliais] = useState<Array<{ id: string; nome: string }>>([])
  const [filial, setFilial] = useState('')
  const [competencia, setCompetencia] = useState('2026-10')
  const [mes, setMes] = useState<MesDreAnalise | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [diaAberto, setDiaAberto] = useState<string | null>(null)
  const [ordemCasos, setOrdemCasos] = useState<'hora' | 'valor'>('hora')

  // Carrega as filiais do CADASTRO (nome nunca hardcoded)
  useEffect(() => {
    let isMounted = true
    fetchFiliais()
      .then((lista) => {
        if (!isMounted) return
        const ativas = (Array.isArray(lista) ? lista : []).filter(
          (f) => f && f.ativa !== false && f.status !== 'Inativa' && f.status !== 'Rascunho',
        )
        setFiliais(ativas.map((f) => ({ id: f.id, nome: f.nome })))
        setFilial((prev) => prev || (ativas[0]?.id ?? ''))
      })
      .catch(() => {
        // falha silenciosa: a tela mostra vazio com convite a recarregar
      })
    return () => {
      isMounted = false
    }
  }, [])

  // Carga REAL — régua do consolidador (serviço dreAnalise)
  useEffect(() => {
    if (!filial) return
    let ok = true
    setCarregando(true)
    setErro('')
    setDiaAberto(null)
    const { de, ate } = janelaMes(competencia)
    fetchCasosDre(filial, de, ate)
      .then((res) => {
        if (ok) setMes(res)
      })
      .catch((e: unknown) => {
        if (ok) setErro(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (ok) setCarregando(false)
      })
    return () => {
      ok = false
    }
  }, [filial, competencia])

  const nomeFilialAtual = useMemo(
    () => filiais.find((f) => f.id === filial)?.nome || '',
    [filiais, filial],
  )

  const comp = useMemo(() => {
    if (!mes) return null
    const subs = r2(mes.dias.reduce((a, d) => a + d.subs, 0))
    const lojaIfood = r2(mes.dias.reduce((a, d) => a + d.lojaIfood, 0))
    const lojaCaixa = r2(mes.dias.reduce((a, d) => a + d.lojaCaixa, 0))
    const cortesia = r2(mes.dias.reduce((a, d) => a + d.cortesia, 0))
    const total = mes.totalDre
    const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0)
    return {
      subs,
      lojaIfood,
      lojaCaixa,
      cortesia,
      total,
      pctSubs: pct(subs),
      pctLojaIfood: pct(lojaIfood),
      pctLojaCaixa: pct(lojaCaixa + cortesia),
    }
  }, [mes])

  const diferenca = mes ? r2(mes.totalDre - mes.totalCasos) : 0
  const conferem = Boolean(mes) && Math.abs(diferenca) < 0.005 && (mes?.diasDivergentes ?? 0) === 0
  const diasConferindo = mes ? mes.dias.length - mes.diasDivergentes : 0

  // XLSX — 2 abas: Dias (com totais) e Casos (1 linha por caso)
  function exportarXlsx() {
    if (!mes) return
    const wb = XLSX.utils.book_new()
    const rowsDias = mes.dias.map((d) => {
      const somaCasos = r2(d.casos.reduce((a, c) => a + c.valor, 0))
      return {
        Dia: d.dia,
        'Lançamento (R$)': d.lancamento,
        'Subsídio iFood (R$)': d.subs,
        'Loja em iFood (R$)': d.lojaIfood,
        'Loja no caixa (R$)': d.lojaCaixa,
        'Cortesias (R$)': d.cortesia,
        'Σ casos (R$)': somaCasos,
        Status: Math.abs(somaCasos - d.lancamento) < 0.005 ? 'Confere' : 'Divergente',
      }
    })
    rowsDias.push({
      Dia: 'TOTAL',
      'Lançamento (R$)': r2(mes.dias.reduce((a, d) => a + d.lancamento, 0)),
      'Subsídio iFood (R$)': r2(mes.dias.reduce((a, d) => a + d.subs, 0)),
      'Loja em iFood (R$)': r2(mes.dias.reduce((a, d) => a + d.lojaIfood, 0)),
      'Loja no caixa (R$)': r2(mes.dias.reduce((a, d) => a + d.lojaCaixa, 0)),
      'Cortesias (R$)': r2(mes.dias.reduce((a, d) => a + d.cortesia, 0)),
      'Σ casos (R$)': mes.totalCasos,
      Status: conferem ? 'Confere' : `Diferença ${diferenca.toFixed(2).replace('.', ',')}`,
    })
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsDias), 'Dias')
    const rowsCasos = mes.dias.flatMap((d) =>
      d.casos.map((c) => ({
        Dia: c.dia,
        Hora: c.hora,
        NP: c.np,
        Cliente: c.cliente,
        Modalidade: c.modalidade,
        Origem: c.origem,
        'O que foi': c.oQueFoi,
        'Valor (R$)': c.valor,
      })),
    )
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsCasos), 'Casos')
    XLSX.writeFile(wb, `casos-dre-${slugify(nomeFilialAtual)}-${competencia}.xlsx`)
  }

  const meses = useMemo(() => mesesDisponiveis(), [])

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar sticky (padrão /faturas) */}
      <div className="sticky top-0 z-10 -mx-4 px-4 pt-2 pb-3 bg-background/95 backdrop-blur border-b">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight mr-2">Casos da DRE</h1>
          <Select
            value={filial}
            onValueChange={(v) => {
              setFilial(v)
              setDiaAberto(null)
            }}
          >
            <SelectTrigger className="w-[190px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {filiais.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={competencia}
            onValueChange={(v) => {
              setCompetencia(v)
              setDiaAberto(null)
            }}
          >
            <SelectTrigger className="w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m} value={m}>
                  {labelMes(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Badge variant="outline" className="text-muted-foreground">
            {mes?.contaNome || '2101104 · Descontos e Cortesias'}
          </Badge>
          <div className="ml-auto">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  onClick={exportarXlsx}
                  disabled={!mes || carregando || mes.dias.length === 0}
                >
                  <Download className="w-4 h-4 mr-2" />
                  Exportar XLSX
                </Button>
              </TooltipTrigger>
              <TooltipContent>2 abas: dias (com totais) e casos</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>

      {carregando ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-36 w-full" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      ) : erro ? (
        <Card>
          <CardContent className="py-10 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-destructive">{erro}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCompetencia((c) => c)} // re-dispara o effect
            >
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      ) : !mes || mes.dias.length === 0 ? (
        <Card>
          <CardContent className="py-10 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted-foreground">
              Nenhuma movimentação em 2101104 {artigoDeFilial(nomeFilialAtual)} {nomeFilialAtual} em{' '}
              {labelMes(competencia)}.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setCompetencia('2026-10')}>
                Ir para out/26
              </Button>
              <Button variant="outline" size="sm" onClick={() => setFilial(filiais[0]?.id || '')}>
                Trocar filial
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Hero: trilha de conferência — DRE × casos */}
          <Card>
            <CardContent className="pt-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-lg font-semibold">
                  {mes.contaNome} — {nomeFilialAtual}, {labelMes(competencia)}
                </h2>
                {conferem ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Confere ao centavo
                  </Badge>
                ) : (
                  <Badge className="bg-amber-500 hover:bg-amber-500 text-white">
                    Diferença de {fmtBRL(Math.abs(diferenca))}
                    {mes.diasDivergentes > 0 && ` · ${mes.diasDivergentes} dia(s) divergente(s)`}
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
                <div>
                  <div className="text-xs text-muted-foreground">deduzido na DRE (lançamentos)</div>
                  <div className="text-4xl font-semibold tabular-nums text-red-600">
                    {fmtBRL(mes.totalDre)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">soma dos casos</div>
                  <div className="text-4xl font-semibold tabular-nums text-red-600">
                    {fmtBRL(mes.totalCasos)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">dias com movimento</div>
                  <div className="text-4xl font-semibold tabular-nums">
                    {mes.dias.length}
                    <span className="text-base font-normal text-muted-foreground">
                      {' '}
                      ({diasConferindo} conferem)
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Composição — grid-cols-4 (4 = 4, lição da casa) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <CardComposicao
              titulo="Total deduzido"
              valor={comp!.total}
              sub={`${mes.dias.length} dias com movimento`}
              barraPct={100}
            />
            <CardComposicao
              titulo="Subsídio iFood"
              valor={comp!.subs}
              sub="o iFood paga de volta no repasse"
              pct={comp!.pctSubs}
              barraPct={comp!.pctSubs}
            />
            <CardComposicao
              titulo="Desconto loja em iFood"
              valor={comp!.lojaIfood}
              sub="promoções custeadas pela loja dentro do iFood"
              pct={comp!.pctLojaIfood}
              barraPct={comp!.pctLojaIfood}
            />
            <CardComposicao
              titulo="Desconto loja no caixa"
              valor={r2(comp!.lojaCaixa + comp!.cortesia)}
              sub={
                comp!.cortesia > 0
                  ? `inclui ${fmtBRL(comp!.cortesia)} de cortesias`
                  : 'desconto lançado direto no pedido'
              }
              pct={comp!.pctLojaCaixa}
              barraPct={comp!.pctLojaCaixa}
            />
          </div>

          {/* Tabela de dias com drill-down de casos */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                <span className="font-semibold text-sm">
                  Dias com movimento ({mes.dias.length})
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  conferência: {diasConferindo} de {mes.dias.length}{' '}
                  {diasConferindo === mes.dias.length && (
                    <Check className="inline w-3.5 h-3.5 text-emerald-600" />
                  )}
                </span>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Dia</TableHead>
                    <TableHead className="text-right">Lançamento</TableHead>
                    <TableHead className="text-right">Subsídio iFood</TableHead>
                    <TableHead className="text-right">Loja em iFood</TableHead>
                    <TableHead className="text-right">Loja no caixa</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mes.dias.map((d) => {
                    const somaCasos = r2(d.casos.reduce((a, c) => a + c.valor, 0))
                    const divergente = Math.abs(somaCasos - d.lancamento) >= 0.005
                    const aberto = diaAberto === d.dia
                    const casosOrdenados =
                      ordemCasos === 'hora'
                        ? d.casos
                        : [...d.casos].sort((a, b) => b.valor - a.valor)
                    const casosVisiveis = casosOrdenados.slice(0, 100)
                    return (
                      <Fragment key={d.dia}>
                        <TableRow
                          className={`cursor-pointer ${
                            divergente ? 'bg-amber-50 hover:bg-amber-100' : 'hover:bg-muted/50'
                          } ${aberto ? 'bg-muted/30' : ''}`}
                          onClick={() => setDiaAberto(aberto ? null : d.dia)}
                        >
                          <TableCell className="py-2 text-sm font-medium">
                            {rotuloDia(d.dia)}
                            {divergente && (
                              <span className="ml-2 text-xs text-amber-700">
                                Diferença de {fmtBRL(Math.abs(somaCasos - d.lancamento))} —
                                verificar
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="py-2 text-sm text-right tabular-nums">
                            {fmtBRL(d.lancamento)}
                          </TableCell>
                          <TableCell className="py-2 text-sm text-right tabular-nums">
                            {fmtBRL(d.subs)}
                          </TableCell>
                          <TableCell className="py-2 text-sm text-right tabular-nums">
                            {fmtBRL(d.lojaIfood)}
                          </TableCell>
                          <TableCell className="py-2 text-sm text-right tabular-nums">
                            {fmtBRL(r2(d.lojaCaixa + d.cortesia))}
                          </TableCell>
                          <TableCell className="py-2">
                            {aberto ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </TableCell>
                        </TableRow>
                        {aberto && (
                          <TableRow className="hover:bg-transparent">
                            <TableCell colSpan={6} className="p-0">
                              <div className="bg-muted/30 px-4 py-3">
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      <TableHead className="py-1.5">Hora</TableHead>
                                      <TableHead className="py-1.5">NP</TableHead>
                                      <TableHead className="py-1.5">Cliente</TableHead>
                                      <TableHead className="py-1.5">Modalidade</TableHead>
                                      <TableHead className="py-1.5">Origem</TableHead>
                                      <TableHead className="py-1.5">O que foi</TableHead>
                                      <TableHead className="py-1.5 text-right">
                                        <button
                                          className="hover:underline"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setOrdemCasos(ordemCasos === 'hora' ? 'valor' : 'hora')
                                          }}
                                        >
                                          Desconto {ordemCasos === 'valor' ? '↓' : '↕'}
                                        </button>
                                      </TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {casosVisiveis.map((c) => (
                                      <TableRow key={`${c.np}-${c.hora}-${c.valor}`}>
                                        <TableCell className="py-1.5 text-sm tabular-nums">
                                          {c.hora}
                                        </TableCell>
                                        <TableCell className="py-1.5 text-sm tabular-nums">
                                          {c.np}
                                        </TableCell>
                                        <TableCell className="py-1.5 text-sm max-w-[180px] truncate">
                                          {c.cliente}
                                        </TableCell>
                                        <TableCell className="py-1.5 text-sm">
                                          {c.modalidade}
                                        </TableCell>
                                        <TableCell className="py-1.5">
                                          <Badge
                                            variant="outline"
                                            className={
                                              c.origem === 'Sem origem'
                                                ? 'border-amber-400 text-amber-700'
                                                : 'text-muted-foreground'
                                            }
                                          >
                                            {c.origem}
                                          </Badge>
                                        </TableCell>
                                        <TableCell className="py-1.5 text-sm">
                                          {c.oQueFoi}
                                        </TableCell>
                                        <TableCell className="py-1.5 text-sm text-right tabular-nums text-red-600">
                                          {fmtBRL(c.valor)}
                                        </TableCell>
                                      </TableRow>
                                    ))}
                                  </TableBody>
                                </Table>
                                {d.casos.length > 100 && (
                                  <div className="mt-2 text-xs text-muted-foreground">
                                    Mostrando 100 de {d.casos.length} casos — o XLSX traz todos.
                                  </div>
                                )}
                                <div className="flex items-center justify-end gap-1 pt-2 text-sm">
                                  <span>
                                    Σ do dia:{' '}
                                    <span className="font-semibold tabular-nums">
                                      {fmtBRL(somaCasos)}
                                    </span>
                                  </span>
                                  {!divergente && <Check className="w-4 h-4 text-emerald-600" />}
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
