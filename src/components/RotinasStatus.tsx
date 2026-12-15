import { useEffect, useState, useMemo } from 'react'
import {
  CheckCircle2,
  AlertCircle,
  Clock,
  PauseCircle,
  RefreshCw,
  Store,
  Calculator,
  Download,
  UtensilsCrossed,
  ShoppingBasket,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Card, CardContent } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

type Status = 'ok' | 'atrasada' | 'pausada' | 'aguardando'

interface Rotina {
  id: string
  nome: string
  horario: string
  tooltip: string
  icone: React.ReactNode
  status: Status
  detalhe: string
}

function diaBRT(d = new Date()): string {
  const s = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  const [dd, mm, yyyy] = s.split('/')
  return `${yyyy}-${mm}-${dd}`
}

function ontemBRT(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return diaBRT(d)
}

function brt(utcDateStr: string | undefined): string {
  if (!utcDateStr) return ''
  return new Date(utcDateStr).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
}

function minutosDesde(utcDateStr: string): number {
  return Math.floor((Date.now() - new Date(utcDateStr).getTime()) / 60000)
}

export default function RotinasStatus() {
  const [state, setState] = useState<{
    capturaSD?: string
    capturaSPZ?: string
    dreSD?: string
    dreSPZ?: string
    bancoSD?: string
    bancoSPZ?: string
    f360?: string
    ifood?: string
    loading: boolean
  }>({ loading: true })

  const load = async () => {
    setState((s) => ({ ...s, loading: true }))
    try {
      const ontem = ontemBRT()
      const slug = (f: string) => f.toLowerCase().replace(' ', '-')
      const [sd, spz, dreSD, dreSPZ, bancoSD, bancoSPZ, f360, ifood] = await Promise.all([
        pb.collection('vendas').getList(1, 1, {
          filter: `lote_id = 'vendas-${slug('Santo Disco')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('vendas').getList(1, 1, {
          filter: `lote_id = 'vendas-${slug('Spazio')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('lancamentos').getList(1, 1, {
          filter: `lote_id = 'dre-vendas-${slug('Santo Disco')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('lancamentos').getList(1, 1, {
          filter: `lote_id = 'dre-vendas-${slug('Spazio')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('lancamentos').getList(1, 1, {
          filter: `lote_id = 'banco-vendas-${slug('Santo Disco')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('lancamentos').getList(1, 1, {
          filter: `lote_id = 'banco-vendas-${slug('Spazio')}-${ontem}'`,
          sort: '-created',
          requestKey: null,
        }),
        pb.collection('recebiveis').getList(1, 1, { sort: '-created', requestKey: null }),
        pb.collection('ifood_fin_events').getList(1, 1, { sort: '-created', requestKey: null }),
      ])
      setState({
        capturaSD: sd.items[0]?.created,
        capturaSPZ: spz.items[0]?.created,
        dreSD: dreSD.items[0]?.created,
        dreSPZ: dreSPZ.items[0]?.created,
        bancoSD: bancoSD.items[0]?.created,
        bancoSPZ: bancoSPZ.items[0]?.created,
        f360: f360.items[0]?.created,
        ifood: ifood.items[0]?.created,
        loading: false,
      })
    } catch (e) {
      console.error('RotinasStatus: erro ao carregar', e)
      setState((s) => ({ ...s, loading: false }))
    }
  }

  useEffect(() => {
    load()
    const t = setInterval(load, 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [])

  const rotinas: Rotina[] = useMemo(() => {
    const hoje = diaBRT()
    const minAgora = new Date().getUTCHours() * 60 + new Date().getUTCMinutes()
    const janela = (h: number, m = 0) => h * 60 + m + 180 // BRT → UTC

    const capturaStatus = (created?: string): { status: Status; detalhe: string } => {
      if (created && created.startsWith(hoje))
        return { status: 'ok', detalhe: `capturado às ${brt(created)}` }
      if (minAgora >= janela(6)) return { status: 'atrasada', detalhe: 'sem captura de D-1 hoje' }
      return { status: 'aguardando', detalhe: 'aguardando 06h' }
    }
    const dreStatus = (created?: string): { status: Status; detalhe: string } => {
      if (created && created.startsWith(hoje))
        return { status: 'ok', detalhe: `consolidado às ${brt(created)}` }
      if (minAgora >= janela(7)) return { status: 'atrasada', detalhe: 'sem consolidação hoje' }
      return { status: 'aguardando', detalhe: 'aguardando 07h' }
    }
    const f360Status = (created?: string): { status: Status; detalhe: string } => {
      if (created && minutosDesde(created) <= 26 * 60)
        return { status: 'ok', detalhe: `pull às ${brt(created)}` }
      return { status: 'atrasada', detalhe: 'sem pull nas últimas 26h' }
    }
    const ifoodStatus = (created?: string): { status: Status; detalhe: string } => {
      if (!created) return { status: 'pausada', detalhe: 'sem eventos' }
      const dias = Math.floor(minutosDesde(created) / 1440)
      return { status: 'pausada', detalhe: `último evento há ${dias}d` }
    }

    const cSD = capturaStatus(state.capturaSD)
    const cSPZ = capturaStatus(state.capturaSPZ)
    const dSD = dreStatus(state.dreSD)
    const dSPZ = dreStatus(state.dreSPZ)

    const capturaOk = cSD.status === 'ok' && cSPZ.status === 'ok'
    const dreOk = dSD.status === 'ok' && dSPZ.status === 'ok'

    return [
      {
        id: 'captura',
        nome: 'Captura Mogo',
        horario: '06:00',
        tooltip:
          'Captura diária das vendas no Mogo Gourmet (relatórios 58/4/3/117) das 2 filiais → coleção vendas. ' +
          `Santo Disco: ${cSD.detalhe}. Spazio: ${cSPZ.detalhe}.`,
        icone: <Store className="w-4 h-4" />,
        status: capturaOk ? 'ok' : cSD.status === 'ok' || cSPZ.status === 'ok' ? 'ok' : cSD.status,
        detalhe: capturaOk
          ? '2/2 filiais'
          : cSD.status === 'ok' || cSPZ.status === 'ok'
            ? '1/2 filiais'
            : cSD.detalhe,
      },
      {
        id: 'dre',
        nome: 'Consolidador DRE',
        horario: '07h · 10h',
        tooltip:
          'Consolida D-1 em lancamentos: DRE por conta×modalidade + perna banco (PIX liquidado na conta). ' +
          `Santo Disco: ${dSD.detalhe}. Spazio: ${dSPZ.detalhe}. Banco: ${brt(state.bancoSD || state.bancoSPZ)}.`,
        icone: <Calculator className="w-4 h-4" />,
        status: dreOk ? 'ok' : dSD.status === 'ok' || dSPZ.status === 'ok' ? 'ok' : dSD.status,
        detalhe: dreOk
          ? '2/2 filiais'
          : dSD.status === 'ok' || dSPZ.status === 'ok'
            ? '1/2 filiais'
            : dSD.detalhe,
      },
      {
        id: 'f360',
        nome: 'Pull F360',
        horario: '09:30',
        tooltip:
          'Puxa do F360: parcelas de cartões (venda+liquidação), títulos e movimentos bancários (Pluggy) → recebiveis/movimentos_extrato.',
        icone: <Download className="w-4 h-4" />,
        ...f360Status(state.f360),
      },
      {
        id: 'ifood',
        nome: 'iFood Financeiro',
        horario: 'sob demanda',
        tooltip:
          'Eventos financeiros do iFood (repasses, comissões, promoções) via API oficial — ingestão manual/mensal enquanto a homologação avança.',
        icone: <UtensilsCrossed className="w-4 h-4" />,
        ...ifoodStatus(state.ifood),
      },
    ]
  }, [state])

  const chipMercearia = (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-stone-100 border border-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-500"
      title="Mercearia — varredura horária do Dropbox (contas/boletos → lançamentos pendentes). Cron suspenso enquanto o projeto está em desenvolvimento."
    >
      <ShoppingBasket className="w-3 h-3" /> Mercearia pausada
    </span>
  )

  const badge = (status: Status, detalhe: string) => {
    switch (status) {
      case 'ok':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            <CheckCircle2 className="w-3 h-3" /> OK {detalhe.startsWith('2/2') ? '' : detalhe}
          </span>
        )
      case 'atrasada':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
            <AlertCircle className="w-3 h-3" /> Atrasada
          </span>
        )
      case 'aguardando':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
            <Clock className="w-3 h-3" /> Na fila
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 border border-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-500">
            <PauseCircle className="w-3 h-3" /> Pausada
          </span>
        )
    }
  }

  return (
    <Card className="border-[#a7c5c9] bg-white shadow-2xs">
      <CardContent className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#6a1228]">Rotinas Diárias</h3>
            {chipMercearia}
          </div>
          {state.loading ? (
            <RefreshCw className="w-3.5 h-3.5 text-[#2e6073] animate-spin" />
          ) : (
            <button
              onClick={load}
              title="Recarregar"
              className="text-[#2e6073] hover:text-[#6a1228] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <TooltipProvider delayDuration={200}>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {rotinas.map((r) => (
              <Tooltip key={r.id}>
                <TooltipTrigger asChild>
                  <div className="rounded-xl border border-[#a7c5c9]/60 bg-[#f6f1ea]/40 px-3 py-2.5 hover:bg-[#f6f1ea]/90 transition-colors cursor-help">
                    <div className="flex items-center justify-between">
                      <div className="w-7 h-7 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center">
                        {r.icone}
                      </div>
                      <span className="text-[9px] font-bold uppercase tracking-wide text-[#2e6073] bg-[#a7c5c9]/30 rounded px-1.5 py-0.5">
                        {r.horario}
                      </span>
                    </div>
                    <div className="text-[13px] font-bold text-[#6a1228] mt-1.5 truncate">
                      {r.nome}
                    </div>
                    <div className="mt-1">{badge(r.status, r.detalhe)}</div>
                  </div>
                </TooltipTrigger>
                <TooltipContent
                  side="bottom"
                  className="max-w-[280px] bg-[#6a1228] border-none text-[#f6f1ea] text-[11px] leading-relaxed"
                >
                  {r.tooltip}
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        </TooltipProvider>
      </CardContent>
    </Card>
  )
}
