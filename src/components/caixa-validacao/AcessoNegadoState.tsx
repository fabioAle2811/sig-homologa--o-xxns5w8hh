import React from 'react'
import { ShieldAlert } from 'lucide-react'

export const AcessoNegadoState: React.FC = () => {
  return (
    <div className="bg-white rounded-xl border border-[#a7c5c9] p-12 text-center shadow-2xs flex flex-col items-center justify-center max-w-md mx-auto my-12">
      <div className="w-14 h-14 rounded-full bg-[#FEF2F2] flex items-center justify-center text-[#DC2626] mb-4">
        <ShieldAlert className="w-7 h-7" />
      </div>
      <h2 className="text-lg font-bold text-[#6a1228] mb-1">Acesso restrito</h2>
      <p className="text-xs text-[#2e6073] max-w-xs leading-relaxed">
        Esta tela é exclusiva do financeiro e da gerência
      </p>
    </div>
  )
}
