import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { CalendarClock, CalendarRange, Store, UtensilsCrossed, HelpCircle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import { fetchFiliais } from '@/services/filiais'

// Paleta SIGGSD (mesma do VendasResumo/PainelVendas)
const VINHO = '#6a1228'
const PETROLEO = '#2e6073'
const AGUA = '#a7c5c9'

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

// dias entre a e b (b - a)
function diffDias(a: string, b: string): number {
  const da = new Date(`${a}T12:00:00`)
  const db = new Date(`${b}T12:00:00`)
  return Math.round((db.getTime() - da.getTime()) / 86400000)
}

function fimDoMes(dia: string): string {
  const [y, m] = dia.split('-')
  const last = new Date(Number(y), Number(m), 0).getDate()
  return `${y}-${m}-${String(last).padStart(2, '0')}`
}

// filial é RELATION → filiais (desenho novo, 24/10). Resolve pelo ID ou, em
// transição, pelo slug do lote_id (vendas-<slug>-<dia>).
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

interface ProjecaoCalc {
  ontem: string
  primeiroDiaMes: string
  fimMes: string
  mesNome: string
  diasRestantes: number
  mediaSel: number
  diasSel: number
  acum: number
  diasMes: number
  acumSD: number
  acumSPZ: number
  projecao: number
  projSD: number
  projSPZ: number
}

interface ProjecaoVendasCardProps {
  dataInicio: string
  dataFim: string
  filial: string // '' = Todas
}

/**
 * Projeção de fechamento do mês corrente (Fábio, 23/10):
 * base = média diária dos dias OPERADOS no período selecionado nos filtros do
 * dashboard (mesma régua do painel: linha Desconto é metadado e fica fora);
 * projeção = acumulado do mês corrente (1º dia até ontem) + média × dias restantes.
 * O dia corrente sai da conta (captura D+1 — mesma régua fimEfetivoD1 do painel).
 */
export default function ProjecaoVendasCard({
  dataInicio,
  dataFim,
  filial,
}: ProjecaoVendasCardProps) {
  const [calc, setCalc] = useState<ProjecaoCalc | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let cancel = false
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        const hoje = diaBRT()
        const ontem = addDias(hoje, -1)
        const primeiroDiaMes = `${hoje.slice(0, 7)}-01`
        const fimMes = fimDoMes(hoje)
        const mesNome = new Date(`${hoje}T12:00:00`).toLocaleDateString('pt-BR', {
          month: 'long',
          year: 'numeric',
        })

        // Uma única query cobre o período selecionado E o mês corrente
        const minData = dataInicio < primeiroDiaMes ? dataInicio : primeiroDiaMes
        const maxData = dataFim > ontem ? dataFim : ontem

        const temFiltroFilial = Boolean(filial && filial !== 'Todas')
        let filialIdFiltro = filial
        let nomeFilialFiltro = ''

        if (temFiltroFilial) {
          try {
            const listaFiliais = await fetchFiliais()
            const match = listaFiliais.find(
              (f) =>
                f.id === filial ||
                f.nome.toLowerCase() === filial.toLowerCase() ||
                f.nome.toLowerCase().includes(filial.toLowerCase()),
            )
            if (match) {
              filialIdFiltro = match.id
              nomeFilialFiltro = match.nome
            }
          } catch {
            // segue com o valor recebido
          }
        }

        const conds: string[] = [
          `ativo != false`,
          `data >= '${minData} 00:00:00'`,
          `data <= '${maxData} 23:59:59'`,
        ]
        if (temFiltroFilial && filialIdFiltro) {
          conds.push(`filial = '${filialIdFiltro}'`)
        }

        const vendas: Array<{
          data: string
          filial: string
          valor: number
          modalidade: string
          lote_id?: string
        }> = await pb.collection('vendas').getFullList({
          filter: conds.join(' && '),
          fields: 'data,filial,valor,modalidade,lote_id',
          requestKey: null,
        })
        if (cancel) return

        type Acc = { sd: number; spz: number }
        const porDia = new Map<string, Acc>()
        for (const v of vendas) {
          const dia = String(v.data || '').slice(0, 10)
          if (!dia) continue
          // régua única com o painel F360: linha "Desconto" é METADADO — fora de tudo
          if (v.modalidade === 'Desconto') continue
          const fk = filialKey(v)

          const val = Number(v.valor) || 0
          const a = porDia.get(dia) || { sd: 0, spz: 0 }

          if (fk === 'sd') {
            a.sd += val
          } else if (fk === 'spz') {
            a.spz += val
          } else if (temFiltroFilial) {
            // Se filial foi filtrada por ID e fk retornou nulo (caso de filial genérica), atribui ao slot correspondente
            if (filialIdFiltro === FILIAL_SD_ID) a.sd += val
            else if (filialIdFiltro === FILIAL_SPZ_ID) a.spz += val
            else a.sd += val
          }
          porDia.set(dia, a)
        }

        // Base: período selecionado (limitado a ontem — hoje chega D+1)
        let somaSel = 0
        let diasSel = 0
        let somaSelSD = 0
        let somaSelSPZ = 0
        for (const [dia, a] of porDia) {
          if (dia < dataInicio || dia > dataFim || dia > ontem) continue
          const t = a.sd + a.spz
          if (t > 0) {
            diasSel++
            somaSel += t
            somaSelSD += a.sd
            somaSelSPZ += a.spz
          }
        }

        // Mês corrente: 1º dia até ontem
        let acum = 0
        let diasMes = 0
        let acumSD = 0
        let acumSPZ = 0
        for (const [dia, a] of porDia) {
          if (dia < primeiroDiaMes || dia > ontem) continue
          const t = a.sd + a.spz
          if (t > 0) {
            diasMes++
            acum += t
            acumSD += a.sd
            acumSPZ += a.spz
          }
        }

        const diasRestantes = Math.max(0, diffDias(ontem, fimMes))
        const mediaSel = diasSel > 0 ? somaSel / diasSel : 0
        const mediaSD = diasSel > 0 ? somaSelSD / diasSel : 0
        const mediaSPZ = diasSel > 0 ? somaSelSPZ / diasSel : 0
        const projecao = acum + mediaSel * diasRestantes
        const projSD = acumSD + mediaSD * diasRestantes
        const projSPZ = acumSPZ + mediaSPZ * diasRestantes

        if (!cancel) {
          setCalc({
            ontem,
            primeiroDiaMes,
            fimMes,
            mesNome: mesNome.charAt(0).toUpperCase() + mesNome.slice(1),
            diasRestantes,
            mediaSel,
            diasSel,
            acum,
            diasMes,
            acumSD,
            acumSPZ,
            projecao,
            projSD,
            projSPZ,
          })
        }
      } catch (e) {
        console.error('ProjecaoVendasCard:', e)
        if (!cancel) {
          setErro(obterMensagemErroUnificada(e, 'Não foi possível calcular a projeção.'))
        }
      } finally {
        if (!cancel) setCarregando(false)
      }
    })()
    return () => {
      cancel = true
    }
  }, [dataInicio, dataFim, filial])

  const fmtDia = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`

  if (erro) {
    return (
      <Card className="border-[#a7c5c9] bg-white shadow-2xs">
        <CardContent className="p-4 text-sm text-[#912b45]">{erro}</CardContent>
      </Card>
    )
  }

  if (carregando || !calc) {
    return (
      <Card className="border-[#a7c5c9] bg-white shadow-2xs animate-pulse">
        <CardContent className="p-4 space-y-3">
          <div className="h-4 w-48 rounded bg-[#a7c5c9]/40" />
          <div className="h-10 w-64 rounded bg-[#a7c5c9]/30" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-lg bg-[#a7c5c9]/20" />
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  if (calc.diasSel === 0) {
    return (
      <Card className="border-[#a7c5c9] bg-white shadow-2xs">
        <CardContent className="p-4 text-sm text-[#2e6073]">
          Projeção de vendas — sem dias operados no período selecionado. Ajuste o intervalo de datas
          para calcular a projeção do mês.
        </CardContent>
      </Card>
    )
  }

  const pctPreenchido = calc.projecao > 0 ? Math.min(100, (calc.acum / calc.projecao) * 100) : 0
  const temFiltroFilial = Boolean(filial && filial !== 'Todas')
  const isFiltradoSD = filial === FILIAL_SD_ID || filial === 'Santo Disco'
  const isFiltradoSPZ = filial === FILIAL_SPZ_ID || filial === 'Spazio'
  const rotuloFilial = isFiltradoSD ? 'Santo Disco' : isFiltradoSPZ ? 'Spazio' : filial

  return (
    <Card className="border-[#a7c5c9] bg-white shadow-2xs">
      <CardHeader className="flex flex-row items-start justify-between pb-1 gap-3">
        <div>
          <CardTitle className="text-base font-bold text-[#6a1228] flex items-center gap-1.5">
            Projeção de vendas
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <HelpCircle className="w-3.5 h-3.5 text-[#2e6073]/60 cursor-help" />
                </TooltipTrigger>
                <TooltipContent className="bg-[#6a1228] text-white text-xs max-w-xs">
                  Acumulado do mês até ontem + média diária do período selecionado × dias restantes.
                  Dias operados apenas (loja fechada não puxa a média); linha Desconto fora; dia
                  corrente sai (captura D+1).
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardTitle>
          <p className="text-xs text-[#2e6073] mt-0.5">
            Fechamento de {calc.mesNome} · base: média do período {fmtDia(dataInicio)} a{' '}
            {fmtDia(dataFim)} ({calc.diasSel} dias operados)
            {temFiltroFilial ? ` · ${rotuloFilial}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-2xl font-extrabold text-[#6a1228] tabular-nums">
            {brl0.format(calc.projecao)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-[#2e6073] font-semibold">
            projeção de fechamento
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-2 space-y-3">
        {/* Barra: acumulado vs projeção */}
        <div>
          <div className="flex justify-between text-[11px] text-[#2e6073] mb-1">
            <span>
              Acumulado até {fmtDia(calc.ontem)}:{' '}
              <b className="text-[#6a1228]">{brl0.format(calc.acum)}</b> ({calc.diasMes} dias
              operados)
            </span>
            <span>{pctPreenchido.toFixed(0)}% da projeção</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-[#a7c5c9]/30 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${pctPreenchido}%`, background: VINHO }}
            />
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
            <div className="w-8 h-8 rounded-lg bg-[#6a1228]/10 text-[#6a1228] flex items-center justify-center shrink-0">
              <CalendarRange className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                {brl2.format(calc.mediaSel)}
              </div>
              <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                Média diária (base)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
            <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                {calc.diasRestantes}
              </div>
              <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                Dias restantes (até {fmtDia(calc.fimMes)})
              </div>
            </div>
          </div>

          {!temFiltroFilial ? (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
              <div className="w-8 h-8 rounded-lg bg-[#912b45]/10 text-[#912b45] flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                  {brl0.format(calc.projSD)}
                </div>
                <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                  Projeção Santo Disco
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
              <div className="w-8 h-8 rounded-lg bg-[#6a1228]/10 text-[#6a1228] flex items-center justify-center shrink-0">
                <CalendarRange className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                  {brl2.format(calc.mediaSel)}
                </div>
                <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                  Média por dia operado
                </div>
              </div>
            </div>
          )}

          {!temFiltroFilial ? (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
              <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
                <UtensilsCrossed className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                  {brl0.format(calc.projSPZ)}
                </div>
                <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                  Projeção Spazio
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
              <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
                <CalendarClock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                  {fmtDia(calc.ontem)} → {fmtDia(calc.fimMes)}
                </div>
                <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                  Janela da projeção
                </div>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
