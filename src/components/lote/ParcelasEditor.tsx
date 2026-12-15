import React, { useState, useEffect, useRef, type JSX, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ToastAction } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import { Calculator, AlertCircle, FileSpreadsheet, RefreshCw } from 'lucide-react'

export interface ParcelaItem {
  index: number
  dueDate: string
  competenceDate: string
  value: number | string
}

export interface ParcelasEditorProps {
  parcelas: ParcelaItem[]
  totalLote: number
  onValueChange: (index: number, val: string) => void
  onCompetenceDateChange: (index: number, val: string) => void
  onDueDateChange: (index: number, val: string) => void
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
}

function parseCurrencyNumber(val: number | string): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0
  }
  if (!val) return 0
  const cleaned = val.replace(/[^\d,-]/g, '').replace(',', '.')
  const parsed = parseFloat(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

function formatBRL(val: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val)
}

function formatInputValue(val: number | string): string {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '0,00'
    return val.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }
  return val ?? ''
}

export function ParcelasEditor({
  parcelas,
  totalLote,
  onValueChange,
  onCompetenceDateChange,
  onDueDateChange,
  isLoading = false,
  error = null,
  onRetry,
}: ParcelasEditorProps): JSX.Element {
  const { toast } = useToast()

  const [typedValues, setTypedValues] = useState<Set<number>>(() => new Set<number>())
  const [typedCompetences, setTypedCompetences] = useState<Set<number>>(() => new Set<number>())
  const [typedDueDates, setTypedDueDates] = useState<Set<number>>(() => new Set<number>())

  const [mostrouNotaPreservados, setMostrouNotaPreservados] = useState<boolean>(false)

  const prevCountRef = useRef<number>(parcelas.length)

  useEffect((): void => {
    if (parcelas.length !== prevCountRef.current) {
      setTypedValues(new Set<number>())
      setTypedCompetences(new Set<number>())
      setTypedDueDates(new Set<number>())
      setMostrouNotaPreservados(false)
      prevCountRef.current = parcelas.length
    }
  }, [parcelas.length])

  useEffect((): void => {
    if (error) {
      try {
        toast({
          variant: 'destructive',
          title: 'Erro ao processar parcelas',
          description: 'Ocorreu uma falha ao carregar ou atualizar as parcelas.',
          action: onRetry ? (
            <ToastAction altText="Tentar novamente" onClick={onRetry}>
              Tentar novamente
            </ToastAction>
          ) : undefined,
        })
      } catch {
        // Silencioso em caso de falha de despache
      }
    }
  }, [error, onRetry, toast])

  const handleValueInputChange = (index: number, e: ChangeEvent<HTMLInputElement>): void => {
    try {
      setTypedValues((prev) => {
        const next = new Set<number>(prev)
        next.add(index)
        return next
      })
      onValueChange(index, e.target.value)
    } catch {
      // Isolamento de erros no callback
    }
  }

  const handleCompetenceInputChange = (index: number, e: ChangeEvent<HTMLInputElement>): void => {
    try {
      setTypedCompetences((prev) => {
        const next = new Set<number>(prev)
        next.add(index)
        return next
      })
      onCompetenceDateChange(index, e.target.value)
    } catch {
      // Isolamento de erros no callback
    }
  }

  const handleDueDateInputChange = (index: number, e: ChangeEvent<HTMLInputElement>): void => {
    try {
      setTypedDueDates((prev) => {
        const next = new Set<number>(prev)
        next.add(index)
        return next
      })
      onDueDateChange(index, e.target.value)
    } catch {
      // Isolamento de erros no callback
    }
  }

  const handleRecalcular = (): void => {
    try {
      const totalCount = parcelas.length
      if (totalCount === 0) return

      const allTyped = parcelas.every((p) => typedValues.has(p.index))
      if (allTyped) {
        setMostrouNotaPreservados(typedValues.size > 0)
        return
      }

      let somaDigitados = 0
      parcelas.forEach((p) => {
        if (typedValues.has(p.index)) {
          somaDigitados += parseCurrencyNumber(p.value)
        }
      })

      const restante = Math.max(0, totalLote - somaDigitados)
      const naoDigitados = parcelas.filter((p) => !typedValues.has(p.index))

      if (naoDigitados.length > 0) {
        const restanteCentavos = Math.round(restante * 100)
        const valorBaseCentavos = Math.floor(restanteCentavos / naoDigitados.length)
        const restoCentavos = restanteCentavos - valorBaseCentavos * naoDigitados.length

        naoDigitados.forEach((p, idx) => {
          const isUltimo = idx === naoDigitados.length - 1
          const centavosDestaParcela = valorBaseCentavos + (isUltimo ? restoCentavos : 0)
          const valorFinal = centavosDestaParcela / 100
          const formatted = valorFinal.toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
          onValueChange(p.index, formatted)
        })
      }

      const houvePreservacao =
        typedValues.size > 0 || typedCompetences.size > 0 || typedDueDates.size > 0
      setMostrouNotaPreservados(houvePreservacao)

      toast({
        title: 'Recálculo concluído',
        description: 'Os valores não editados foram redistribuídos com sucesso.',
      })
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro no recálculo',
        description: 'Não foi possível recalcular os valores das parcelas.',
      })
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4 w-full">
        <div className="flex items-center justify-between pb-2 border-b">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-11 w-32" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-11 w-16" />
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="h-11 w-20" />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-6 pt-3 border-t">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-6 w-32" />
        </div>
      </div>
    )
  }

  if (!parcelas || parcelas.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 text-center border rounded-lg bg-card text-card-foreground">
        <FileSpreadsheet className="w-12 h-12 text-muted-foreground/45 mb-3" />
        <h3 className="text-base font-semibold text-foreground">Nenhuma parcela</h3>
        <p className="text-sm text-muted-foreground/45 mt-1">Adicione parcelas para continuar</p>
      </div>
    )
  }

  const somaValoresExibidos = parcelas.reduce((acc, p) => acc + parseCurrencyNumber(p.value), 0)
  const diferenca = Math.round((somaValoresExibidos - totalLote) * 100) / 100
  const diferencaNaoZero = Math.abs(diferenca) >= 0.005

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b">
        <div>
          <h3 className="text-base font-medium">Parcelamento do Lote</h3>
          {mostrouNotaPreservados && (
            <p className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 mt-0.5">
              <AlertCircle className="w-3.5 h-3.5" />
              Valores editados preservados
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleRecalcular}
          aria-label="Recalcular parcelas preservando edições manuais"
          className="min-h-[44px] min-w-[44px] px-4 gap-2 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
        >
          <Calculator className="w-4 h-4" />
          <span>Recalcular</span>
        </Button>
      </div>

      <div className="overflow-x-auto border rounded-lg">
        {/* CABECALHO NO PADRAO GRAFITE (Fabio, 21/11). Antes: `bg-muted/40` —
            opacidade que NAO existe no CSS gerado (mesma familia de
            `bg-muted/15`, `/50`, `/60`, `text-background/70`) — e
            `text-muted-foreground`, um cinza. Resultado: a faixa de cabecalho
            simplesmente nao aparecia, e os rotulos ficavam cinza sobre o branco
            do cartao. `.grafite-head` poe tinta + Papel e ainda forca
            `color: inherit` nos filhos. */}
        <table className="grafite-head w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2.5 px-3 text-left font-medium w-16">Parcela</th>
              <th className="py-2.5 px-3 text-left font-medium min-w-[140px]">Vencimento</th>
              <th className="py-2.5 px-3 text-left font-medium min-w-[140px]">Competência</th>
              <th className="py-2.5 px-3 text-left font-medium min-w-[140px]">Valor</th>
              <th className="py-2.5 px-3 text-right font-medium w-24">Percentual</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {parcelas.map((parcela) => {
              const numVal = parseCurrencyNumber(parcela.value)
              const percentual = totalLote > 0 ? (numVal / totalLote) * 100 : 0
              const percentualStr = `${percentual.toFixed(1)}%`

              return (
                <tr key={parcela.index} className="hover:bg-muted/20 transition-colors">
                  <td className="py-2 px-3 font-medium text-foreground">#{parcela.index + 1}</td>
                  <td className="py-2 px-3">
                    <Input
                      type="date"
                      value={parcela.dueDate}
                      onChange={(e) => handleDueDateInputChange(parcela.index, e)}
                      className="min-h-[44px] placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
                      aria-label={`Vencimento da parcela ${parcela.index + 1}`}
                    />
                  </td>
                  <td className="py-2 px-3">
                    <Input
                      type="date"
                      value={parcela.competenceDate}
                      onChange={(e) => handleCompetenceInputChange(parcela.index, e)}
                      className="min-h-[44px] placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
                      aria-label={`Competência da parcela ${parcela.index + 1}`}
                    />
                  </td>
                  <td className="py-2 px-3">
                    <Input
                      type="text"
                      value={formatInputValue(parcela.value)}
                      onChange={(e) => handleValueInputChange(parcela.index, e)}
                      placeholder="0,00"
                      className="min-h-[44px] placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
                      aria-label={`Valor da parcela ${parcela.index + 1}`}
                    />
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                    {percentualStr}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 p-3 bg-muted/20 rounded-lg border">
        <div className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40">
          Toque para editar os valores, vencimentos ou competências individualmente.
        </div>
        <div className="flex items-center gap-6 ml-auto text-sm">
          <div>
            <span className="text-muted-foreground mr-2">Total:</span>
            <span className="font-semibold text-foreground">{formatBRL(somaValoresExibidos)}</span>
          </div>
          <div>
            <span className="text-muted-foreground mr-2">Diferença:</span>
            <span
              className={`font-semibold ${
                diferencaNaoZero ? 'text-destructive font-bold' : 'text-muted-foreground'
              }`}
            >
              {formatBRL(diferenca)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
