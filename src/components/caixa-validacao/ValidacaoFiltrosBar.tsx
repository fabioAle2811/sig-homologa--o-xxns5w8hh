import React from 'react'
import { Filter, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { ValidacaoFiltros } from '@/hooks/use-validacao-caixa'
import type { BranchOption, CaixaFilial } from '@/types/caixa'
import { fetchActiveBranches } from '@/services/branch'

interface ValidacaoFiltrosBarProps {
  filtros: ValidacaoFiltros
  setFiltros: React.Dispatch<React.SetStateAction<ValidacaoFiltros>>
  filiais?: BranchOption[]
  disabled?: boolean
}

export const ValidacaoFiltrosBar: React.FC<ValidacaoFiltrosBarProps> = ({
  filtros,
  setFiltros,
  filiais: filiaisProp,
  disabled = false,
}) => {
  const [internalFiliais, setInternalFiliais] = React.useState<BranchOption[]>([])

  React.useEffect(() => {
    if (filiaisProp && filiaisProp.length > 0) {
      setInternalFiliais(filiaisProp)
      return
    }
    let active = true
    fetchActiveBranches()
      .then((list) => {
        if (active) setInternalFiliais(list)
      })
      .catch((err) => {
        console.error('[ValidacaoFiltrosBar] Erro ao carregar filiais:', err)
      })
    return () => {
      active = false
    }
  }, [filiaisProp])

  const filiaisList = filiaisProp && filiaisProp.length > 0 ? filiaisProp : internalFiliais

  const handleFilialChange = (val: string) => {
    setFiltros((prev) => ({
      ...prev,
      filial: val as 'todas' | CaixaFilial,
    }))
  }

  const handleDataDeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFiltros((prev) => ({
      ...prev,
      dataDe: e.target.value,
    }))
  }

  const handleDataAteChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFiltros((prev) => ({
      ...prev,
      dataAte: e.target.value,
    }))
  }

  const handleLimparFiltros = () => {
    setFiltros({
      filial: 'todas',
      dataDe: '',
      dataAte: '',
    })
  }

  const hasFiltrosAtivos =
    filtros.filial !== 'todas' || Boolean(filtros.dataDe) || Boolean(filtros.dataAte)

  return (
    <div className="bg-white p-4 rounded-xl border border-[#a7c5c9] shadow-2xs space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2e6073]">
        <Filter className="w-3.5 h-3.5" />
        <span>Filtros</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
        {/* Filial */}
        <div className="space-y-1.5">
          <Label htmlFor="filtro-filial" className="text-xs font-medium text-[#44403C]">
            Filial
          </Label>
          <Select value={filtros.filial} onValueChange={handleFilialChange} disabled={disabled}>
            <SelectTrigger id="filtro-filial" className="h-10 text-sm bg-white">
              <SelectValue placeholder="Todas as filiais" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas as filiais</SelectItem>
              {filiaisList.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Data Inicial */}
        <div className="space-y-1.5">
          <Label htmlFor="filtro-data-de" className="text-xs font-medium text-[#44403C]">
            Data de
          </Label>
          <Input
            id="filtro-data-de"
            type="date"
            value={filtros.dataDe || ''}
            onChange={handleDataDeChange}
            disabled={disabled}
            className="h-10 text-sm bg-white"
          />
        </div>

        {/* Data Final */}
        <div className="space-y-1.5">
          <Label htmlFor="filtro-data-ate" className="text-xs font-medium text-[#44403C]">
            Data até
          </Label>
          <Input
            id="filtro-data-ate"
            type="date"
            value={filtros.dataAte || ''}
            onChange={handleDataAteChange}
            disabled={disabled}
            className="h-10 text-sm bg-white"
          />
        </div>

        {/* Limpar Filtros */}
        <div className="flex items-center">
          {hasFiltrosAtivos && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLimparFiltros}
              disabled={disabled}
              className="h-10 text-xs text-[#2e6073] hover:text-[#6a1228] hover:bg-[#f6f1ea] w-full sm:w-auto"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Limpar filtros
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
