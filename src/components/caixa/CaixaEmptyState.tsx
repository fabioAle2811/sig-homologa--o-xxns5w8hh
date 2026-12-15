import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Unlock, Store } from 'lucide-react'
import type { CaixaFilial } from '@/types/caixa'

interface CaixaEmptyStateProps {
  filial: CaixaFilial
  onAbrirCaixa: () => void
}

export const CaixaEmptyState: React.FC<CaixaEmptyStateProps> = ({ filial, onAbrirCaixa }) => {
  return (
    <Card className="border-[#E7E5E4] shadow-2xs bg-white">
      <CardContent className="py-16 px-6 flex flex-col items-center justify-center text-center max-w-lg mx-auto">
        <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4 shadow-xs">
          <Store className="w-8 h-8" />
        </div>

        <h3 className="text-xl font-bold tracking-tight text-foreground">Nenhum caixa aberto</h3>

        <p className="text-sm text-foreground/70 mt-2 leading-relaxed">
          Não há nenhuma sessão de caixa aberta para a filial{' '}
          <strong className="text-foreground font-semibold">{filial}</strong> no momento. Realize a
          contagem física inicial de cédulas para começar o turno.
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
          <Button
            onClick={onAbrirCaixa}
            className="h-11 px-6 bg-primary hover:bg-[#731e34] text-primary-foreground font-medium text-sm gap-2 shadow-xs min-h-[44px] focus-visible:ring-2"
          >
            <Unlock className="w-4 h-4" />
            <span>Abrir Caixa</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
export default CaixaEmptyState
