import React, { useEffect } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface RecorrenciaSelectProps {
  value: string
  onChange: (value: string) => void
  habilitaRecorrencia: boolean
  disabled?: boolean
  loading?: boolean
  error?: boolean
  onBlockedChange?: (blocked: boolean) => void
}

export function RecorrenciaSelect({
  value,
  onChange,
  habilitaRecorrencia,
  disabled = false,
  loading = false,
  error = false,
  onBlockedChange,
}: RecorrenciaSelectProps) {
  const isBlocked = value === 'Sempre' && !habilitaRecorrencia

  useEffect(() => {
    onBlockedChange?.(isBlocked)
  }, [isBlocked, onBlockedChange])

  return (
    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
      <div className="h-6 flex items-center">
        <Label htmlFor="header-recorrencia" className="text-xs font-semibold text-stone-700">
          Recorrência
        </Label>
      </div>

      <Select
        value={value}
        onValueChange={(val) => {
          if (val) {
            onChange(val)
          }
        }}
        disabled={disabled || loading}
      >
        <SelectTrigger
          id="header-recorrencia"
          aria-label="Recorrência"
          className={cn(
            'min-h-[44px] text-xs bg-white',
            disabled && 'disabled:cursor-not-allowed disabled:opacity-60',
          )}
        >
          <div className="flex items-center gap-2 truncate">
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-400 shrink-0" />}
            <SelectValue placeholder="Selecione..." />
          </div>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Nao se repete" className="min-h-[44px] text-xs">
            Nao se repete
          </SelectItem>
          <SelectItem value="Mais de uma vez" className="min-h-[44px] text-xs">
            Mais de uma vez
          </SelectItem>
          <SelectItem
            value="Sempre"
            disabled={!habilitaRecorrencia}
            aria-disabled={!habilitaRecorrencia}
            className="min-h-[44px] text-xs"
          >
            <span>Sempre</span>
            {!habilitaRecorrencia && (
              <span className="ml-1 text-[11px] text-muted-foreground/45 dark:text-muted-foreground/40 font-normal">
                (o que é isto)
              </span>
            )}
          </SelectItem>
        </SelectContent>
      </Select>

      {error ? (
        <p className="text-[11px] text-muted-foreground/45 dark:text-muted-foreground/40 font-normal leading-tight pt-0.5">
          Não foi possível carregar as contas
        </p>
      ) : (
        isBlocked && (
          <div className="space-y-0.5 pt-0.5">
            <p className="text-[11px] text-muted-foreground/45 dark:text-muted-foreground/40 font-normal leading-tight">
              Esta conta não aceita recorrência "Sempre". Escolha outra conta, habilite-a no Plano
              de Contas ou mude a recorrência.
            </p>
            <div>
              <a
                href="/plano-contas"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center min-h-[44px] text-xs font-medium text-primary underline underline-offset-2 hover:opacity-80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 rounded-xs"
              >
                Habilitar no Plano de Contas
              </a>
            </div>
          </div>
        )
      )}
    </div>
  )
}
