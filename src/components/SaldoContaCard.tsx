import { useEffect, useState } from 'react'
import { Loader2, Wallet, AlertCircle } from 'lucide-react'
import pb from '@/lib/pocketbase/client'

/**
 * Saldo da conta no extrato (fonte: API Saldo/Extrato do Sicredi).
 *
 * Por que existe: o F360 (via Pluggy) não expõe saldo em nenhum endpoint
 * (provado 18/10). O saldo vem do pull `scripts/sicredi_extrato_pull.py`,
 * que grava na coleção `saldos_conta`; a rota GET /backend/v1/saldos-conta
 * entrega por conta para a tela.
 *
 * Comportamento sem dado: não ocupa espaço (retorna null) — a tela continua
 * idêntica para contas que ainda não têm saldo sincronizado (ex.: antes da
 * adesão Sicredi sair).
 */

interface SaldoConta {
  conta_id: string
  conta_nome: string
  saldo_atual: number | null
  saldo_conta_corrente: number | null
  saldo_retido: number | null
  saldo_bloqueio_judicial: number | null
  limite_cheque_especial: number | null
  saldo_ultimo_movimento: number | null
  data_ultimo_movimento: string
  consultado_em: string
  fonte: string
}

function fmtBRL(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/** '2026-11-12T18:55:00Z' -> '12/11 15:55' (GMT-3 na exibição) */
function fmtQuando(iso: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    const br = new Date(d.getTime() - 3 * 60 * 60 * 1000) // base é UTC
    const dd = String(br.getUTCDate()).padStart(2, '0')
    const mm = String(br.getUTCMonth() + 1).padStart(2, '0')
    const hh = String(br.getUTCHours()).padStart(2, '0')
    const mi = String(br.getUTCMinutes()).padStart(2, '0')
    return `${dd}/${mm} ${hh}:${mi}`
  } catch {
    return ''
  }
}

function fmtData(iso: string): string {
  if (!iso) return ''
  const s = iso.slice(0, 10)
  const [y, m, d] = s.split('-')
  return y && m && d ? `${d}/${m}` : s
}

export function SaldoContaCard({ contaId }: { contaId: string }) {
  const [saldo, setSaldo] = useState<SaldoConta | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string>('')

  useEffect(() => {
    if (!contaId) {
      setSaldo(null)
      return
    }
    let cancelado = false
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        // pb.send resolve a baseURL do backend e carrega o auth do SDK —
        // um fetch() relativo bate no domínio do front e não acha a rota.
        const j = await pb.send<{ success: boolean; error?: string; saldos: SaldoConta[] }>(
          '/backend/v1/saldos-conta',
          { method: 'GET', requestKey: null },
        )
        if (cancelado) return
        if (!j?.success) {
          setErro(j?.error || 'falha ao ler saldo')
          setSaldo(null)
          return
        }
        const achado = (j.saldos || []).find((s) => s.conta_id === contaId)
        setSaldo(achado || null)
      } catch (e) {
        if (!cancelado) setErro(String(e).slice(0, 120))
      } finally {
        if (!cancelado) setCarregando(false)
      }
    })()
    return () => {
      cancelado = true
    }
  }, [contaId])

  if (carregando && !saldo) {
    return (
      <div className="space-y-1.5 w-full lg:w-auto shrink-0">
        <span className="text-xs font-semibold text-[#1b0714] flex items-center gap-1.5">
          <Wallet className="w-3.5 h-3.5 text-[#b8aab4]" />
          Saldo no extrato
        </span>
        <div className="h-11 min-h-[44px] flex items-center gap-2 px-3 rounded-md border border-[#b8aab4] bg-[#f6f1ea] text-xs text-[#b8aab4]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Consultando…
        </div>
      </div>
    )
  }

  // sem saldo sincronizado para esta conta: não ocupa espaço
  if (!saldo) {
    if (erro) {
      return (
        <div className="space-y-1.5 w-full lg:w-auto shrink-0">
          <span className="text-xs font-semibold text-[#1b0714] flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-[#b8aab4]" />
            Saldo no extrato
          </span>
          <div className="h-11 min-h-[44px] flex items-center gap-1.5 px-3 rounded-md border border-[#DC2626]/30 bg-[#FEE2E2] text-xs text-[#DC2626]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate" title={erro}>
              Indisponível
            </span>
          </div>
        </div>
      )
    }
    return null
  }

  const negativo = (saldo.saldo_atual ?? 0) < 0
  const bloqueado = (saldo.saldo_retido ?? 0) + (saldo.saldo_bloqueio_judicial ?? 0)

  return (
    <div className="space-y-1.5 w-full lg:w-auto shrink-0">
      <span className="text-xs font-semibold text-[#1b0714] flex items-center gap-1.5">
        <Wallet className="w-3.5 h-3.5 text-[#b8aab4]" />
        Saldo no extrato
      </span>
      <div
        className="h-11 min-h-[44px] flex items-center gap-2 px-3 rounded-md border border-[#b8aab4] bg-white"
        title={`Fonte: ${saldo.fonte || 'Sicredi API'} · saldo do último movimento ${fmtBRL(
          saldo.saldo_ultimo_movimento,
        )} em ${fmtData(saldo.data_ultimo_movimento)}`}
      >
        <span
          className={`font-mono text-sm font-bold tabular-nums ${
            negativo ? 'text-[#DC2626]' : 'text-[#15803D]'
          }`}
        >
          {fmtBRL(saldo.saldo_atual)}
        </span>
        <span className="text-[10px] leading-tight text-[#b8aab4] whitespace-nowrap">
          <span className="block">extrato {fmtData(saldo.data_ultimo_movimento) || '—'}</span>
          <span className="block">lido {fmtQuando(saldo.consultado_em)}</span>
        </span>
        {bloqueado > 0 && (
          <span
            className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1 py-0.5 whitespace-nowrap"
            title={`Retido ${fmtBRL(saldo.saldo_retido)} · Bloqueio judicial ${fmtBRL(
              saldo.saldo_bloqueio_judicial,
            )}`}
          >
            {fmtBRL(bloqueado)} bloq.
          </span>
        )}
      </div>
    </div>
  )
}

export default SaldoContaCard
