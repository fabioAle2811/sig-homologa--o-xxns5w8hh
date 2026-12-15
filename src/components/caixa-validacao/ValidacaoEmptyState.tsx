import React from 'react'
import { Inbox } from 'lucide-react'

export const ValidacaoEmptyState: React.FC = () => {
  return (
    <div className="bg-white rounded-xl border border-[#a7c5c9] p-12 text-center shadow-2xs flex flex-col items-center justify-center max-w-xl mx-auto my-6">
      <div className="w-14 h-14 rounded-full bg-[#f6f1ea] flex items-center justify-center text-[#2e6073] mb-4">
        <Inbox className="w-7 h-7" />
      </div>
      <h3 className="text-base font-bold text-[#6a1228] mb-1">Nenhuma movimentação pendente</h3>
      <p className="text-xs text-[#2e6073] max-w-sm leading-relaxed">
        Quando a atendente lançar despesas no caixa, elas aparecem aqui para validação
      </p>
    </div>
  )
}
