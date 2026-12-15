import { useState } from 'react'
import { Calendar as CalendarIcon, Building2, SlidersHorizontal, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import type { PeriodoPreset, F360Filters } from '@/services/dashboard-f360'

interface FiltrosBarProps {
  filters: F360Filters
  onChange: (updated: Partial<F360Filters>) => void
  filiaisDisponiveis: { id: string; nome: string }[]
  loading?: boolean
}

const PRESETS: { id: PeriodoPreset; label: string }[] = [
  { id: 'acumulado_30', label: 'Acumulado 30 dias' },
  { id: 'este_mes', label: 'Este mês' },
  { id: 'mes_passado', label: 'Mês passado' },
  { id: 'ultimos_7', label: 'Últimos 7 dias' },
  { id: 'personalizado', label: 'Personalizado' },
]

export function DashboardFiltrosBar({
  filters,
  onChange,
  filiaisDisponiveis,
  loading,
}: FiltrosBarProps) {
  const [customDe, setCustomDe] = useState(filters.dataInicio)
  const [customAte, setCustomAte] = useState(filters.dataFim)
  const [popoverOpen, setPopoverOpen] = useState(false)

  const handleApplyCustom = () => {
    if (customDe && customAte) {
      onChange({
        preset: 'personalizado',
        dataInicio: customDe,
        dataFim: customAte,
      })
      setPopoverOpen(false)
    }
  }

  return (
    <div className="bg-white border border-[#a7c5c9] rounded-xl p-3 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
      {/* Seletor de Empresa/Filial */}
      <div className="flex items-center gap-2 min-w-[240px]">
        <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
          <Building2 className="w-4 h-4" />
        </div>
        <div className="flex-1">
          <label className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider block mb-0.5">
            Empresa
          </label>
          <Select
            value={filters.filial || 'Todas'}
            onValueChange={(val) => onChange({ filial: val === 'Todas' ? '' : val })}
            disabled={loading}
          >
            <SelectTrigger className="h-8 text-xs font-semibold text-[#6a1228] border-[#a7c5c9] bg-white focus:ring-[#2e6073]">
              <SelectValue placeholder="Todas as empresas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todas" className="text-xs font-medium">
                Todas as empresas
              </SelectItem>
              {filiaisDisponiveis.map((f) => (
                <SelectItem key={f.id} value={f.id} className="text-xs">
                  {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Presets de Período estilo F360 */}
      <div className="flex flex-wrap items-center gap-1.5 justify-end">
        <span className="text-[11px] font-semibold text-[#2e6073] mr-1 hidden lg:inline-flex items-center gap-1">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Período:
        </span>

        {PRESETS.map((p) => {
          const isActive = filters.preset === p.id

          if (p.id === 'personalizado') {
            return (
              <Popover key={p.id} open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant={isActive ? 'default' : 'outline'}
                    size="sm"
                    className={`h-7 px-2.5 text-xs font-medium transition-all ${
                      isActive
                        ? 'bg-[#6a1228] text-white hover:bg-[#520e1e] border-[#6a1228]'
                        : 'border-[#a7c5c9] text-[#2e6073] hover:bg-[#2e6073]/10 hover:text-[#2e6073]'
                    }`}
                  >
                    <CalendarIcon className="w-3 h-3 mr-1" />
                    {p.label}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-80 p-3 bg-white border border-[#a7c5c9] shadow-md"
                  align="end"
                >
                  <div className="space-y-3">
                    <div className="text-xs font-bold text-[#6a1228]">Intervalo Personalizado</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-[#2e6073] font-semibold block mb-1">
                          Início
                        </label>
                        <Input
                          type="date"
                          value={customDe}
                          onChange={(e) => setCustomDe(e.target.value)}
                          className="h-8 text-xs border-[#a7c5c9]"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-[#2e6073] font-semibold block mb-1">
                          Fim
                        </label>
                        <Input
                          type="date"
                          value={customAte}
                          onChange={(e) => setCustomAte(e.target.value)}
                          className="h-8 text-xs border-[#a7c5c9]"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1 border-t border-[#a7c5c9]/40">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setPopoverOpen(false)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 text-xs bg-[#2e6073] hover:bg-[#234c5b] text-white"
                        onClick={handleApplyCustom}
                        disabled={!customDe || !customAte}
                      >
                        <Check className="w-3 h-3 mr-1" />
                        Aplicar
                      </Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            )
          }

          return (
            <Button
              key={p.id}
              type="button"
              variant={isActive ? 'default' : 'outline'}
              size="sm"
              onClick={() => onChange({ preset: p.id })}
              disabled={loading}
              className={`h-7 px-2.5 text-xs font-medium transition-all ${
                isActive
                  ? 'bg-[#6a1228] text-white hover:bg-[#520e1e] border-[#6a1228] shadow-2xs'
                  : 'border-[#a7c5c9] text-[#2e6073] hover:bg-[#2e6073]/10 hover:text-[#2e6073]'
              }`}
            >
              {p.label}
            </Button>
          )
        })}
      </div>
    </div>
  )
}
