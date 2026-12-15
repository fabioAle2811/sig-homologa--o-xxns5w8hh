import React, { useState, useEffect, useMemo } from 'react'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  FILIAIS_RATEIO,
  FilialRateio,
  RateioPercentualItem,
  calcularParcelasRateio,
  validarPercentuaisRateio,
  buscarRateioPadraoPorConta,
} from '@/services/lancamentosRateio'

// Aliases para satisfazer tanto as chamadas com os nomes descritos na task quanto o service real
export const validarSomaPercentuais = validarPercentuaisRateio
export const buscarRateioPadrao = buscarRateioPadraoPorConta

export interface RateioBlocoProps {
  conta?: string
  valorTotal?: number
  data?: string
  descricao?: string
  contaPagamento?: string
  observacao?: string
  ativo?: boolean
  percentuais?: Record<string, number>
  onToggleChange?: (ativo: boolean) => void
  onPercentuaisChange?: (percentuais: Record<string, number>) => void
  readOnlyIndicator?: boolean
  incompatibleFiliais?: string[]
  /** Layout compacto: usado quando o bloco divide a faixa com o quadro de parcelas. */
  compacto?: boolean
}

const DEFAULT_PERCENTUAIS: Record<FilialRateio, number> = {
  'Santo Disco': 33.33,
  Spazio: 33.33,
  BSide: 33.34,
}

/**
 * Cores por filial — usadas na barra de proporção e no marcador.
 * Apenas apresentação: nunca entram em cálculo nem em persistência.
 */
const CORES_FILIAL: Record<string, string> = {
  'Santo Disco': '#dc2626',
  Spazio: '#2563eb',
  BSide: '#a16207',
}

export const RateioBloco: React.FC<RateioBlocoProps> = ({
  conta = '',
  valorTotal = 0,
  ativo = false,
  percentuais = {},
  onToggleChange = () => {},
  onPercentuaisChange = () => {},
  readOnlyIndicator = false,
  incompatibleFiliais = [],
  compacto = false,
}): React.JSX.Element => {
  const [editedManually, setEditedManually] = useState<boolean>(false)
  const [loadingPadrao, setLoadingPadrao] = useState<boolean>(false)

  // Quando ativo vira true ou quando conta muda enquanto ativo é true:
  // se editedManually for false, buscarRateioPadrao com conta
  useEffect(() => {
    if (readOnlyIndicator || !ativo) {
      return
    }

    if (editedManually) {
      return
    }

    let isSubscribed = true

    const carregar = async (): Promise<void> => {
      setLoadingPadrao(true)
      try {
        if (!conta) {
          if (isSubscribed) {
            onPercentuaisChange({ ...DEFAULT_PERCENTUAIS })
          }
          return
        }

        const records = await buscarRateioPadrao(conta)
        if (!isSubscribed) return

        if (records && records.length > 0) {
          const novos: Record<string, number> = { ...DEFAULT_PERCENTUAIS }
          for (const item of records) {
            novos[item.filial] = Number(item.percentual) || 0
          }
          onPercentuaisChange(novos)
        } else {
          onPercentuaisChange({ ...DEFAULT_PERCENTUAIS })
        }
      } catch {
        if (isSubscribed) {
          onPercentuaisChange({ ...DEFAULT_PERCENTUAIS })
        }
      } finally {
        if (isSubscribed) {
          setLoadingPadrao(false)
        }
      }
    }

    void carregar()

    return () => {
      isSubscribed = false
    }
  }, [ativo, conta, editedManually, onPercentuaisChange])

  // Monta lista de itens filial + percentual para os cálculos
  const parcelasInput: RateioPercentualItem[] = useMemo(() => {
    return FILIAIS_RATEIO.map((filial) => ({
      filial,
      percentual: percentuais[filial] ?? 0,
    }))
  }, [percentuais])

  // Cálculo ao vivo com calcularParcelasRateio usando valorTotal
  const parcelasCalculadas = useMemo(() => {
    return calcularParcelasRateio(Number(valorTotal) || 0, parcelasInput)
  }, [valorTotal, parcelasInput])

  // Validação ao vivo da soma dos percentuais
  const erroSoma = useMemo(() => {
    return validarSomaPercentuais(parcelasInput)
  }, [parcelasInput])

  const somaPercentuais = useMemo(() => {
    const soma = parcelasInput.reduce((acc, curr) => acc + (Number(curr.percentual) || 0), 0)
    return Math.round(soma * 100) / 100
  }, [parcelasInput])

  const handlePercentualChange = (filial: FilialRateio, rawVal: string): void => {
    setEditedManually(true)
    const cleaned = rawVal.replace(',', '.')
    const num = parseFloat(cleaned)
    const sanitizedNum = isNaN(num) ? 0 : Math.min(100, Math.max(0, num))
    const updated: Record<string, number> = {
      ...percentuais,
      [filial]: sanitizedNum,
    }
    onPercentuaisChange(updated)
  }

  if (readOnlyIndicator) {
    return (
      <div className="rounded-lg border bg-card p-4 text-card-foreground shadow-sm space-y-4 my-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="toggle-rateio" className="text-sm font-medium cursor-default">
            Ratear entre filiais
          </Label>
          <Switch id="toggle-rateio" checked={true} disabled={true} />
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------
  // Modo compacto: cabe ao lado do quadro de parcelas.
  // Sem card externo (o container já é o card), padding mínimo,
  // linhas finas e a coluna de valor alinhada à direita.
  // ---------------------------------------------------------------
  if (compacto) {
    return (
      <div className="flex flex-col">
        <div className="px-2.5 py-1.5 bg-stone-100/70 border-b border-stone-200/70 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 whitespace-nowrap">
              Ratear filiais
            </span>
            {erroSoma && (
              <span
                className="text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 whitespace-nowrap"
                title={erroSoma}
              >
                {somaPercentuais.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] text-stone-500 font-medium">
              {ativo ? 'ativo' : 'inativo'}
            </span>
            <Switch
              id="toggle-rateio"
              checked={ativo}
              onCheckedChange={onToggleChange}
              disabled={loadingPadrao}
              className="scale-90"
            />
          </div>
        </div>

        {!ativo ? (
          <div className="flex-1 flex items-center justify-center px-3 py-6">
            <p className="text-[11px] text-stone-400 text-center leading-snug">
              Ligue o rateio para dividir
              <br />o total entre as filiais.
            </p>
          </div>
        ) : (
          <div className="px-2.5 py-1.5 space-y-1">
            <div className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-wider text-stone-400 pb-0.5">
              <span className="flex-1">Filial</span>
              <span className="w-[68px] text-right">%</span>
              <span className="w-[86px] text-right">Valor</span>
            </div>

            {FILIAIS_RATEIO.map((filial) => {
              const valorParcela = parcelasCalculadas.find((p) => p.filial === filial)?.valor ?? 0
              const formattedValor = valorParcela.toLocaleString('pt-BR', {
                style: 'currency',
                currency: 'BRL',
              })
              const isIncompatible = incompatibleFiliais.includes(filial)
              const cor = CORES_FILIAL[filial] || '#78716c'
              const percAtual = Number(percentuais[filial] ?? 0)

              return (
                <div
                  key={filial}
                  className={`flex items-center gap-2 px-1 py-[3px] rounded ${
                    isIncompatible ? 'bg-destructive/10 border border-destructive/40' : ''
                  }`}
                >
                  <span
                    className={`flex-1 min-w-0 flex items-center gap-1.5 text-[11px] font-medium truncate ${
                      isIncompatible ? 'text-destructive font-semibold' : 'text-stone-700'
                    }`}
                    title={filial}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: cor }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{filial}</span>
                    <span className="flex-1 h-[3px] rounded-full bg-stone-200/70 overflow-hidden min-w-[10px]">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(0, percAtual))}%`,
                          backgroundColor: cor,
                        }}
                      />
                    </span>
                  </span>

                  <div className="w-[68px] shrink-0 relative">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      disabled={loadingPadrao}
                      value={percentuais[filial] !== undefined ? percentuais[filial] : ''}
                      onChange={(e) => handlePercentualChange(filial, e.target.value)}
                      aria-label={`Percentual da filial ${filial}`}
                      className={`h-6 pl-1 pr-4 text-[11px] text-right font-mono ${
                        isIncompatible
                          ? 'border-destructive/60 focus-visible:ring-destructive text-destructive'
                          : ''
                      }`}
                    />
                    <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] text-stone-400 pointer-events-none">
                      %
                    </span>
                  </div>

                  <span
                    className={`w-[86px] shrink-0 text-[11px] font-mono font-semibold text-right tabular-nums ${
                      isIncompatible ? 'text-destructive' : 'text-stone-800'
                    }`}
                  >
                    {formattedValor}
                  </span>
                </div>
              )
            })}

            {erroSoma && (
              <p className="text-[10px] text-destructive font-medium pt-0.5">{erroSoma}</p>
            )}
          </div>
        )}

        <div className="px-2.5 py-1.5 border-t border-stone-200/70 bg-stone-50/60 flex items-center justify-between gap-2">
          <span className="text-[10px] text-stone-500 font-medium">
            {erroSoma
              ? 'Soma deve ser 100%'
              : `${somaPercentuais.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}% · fecha`}
          </span>
          <span className="text-[11px] font-mono font-bold text-stone-900 tabular-nums">
            {(Number(valorTotal) || 0).toLocaleString('pt-BR', {
              style: 'currency',
              currency: 'BRL',
            })}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-card p-4 text-card-foreground shadow-sm space-y-4 my-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="toggle-rateio" className="text-sm font-medium cursor-pointer">
          Ratear entre filiais
        </Label>
        <Switch
          id="toggle-rateio"
          checked={ativo}
          onCheckedChange={onToggleChange}
          disabled={loadingPadrao}
        />
      </div>

      {ativo && (
        <div className="space-y-4 pt-2 border-t">
          <div className="space-y-3">
            {FILIAIS_RATEIO.map((filial) => {
              const valorParcela = parcelasCalculadas.find((p) => p.filial === filial)?.valor ?? 0
              const formattedValor = valorParcela.toLocaleString('pt-BR', {
                style: 'currency',
                currency: 'BRL',
              })
              const isIncompatible = incompatibleFiliais.includes(filial)

              return (
                <div
                  key={filial}
                  className={`flex items-center justify-between gap-4 px-2 py-1.5 rounded-md transition-colors ${
                    isIncompatible
                      ? 'bg-destructive/10 border border-destructive/40 text-destructive'
                      : ''
                  }`}
                >
                  <span
                    className={`text-sm font-medium w-28 truncate ${
                      isIncompatible ? 'text-destructive font-semibold' : ''
                    }`}
                    title={filial}
                  >
                    {filial}
                  </span>
                  <div className="flex items-center gap-2 flex-1 max-w-[160px]">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      disabled={loadingPadrao}
                      value={percentuais[filial] !== undefined ? percentuais[filial] : ''}
                      onChange={(e) => handlePercentualChange(filial, e.target.value)}
                      className={`h-8 text-right font-mono ${
                        isIncompatible
                          ? 'border-destructive/60 focus-visible:ring-destructive text-destructive'
                          : ''
                      }`}
                    />
                    <span
                      className={`text-sm ${
                        isIncompatible ? 'text-destructive' : 'text-muted-foreground'
                      }`}
                    >
                      %
                    </span>
                  </div>
                  <div
                    className={`text-sm font-mono font-medium text-right min-w-[100px] ${
                      isIncompatible ? 'text-destructive' : ''
                    }`}
                  >
                    {formattedValor}
                  </div>
                </div>
              )
            })}
          </div>

          {erroSoma && <p className="text-xs text-destructive font-medium">{erroSoma}</p>}
        </div>
      )}
    </div>
  )
}

export default RateioBloco
