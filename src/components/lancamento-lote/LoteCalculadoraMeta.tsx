// LoteCalculadoraMeta — calculadora "atingir total da NF" (19/12/2026).
// Decisões do dono: a meta é o total da NF (do XML; digitada quando não há XML); a
// redistribuição segue a proporção atual dos itens; o centavo que sobra vai para o maior
// item; mostra a prévia antes de aplicar na grade; só funciona sem parcela paga/conciliada.
import type { GridLine } from './tipos'
import { distribuirMetaProporcional, formatCurrency, parseCurrencyBR } from './utilitarios'
import { Calculator, ChevronDown } from 'lucide-react'
import React, { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface LoteCalculadoraMetaProps {
  lines: GridLine[]
  batchTotal: number
  /** Total da NF vindo do XML/rascunho, quando houver. */
  metaSugerida: number | null
  /** Motivo do bloqueio (parcela paga ou conciliada); vazio = liberada. */
  motivoBloqueio: string
  onAplicar: (novosValores: Record<string, number>) => void
}

export function LoteCalculadoraMeta({
  lines,
  batchTotal,
  metaSugerida,
  motivoBloqueio,
  onAplicar,
}: LoteCalculadoraMetaProps) {
  const [aberta, setAberta] = useState(false)
  const [metaTexto, setMetaTexto] = useState('')
  const [previa, setPrevia] = useState<number[] | null>(null)
  const [erro, setErro] = useState('')

  // A meta acompanha o total da NF quando ele chega (importação do XML).
  useEffect(() => {
    if (typeof metaSugerida === 'number' && metaSugerida > 0) {
      setMetaTexto(formatCurrency(metaSugerida))
    }
  }, [metaSugerida])

  // Qualquer mudança na grade invalida a prévia.
  const assinatura = lines.map((l) => `${l.id}:${l.valor_total_num}`).join('|')
  useEffect(() => {
    setPrevia(null)
  }, [assinatura])

  const meta = useMemo(() => parseCurrencyBR(metaTexto.trim()) ?? 0, [metaTexto])
  const diferenca = Math.round((meta - batchTotal) * 100) / 100

  const calcular = () => {
    setErro('')
    if (!(meta > 0)) {
      setErro('Informe o total da NF.')
      return
    }
    const r = distribuirMetaProporcional(
      lines.map((l) => l.valor_total_num || 0),
      meta,
    )
    if (!r) {
      setErro('Preencha o valor dos itens antes: a divisão segue a proporção atual.')
      return
    }
    setPrevia(r)
  }

  const aplicar = () => {
    if (!previa) return
    const novos: Record<string, number> = {}
    lines.forEach((l, i) => {
      novos[l.id] = previa[i]
    })
    onAplicar(novos)
    setPrevia(null)
  }

  return (
    <div className="bg-white border border-stone-200/80 rounded-lg text-xs">
      <button
        type="button"
        onClick={() => setAberta((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left"
        aria-expanded={aberta}
      >
        <span className="flex items-center gap-1.5 font-semibold text-stone-800">
          <Calculator className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
          Atingir total da NF
        </span>
        <ChevronDown
          className={cn('w-3.5 h-3.5 text-stone-500 transition-transform', aberta && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {aberta && (
        <div className="px-2.5 pb-2.5 space-y-2 border-t border-stone-100 pt-2">
          {motivoBloqueio ? (
            <p className="text-[11px] text-stone-500">{motivoBloqueio}</p>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Input
                  value={metaTexto}
                  onChange={(e) => setMetaTexto(e.target.value)}
                  onBlur={() => {
                    if (meta > 0) setMetaTexto(formatCurrency(meta))
                  }}
                  inputMode="decimal"
                  placeholder="Total da NF"
                  aria-label="Total da NF"
                  className="h-8 text-xs font-mono text-right"
                />
                <Button type="button" size="sm" className="h-8" onClick={calcular}>
                  Calcular
                </Button>
              </div>
              <p className="text-[11px] text-stone-500">
                Grade: {formatCurrency(batchTotal)}
                {meta > 0 && diferenca !== 0 && (
                  <>
                    {' '}
                    · diferença{' '}
                    <span className={diferenca > 0 ? 'text-emerald-700' : 'text-red-700'}>
                      {diferenca > 0 ? '+' : '−'}
                      {formatCurrency(Math.abs(diferenca))}
                    </span>
                  </>
                )}
              </p>
              {erro && <p className="text-[11px] text-red-700">{erro}</p>}

              {previa && (
                <div className="space-y-1.5">
                  <ul className="max-h-40 overflow-y-auto divide-y divide-stone-100">
                    {lines.map((l, i) => (
                      <li key={l.id} className="flex items-center justify-between gap-2 py-1">
                        <span className="truncate text-stone-700" title={l.descricao}>
                          {l.descricao || `Item ${i + 1}`}
                        </span>
                        <span className="shrink-0 font-mono text-[11px]">
                          <span className="text-stone-400">
                            {formatCurrency(l.valor_total_num || 0)}
                          </span>
                          {' → '}
                          <span className="text-stone-900">{formatCurrency(previa[i])}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8"
                      onClick={() => setPrevia(null)}
                    >
                      Cancelar
                    </Button>
                    <Button type="button" size="sm" className="h-8" onClick={aplicar}>
                      Aplicar na grade
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
