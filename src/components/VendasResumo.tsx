import { useEffect, useState } from 'react'
import { Store, UtensilsCrossed, Wallet, ShoppingBag, TrendingUp, TrendingDown } from 'lucide-react'
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
} from 'recharts'
import pb from '@/lib/pocketbase/client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'

// Paleta SIGGSD
const VINHO = '#6a1228'
const PETROLEO = '#2e6073'
const AGUA = '#a7c5c9'

const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

// filial é RELATION → filiais (desenho novo, 24/10). Resolve a filial do registro
// pelo ID ou, em transição, pelo slug do lote_id (vendas-<slug>-<dia>).
const FILIAL_SD_ID = 'v14tbr3kz57k5xn'
const FILIAL_SPZ_ID = 'alx0niqww620p6p'
function filialKey(v: { filial?: string; lote_id?: string }): 'sd' | 'spz' | null {
  const f = String(v.filial || '')
  if (f === FILIAL_SD_ID || f === 'Santo Disco') return 'sd'
  if (f === FILIAL_SPZ_ID || f === 'Spazio') return 'spz'
  const lote = String(v.lote_id || '')
  if (lote.includes('santo-disco')) return 'sd'
  if (lote.includes('spazio')) return 'spz'
  return null
}

function diaBRT(d = new Date()): string {
  const s = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  const [dd, mm, yyyy] = s.split('/')
  return `${yyyy}-${mm}-${dd}`
}

function addDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00`)
  d.setDate(d.getDate() + n)
  return diaBRT(d)
}

// 0=domingo ... 6=sábado
function diaSemana(dia: string): number {
  return new Date(`${dia}T12:00:00`).getDay()
}

const brl0 = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
})
const brl2 = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
})

interface PontoSerie {
  dia: string
  sd: number
  spz: number
  total: number
  media7: number | null
}

interface VendasResumoProps {
  filialId?: string
}

export default function VendasResumo({ filialId = '' }: VendasResumoProps) {
  const [resumo, setResumo] = useState<{
    sdOntem: number
    spzOntem: number
    pedSD: number
    pedSPZ: number
    tmSD: number
    tmSPZ: number
    totalPeriodo: number
    mediaOperada: number
    diasOperados: number
    deltaSemana: number | null
    nomeDiaSemana: string
    serie: PontoSerie[]
    ontem: string
  } | null>(null)
  const [erro, setErro] = useState('')

  const isFiltradoSD = filialId === FILIAL_SD_ID || filialId === 'Santo Disco'
  const isFiltradoSPZ = filialId === FILIAL_SPZ_ID || filialId === 'Spazio'
  const temFiltroFilial = Boolean(filialId && filialId !== 'Todas')

  useEffect(() => {
    let cancel = false
    ;(async () => {
      setErro('')
      try {
        const ontem = addDias(diaBRT(), -1)
        const d30 = addDias(ontem, -29)

        // Filtro com suporte a filial se selecionada
        const conds: string[] = [`ativo != false`, `data <= '${ontem} 23:59:59'`]
        if (temFiltroFilial) {
          conds.push(`filial = '${filialId}'`)
        }

        const vendas: Array<{
          data?: string
          filial?: string
          valor?: number
          modalidade?: string
          numero_pedido?: string
          lote_id?: string
        }> = await pb.collection('vendas').getFullList({
          filter: conds.join(' && '),
          fields: 'data,filial,valor,modalidade,numero_pedido,lote_id',
          requestKey: null,
        })
        if (cancel) return
        // Pedido = np DISTINTO (Fábio 17/10: desconto deduz e não conta 2
        // pedidos — a linha Desconto repete o np do pedido pago; mesa paga com
        // 2 pagamentos = 1 pedido). np colide entre filiais → chave filial|np.
        type AccDia = { sd: number; spz: number; npSD: Set<string>; npSPZ: Set<string> }
        const acc = new Map<string, AccDia>()
        let primeiroDia: string | null = null
        let linha = 0
        for (const v of vendas) {
          const dia = String(v.data || '').slice(0, 10)
          if (!dia) continue
          // régua única com o painel F360: linha "Desconto" é METADADO
          // (desconto concedido, não receita) — fora de tudo (Fábio 17/10)
          // Cortesia idem (Fábio 03/11: dedução na 2101104 — régua Mogo,
          // cortesia fora do total; débito/crédito vivem no consolidador)
          if (v.modalidade === 'Desconto') continue
          if (v.modalidade === 'Cortesia') continue
          if (!primeiroDia || dia < primeiroDia) primeiroDia = dia
          linha++
          const a: AccDia = acc.get(dia) || {
            sd: 0,
            spz: 0,
            npSD: new Set<string>(),
            npSPZ: new Set<string>(),
          }
          const val = Number(v.valor) || 0
          const np = String(v.numero_pedido || '').trim() || `#l${linha}`
          const fk = filialKey(v)
          if (fk === 'sd') {
            a.sd += val
            a.npSD.add(np)
          } else if (fk === 'spz') {
            a.spz += val
            a.npSPZ.add(np)
          }
          acc.set(dia, a)
        }
        const inicio = primeiroDia && primeiroDia > d30 ? primeiroDia : d30
        const dias: string[] = []
        for (let dia = inicio; dia <= ontem; dia = addDias(dia, 1)) dias.push(dia)

        const serie: PontoSerie[] = []
        let somaOperados = 0
        let diasOperados = 0
        for (let i = 0; i < dias.length; i++) {
          const dia = dias[i]
          const a: AccDia = acc.get(dia) || {
            sd: 0,
            spz: 0,
            npSD: new Set<string>(),
            npSPZ: new Set<string>(),
          }
          const total = a.sd + a.spz
          if (total > 0) {
            somaOperados += total
            diasOperados += 1
          }
          // média móvel 7 dias: janela dos últimos 7 dias CALENDÁRIO, apenas
          // dias com movimento (loja fechada não puxa a média pra baixo)
          let soma7 = 0
          let n7 = 0
          for (let j = Math.max(0, i - 6); j <= i; j++) {
            const t: AccDia = acc.get(dias[j]) || {
              sd: 0,
              spz: 0,
              npSD: new Set<string>(),
              npSPZ: new Set<string>(),
            }
            const tot = t.sd + t.spz
            if (tot > 0) {
              soma7 += tot
              n7 += 1
            }
          }
          serie.push({ dia, sd: a.sd, spz: a.spz, total, media7: n7 > 0 ? soma7 / n7 : null })
        }

        // delta: ontem vs média dos MESMOS dias da semana anteriores no período
        // (terça vs terças — comparar com sábado não significa nada)
        const dsOntem = diaSemana(ontem)
        const o = acc.get(ontem) || {
          sd: 0,
          spz: 0,
          npSD: new Set<string>(),
          npSPZ: new Set<string>(),
        }
        const totalOntem = o.sd + o.spz
        const paresSemana: number[] = []
        for (const dia of dias) {
          if (dia >= ontem) break
          const t = acc.get(dia)
          if (!t) continue
          const tot = t.sd + t.spz
          if (tot > 0 && diaSemana(dia) === dsOntem) paresSemana.push(tot)
        }
        let deltaSemana: number | null = null
        if (paresSemana.length > 0 && totalOntem > 0) {
          const mediaSemana = paresSemana.reduce((s, x) => s + x, 0) / paresSemana.length
          if (mediaSemana > 0) deltaSemana = ((totalOntem - mediaSemana) / mediaSemana) * 100
        }

        const totalPeriodo = serie.reduce((s, p) => s + p.total, 0)
        if (!cancel) {
          setResumo({
            sdOntem: o.sd,
            spzOntem: o.spz,
            pedSD: o.npSD.size,
            pedSPZ: o.npSPZ.size,
            tmSD: o.npSD.size > 0 ? o.sd / o.npSD.size : 0,
            tmSPZ: o.npSPZ.size > 0 ? o.spz / o.npSPZ.size : 0,
            totalPeriodo,
            mediaOperada: diasOperados > 0 ? somaOperados / diasOperados : 0,
            diasOperados,
            deltaSemana,
            nomeDiaSemana: DIAS_SEMANA[dsOntem],
            serie,
            ontem,
          })
        }
      } catch (e: unknown) {
        console.error('VendasResumo:', e)
        if (!cancel) {
          setErro(obterMensagemErroUnificada(e, 'Não foi possível carregar as vendas.'))
        }
      }
    })()

    return () => {
      cancel = true
    }
  }, [filialId, temFiltroFilial])

  const fmtDia = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

  const TooltipVendas = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null
    const p = payload[0].payload as PontoSerie
    const rotuloFechado = temFiltroFilial ? 'Loja fechada' : 'Lojas fechadas'
    if (p.total === 0) {
      return (
        <div className="rounded-lg border-none bg-[#6a1228] px-3 py-2 text-[11px] text-[#f6f1ea] shadow-lg">
          <div className="font-bold mb-1">{fmtDia(p.dia)}</div>
          <div className="text-white/70 italic">{rotuloFechado}</div>
        </div>
      )
    }
    return (
      <div className="rounded-lg border-none bg-[#6a1228] px-3 py-2 text-[11px] text-[#f6f1ea] shadow-lg">
        <div className="font-bold mb-1">
          {fmtDia(p.dia)} · {DIAS_SEMANA[diaSemana(p.dia)]}
        </div>
        {(!temFiltroFilial || isFiltradoSD) && (
          <div className="flex justify-between gap-4">
            <span className="text-[#e8c9d2]">Santo Disco</span>
            <span className="font-semibold tabular-nums">{brl2.format(p.sd)}</span>
          </div>
        )}
        {(!temFiltroFilial || isFiltradoSPZ) && (
          <div className="flex justify-between gap-4">
            <span className="text-[#b9d3d8]">Spazio</span>
            <span className="font-semibold tabular-nums">{brl2.format(p.spz)}</span>
          </div>
        )}
        <div className="flex justify-between gap-4 border-t border-white/20 mt-1 pt-1">
          <span>Total</span>
          <span className="font-bold tabular-nums">{brl2.format(p.total)}</span>
        </div>
        {p.media7 != null && (
          <div className="flex justify-between gap-4">
            <span className="text-white/60">Média 7d</span>
            <span className="tabular-nums text-white/80">{brl2.format(p.media7)}</span>
          </div>
        )}
      </div>
    )
  }

  if (erro) {
    return (
      <Card className="border-[#a7c5c9] bg-white shadow-2xs">
        <CardContent className="p-4 text-sm text-[#912b45]">{erro}</CardContent>
      </Card>
    )
  }

  if (!resumo) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="border-[#a7c5c9] bg-white shadow-2xs animate-pulse">
            <CardContent className="p-4">
              <div className="h-3 w-24 rounded bg-[#a7c5c9]/40" />
              <div className="h-6 w-32 rounded bg-[#a7c5c9]/30 mt-2" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  const totalOntem = resumo.sdOntem + resumo.spzOntem
  const pedOntem = resumo.pedSD + resumo.pedSPZ
  const tmTotal = pedOntem > 0 ? totalOntem / pedOntem : 0
  const deltaUp = (resumo.deltaSemana ?? 0) >= 0

  // Definição dos 4 cards de topo
  // Quando "Todas as Empresas", exibe Santo Disco, Spazio, Total do dia, Pedidos
  // Quando uma filial específica é selecionada:
  // Card 1: Vendas ontem da filial
  // Card 2: Pedidos e TM da filial
  // Card 3: Total do período da filial (ou comparação vs dia da semana)
  // Card 4: Média operada da filial
  const cards = !temFiltroFilial
    ? [
        {
          titulo: 'Santo Disco',
          valor: brl0.format(resumo.sdOntem),
          sub: `${resumo.pedSD} pedidos · TM ${brl2.format(resumo.tmSD)}`,
          icone: <Store className="w-4 h-4" />,
          corIcone: 'bg-[#912b45]/10 text-[#912b45]',
        },
        {
          titulo: 'Spazio',
          valor: brl0.format(resumo.spzOntem),
          sub: `${resumo.pedSPZ} pedidos · TM ${brl2.format(resumo.tmSPZ)}`,
          icone: <UtensilsCrossed className="w-4 h-4" />,
          corIcone: 'bg-[#2e6073]/10 text-[#2e6073]',
        },
        {
          titulo: 'Total do dia',
          valor: brl0.format(totalOntem),
          sub:
            resumo.deltaSemana === null ? (
              'sem base de comparação'
            ) : (
              <span
                className={`inline-flex items-center gap-1 ${deltaUp ? 'text-emerald-700' : 'text-[#912b45]'}`}
              >
                {deltaUp ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                {deltaUp ? '+' : '−'}
                {Math.abs(resumo.deltaSemana).toFixed(0)}% vs {resumo.nomeDiaSemana}s
              </span>
            ),
          icone: <Wallet className="w-4 h-4" />,
          corIcone: 'bg-[#6a1228]/10 text-[#6a1228]',
        },
        {
          titulo: 'Pedidos',
          valor: String(pedOntem),
          sub: `TM ${brl2.format(tmTotal)} · atendimentos de ontem`,
          icone: <ShoppingBag className="w-4 h-4" />,
          corIcone: 'bg-[#2e6073]/10 text-[#2e6073]',
        },
      ]
    : [
        {
          titulo: isFiltradoSD
            ? 'Santo Disco (ontem)'
            : isFiltradoSPZ
              ? 'Spazio (ontem)'
              : 'Vendas ontem',
          valor: brl0.format(totalOntem),
          sub: `${pedOntem} pedidos · TM ${brl2.format(tmTotal)}`,
          icone: isFiltradoSD ? (
            <Store className="w-4 h-4" />
          ) : isFiltradoSPZ ? (
            <UtensilsCrossed className="w-4 h-4" />
          ) : (
            <Wallet className="w-4 h-4" />
          ),
          corIcone: isFiltradoSD
            ? 'bg-[#912b45]/10 text-[#912b45]'
            : 'bg-[#2e6073]/10 text-[#2e6073]',
        },
        {
          titulo: 'Pedidos ontem',
          valor: String(pedOntem),
          sub: `TM ${brl2.format(tmTotal)} · atendimentos`,
          icone: <ShoppingBag className="w-4 h-4" />,
          corIcone: 'bg-[#2e6073]/10 text-[#2e6073]',
        },
        {
          titulo: 'Variação semanal',
          valor:
            resumo.deltaSemana === null
              ? '—'
              : `${deltaUp ? '+' : '−'}${Math.abs(resumo.deltaSemana).toFixed(0)}%`,
          sub:
            resumo.deltaSemana === null ? (
              'sem base de comparação'
            ) : (
              <span
                className={`inline-flex items-center gap-1 ${deltaUp ? 'text-emerald-700' : 'text-[#912b45]'}`}
              >
                {deltaUp ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                vs {resumo.nomeDiaSemana}s anteriores
              </span>
            ),
          icone: <TrendingUp className="w-4 h-4" />,
          corIcone: 'bg-[#6a1228]/10 text-[#6a1228]',
        },
        {
          titulo: 'Média diária operada',
          valor: brl0.format(resumo.mediaOperada),
          sub: `${resumo.diasOperados} dias operados no período`,
          icone: <Wallet className="w-4 h-4" />,
          corIcone: 'bg-[#2e6073]/10 text-[#2e6073]',
        },
      ]

  return (
    <div className="space-y-4">
      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map((c) => (
          <Card
            key={c.titulo}
            className="border-[#a7c5c9] bg-white shadow-2xs hover:shadow-xs transition-all duration-150"
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2e6073]">
                  {c.titulo}
                </span>
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center ${c.corIcone}`}
                >
                  {c.icone}
                </div>
              </div>
              <div className="text-2xl font-extrabold text-[#6a1228] tabular-nums mt-1">
                {c.valor}
              </div>
              <div className="text-[11px] text-[#2e6073] mt-0.5 min-h-[16px]">{c.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Gráfico */}
      <Card className="border-[#a7c5c9] bg-white shadow-2xs">
        <CardHeader className="flex flex-row items-center justify-between pb-1">
          <div>
            <CardTitle className="text-base font-bold text-[#6a1228]">
              Vendas — últimos 30 dias
            </CardTitle>
            <p className="text-xs text-[#2e6073] mt-0.5">
              {fmtDia(resumo.serie[0].dia)} a {fmtDia(resumo.ontem)} · média dos dias operados{' '}
              {brl0.format(resumo.mediaOperada)} ({resumo.diasOperados} dias)
            </p>
          </div>
          <div className="text-right">
            <div className="text-lg font-extrabold text-[#6a1228] tabular-nums">
              {brl0.format(resumo.totalPeriodo)}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[#2e6073] font-semibold">
              total no período
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-2">
          {/* Legenda minimalista */}
          <div className="flex items-center gap-4 mb-2 text-[11px] text-[#2e6073]">
            {(!temFiltroFilial || isFiltradoSD) && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#912b45' }} /> Santo
                Disco
              </span>
            )}
            {(!temFiltroFilial || isFiltradoSPZ) && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#2e6073' }} /> Spazio
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5" style={{ background: '#6a1228' }} /> Média móvel 7d
            </span>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={resumo.serie} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={`${AGUA}55`} vertical={false} />
                <XAxis
                  dataKey="dia"
                  tickFormatter={fmtDia}
                  tick={{ fontSize: 10, fill: PETROLEO }}
                  tickLine={false}
                  axisLine={{ stroke: AGUA }}
                  interval={Math.max(2, Math.floor(resumo.serie.length / 8))}
                />
                <YAxis
                  tickFormatter={(v: number) =>
                    v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                  }
                  tick={{ fontSize: 10, fill: PETROLEO }}
                  tickLine={false}
                  axisLine={false}
                  width={38}
                />
                <RTooltip content={<TooltipVendas />} cursor={{ fill: 'rgba(167,197,201,0.15)' }} />
                {(!temFiltroFilial || isFiltradoSD) && (
                  <Bar
                    dataKey="sd"
                    stackId="v"
                    fill="#912b45"
                    radius={temFiltroFilial && isFiltradoSD ? [4, 4, 0, 0] : undefined}
                    maxBarSize={22}
                  />
                )}
                {(!temFiltroFilial || isFiltradoSPZ) && (
                  <Bar
                    dataKey="spz"
                    stackId="v"
                    fill="#2e6073"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="media7"
                  stroke={VINHO}
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                  activeDot={{ r: 3, fill: VINHO }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
