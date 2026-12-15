import React from 'react'
import { Badge } from '@/components/ui/badge'

interface ValidacaoHeaderProps {
  totalPendentes: number
}

export const ValidacaoHeader: React.FC<ValidacaoHeaderProps> = ({ totalPendentes }) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Validação de Caixa</h1>
          <Badge
            variant="secondary"
            className="bg-primary/10 text-primary border border-primary/30 font-semibold px-2.5 py-0.5 text-xs"
          >
            {totalPendentes} {totalPendentes === 1 ? 'pendente' : 'pendentes'}
          </Badge>
        </div>
        <p className="text-sm text-foreground/70 mt-1">Movimentações pendentes de lançamento</p>
      </div>
    </div>
  )
}
