import React, { useCallback } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'

export interface DateRangeNavProps {
  dataDe: string
  dataAte: string
  onDeChange: (val: string) => void
  onAteChange: (val: string) => void
  disabled?: boolean
  className?: string
}

function getTodayStr(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function shiftDay(dateStr: string, delta: number): string {
  if (!dateStr) {
    const today = new Date()
    today.setDate(today.getDate() + delta)
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  const d = new Date(`${dateStr}T12:00:00`)
  d.setDate(d.getDate() + delta)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function DateRangeNav({
  dataDe,
  dataAte,
  onDeChange,
  onAteChange,
  disabled = false,
  className,
}: DateRangeNavProps) {
  const goPrevDay = useCallback(() => {
    if (disabled) return
    const baseDe = dataDe || dataAte || getTodayStr()
    const baseAte = dataAte || dataDe || getTodayStr()
    const newDe = shiftDay(baseDe, -1)
    const newAte = shiftDay(baseAte, -1)
    onDeChange(newDe)
    onAteChange(newAte)
  }, [disabled, dataDe, dataAte, onDeChange, onAteChange])

  const goNextDay = useCallback(() => {
    if (disabled) return
    const baseDe = dataDe || dataAte || getTodayStr()
    const baseAte = dataAte || dataDe || getTodayStr()
    const newDe = shiftDay(baseDe, 1)
    const newAte = shiftDay(baseAte, 1)
    onDeChange(newDe)
    onAteChange(newAte)
  }, [disabled, dataDe, dataAte, onDeChange, onAteChange])

  const goToday = useCallback(() => {
    if (disabled) return
    const t = getTodayStr()
    onDeChange(t)
    onAteChange(t)
  }, [disabled, onDeChange, onAteChange])

  return (
    <div
      className={
        className ||
        'flex flex-wrap sm:flex-nowrap items-end justify-start sm:justify-end gap-3 w-full lg:w-auto'
      }
    >
      {/* Data De */}
      <div className="date-nav-de-col space-y-1.5 w-full sm:w-[9.5rem] shrink-0">
        <Label
          htmlFor="data-de"
          className="date-nav-label text-xs font-semibold text-[#6a1228] flex items-center gap-1.5"
        >
          <Calendar className="w-3.5 h-3.5 text-[#2e6073]" />
          De
        </Label>
        <Input
          id="data-de"
          type="date"
          value={dataDe}
          onChange={(e) => onDeChange(e.target.value)}
          disabled={disabled}
          className="date-nav-input h-11 min-h-[44px] w-full sm:w-[9.5rem] border-border bg-white focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
        />
      </div>

      {/* Data Até */}
      <div className="date-nav-ate-col space-y-1.5 w-full sm:w-[9.5rem] shrink-0">
        <Label
          htmlFor="data-ate"
          className="date-nav-label text-xs font-semibold text-foreground flex items-center gap-1.5"
        >
          <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
          Até
        </Label>
        <Input
          id="data-ate"
          type="date"
          value={dataAte}
          onChange={(e) => onAteChange(e.target.value)}
          disabled={disabled}
          className="date-nav-input h-11 min-h-[44px] w-full sm:w-[9.5rem] border-border bg-white focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
        />
      </div>

      {/* Navegação por dia (padrão F360): concilia-se um dia por vez inline */}
      <div className="date-nav-actions-col flex flex-col justify-end shrink-0">
        <div className="date-nav-actions-wrapper flex items-center gap-1.5 h-11">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={goPrevDay}
            disabled={disabled}
            title="Dia anterior"
            aria-label="Dia anterior"
            className="date-nav-btn date-nav-prev h-9 min-h-[36px] w-9 sm:w-10 text-xs font-medium border-border text-foreground hover:bg-muted/30 px-0 justify-center shrink-0"
          >
            <ChevronLeft className="w-4 h-4 text-foreground" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={goToday}
            disabled={disabled}
            className="date-nav-btn date-nav-today h-9 min-h-[36px] text-xs font-semibold border-border text-primary hover:bg-muted/30 px-3 shrink-0"
          >
            Hoje
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={goNextDay}
            disabled={disabled}
            title="Dia seguinte"
            aria-label="Dia seguinte"
            className="date-nav-btn date-nav-next h-9 min-h-[36px] w-9 sm:w-10 text-xs font-medium border-border text-foreground hover:bg-muted/30 px-0 justify-center shrink-0"
          >
            <ChevronRight className="w-4 h-4 text-foreground" />
          </Button>
        </div>
      </div>
    </div>
  )
}

export default DateRangeNav
