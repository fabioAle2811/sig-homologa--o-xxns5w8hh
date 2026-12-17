// LoteResumoLateral — alertas, validações, resumo geral e datas da lateral
// (Onda 3b, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam no LancamentoLote.
import type { ComboboxOption, GridLine, HeaderState } from './tipos'
import { formatCurrency, formatIsoToDateShort } from './utilitarios'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import React from 'react'
import type { DataAtipicaResult } from '@/lib/data-atipica'

export interface LoteResumoLateralProps {
  batchTotal: number
  combinedFavorecidosOptions: ComboboxOption[]
  dataAtipicaInfo: DataAtipicaResult | { isAtipica: boolean; dataBr: string; diferencaDias: number }
  divergenceInfo: { refValue: number; hasDivergence: boolean; divergenceDiff: number }
  filteredContasPagamentoOptions: ComboboxOption[]
  header: HeaderState
  knownFavorecidosRef: React.RefObject<Map<string, ComboboxOption>>
  lines: GridLine[]
  panelValidations: { isValid: boolean; errors: string[]; avisos: string[] }
  rawContasPagamento: {
    id: string
    nome: string
    tipo: string
    dia_vencimento?: number
    dia_fechamento?: number
    filiais?: string[]
  }[]
}

export function LoteResumoLateral({
  batchTotal,
  combinedFavorecidosOptions,
  dataAtipicaInfo,
  divergenceInfo,
  filteredContasPagamentoOptions,
  header,
  knownFavorecidosRef,
  lines,
  panelValidations,
  rawContasPagamento,
}: LoteResumoLateralProps) {
  return (
    <>
      {/* Alerta de Data Atípica (não bloqueante) — limiar de 180 dias / >6 meses */}
      {dataAtipicaInfo.isAtipica && (
        <div
          role="alert"
          aria-live="polite"
          className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex items-start gap-2 text-amber-900"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-[11px] leading-tight">
            <span className="font-semibold block text-amber-950 mb-0.5">
              Data atípica detectada
            </span>
            <span>
              A data informada (
              <strong className="font-semibold text-amber-950">
                {dataAtipicaInfo.dataBr || header.data}
              </strong>
              ) está a mais de seis meses ({dataAtipicaInfo.diferencaDias} dias) de distância de
              hoje. Por favor, confirme que a data é intencional antes de salvar.
            </span>
          </div>
        </div>
      )}

      {/* Alerta de Divergência de Valor (não bloqueante) */}
      {divergenceInfo.hasDivergence && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex items-start gap-2 text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-[11px] leading-tight">
            <span className="font-semibold block text-amber-950 mb-0.5">Divergência de valor</span>
            <span>
              O total informado ({formatCurrency(batchTotal)}) difere do documento original (
              {formatCurrency(divergenceInfo.refValue)} — diferença de{' '}
              {formatCurrency(divergenceInfo.divergenceDiff)}).
            </span>
          </div>
        </div>
      )}

      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-800">
          Resumo do Lançamento
        </h3>
        <p className="text-[11px] text-stone-500">Simulação ao vivo das parcelas e dados</p>
      </div>

      {/* Validações ao vivo (indicadores inline não-bloqueantes) */}
      <div className="bg-white border border-stone-200/80 rounded-lg p-2.5 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600">
            Validações
          </span>
          {panelValidations.isValid ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              Tudo válido
            </span>
          ) : (
            <span className="text-[10px] font-medium text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
              {panelValidations.errors.length}{' '}
              {panelValidations.errors.length === 1 ? 'pendência' : 'pendências'}
            </span>
          )}
        </div>

        {(!panelValidations.isValid ||
          (panelValidations.avisos && panelValidations.avisos.length > 0)) && (
          <ul className="space-y-1 pt-1 border-t border-stone-100">
            {panelValidations.errors.map((err, idx) => (
              <li
                key={`panel-val-err-${idx}`}
                className="flex items-start gap-1.5 text-[11px] text-amber-800 leading-tight"
              >
                <span className="text-amber-500 font-bold shrink-0">•</span>
                <span>{err}</span>
              </li>
            ))}
            {panelValidations.avisos &&
              panelValidations.avisos.map((aviso, idx) => (
                <li
                  key={`panel-val-aviso-${idx}`}
                  className="flex items-start gap-1.5 text-[11px] text-amber-900/90 leading-tight bg-amber-50/60 p-1.5 rounded border border-amber-200/70"
                >
                  <AlertTriangle
                    className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="flex-1">
                    <span className="font-semibold text-amber-950 text-[10px] uppercase tracking-wide mr-1">
                      Aviso consultivo:
                    </span>
                    <span>{aviso}</span>
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>

      {/* General summary */}
      <div className="bg-white border border-stone-200/80 rounded-lg p-2 space-y-1 text-xs">
        <div className="flex justify-between items-start gap-2 py-0.5">
          <span className="text-[11px] text-stone-500 font-medium">Descrição:</span>
          <span
            className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
            title={lines[0]?.descricao?.trim() || 'Lançamento em Lote'}
          >
            {lines[0]?.descricao?.trim() || 'Lançamento em Lote'}
          </span>
        </div>
        <div className="flex justify-between items-start gap-2 py-0.5">
          <span className="text-[11px] text-stone-500 font-medium">Favorecido:</span>
          <span
            className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
            title={(() => {
              const favId = (header.favorecido || lines[0]?.favorecido || '').trim()
              if (!favId) return '—'
              const opt =
                combinedFavorecidosOptions.find((o) => o?.value === favId) ||
                knownFavorecidosRef.current.get(favId)
              return opt?.label || favId
            })()}
          >
            {(() => {
              const favId = (header.favorecido || lines[0]?.favorecido || '').trim()
              if (!favId) return '—'
              const opt =
                combinedFavorecidosOptions.find((o) => o?.value === favId) ||
                knownFavorecidosRef.current.get(favId)
              return opt?.label || favId
            })()}
          </span>
        </div>
        <div className="flex justify-between items-start gap-2 py-0.5">
          <span className="text-[11px] text-stone-500 font-medium">Conta:</span>
          <span
            className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
            title={
              header.conta_pagamento
                ? filteredContasPagamentoOptions.find((o) => o.value === header.conta_pagamento)
                    ?.label ||
                  rawContasPagamento.find((c) => c.id === header.conta_pagamento)?.nome ||
                  header.conta_pagamento
                : '—'
            }
          >
            {header.conta_pagamento
              ? filteredContasPagamentoOptions.find((o) => o.value === header.conta_pagamento)
                  ?.label ||
                rawContasPagamento.find((c) => c.id === header.conta_pagamento)?.nome ||
                header.conta_pagamento
              : '—'}
          </span>
        </div>
        <div className="flex justify-between items-baseline gap-2 pt-1 border-t border-stone-100">
          <span className="text-[11px] text-stone-500 font-medium">Valor Total:</span>
          <span className="font-mono font-bold text-stone-900 text-sm">
            {formatCurrency(batchTotal)}
          </span>
        </div>
        {/* Datas */}
        <div className="pt-1 border-t border-stone-100 space-y-0.5 text-[11px]">
          <div className="flex justify-between text-stone-600 py-0.5">
            <span>Competência:</span>
            <span className="font-mono font-medium text-stone-800">
              {formatIsoToDateShort(header.data) || '—'}
            </span>
          </div>
          <div className="flex justify-between text-stone-600 py-0.5">
            <span>Vencimento:</span>
            <span className="font-mono font-medium text-stone-800">
              {formatIsoToDateShort(header.vencimento_lote) || '—'}
            </span>
          </div>
          <div className="flex justify-between text-stone-600 py-0.5">
            <span>Pagamento:</span>
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
              Em aberto
            </span>
          </div>
        </div>{' '}
      </div>
    </>
  )
}
