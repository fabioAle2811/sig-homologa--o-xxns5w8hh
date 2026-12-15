import React from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldAlert, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface SemAcessoProps {
  titulo?: string
  mensagem?: string
}

export default function SemAcesso({
  titulo = 'Acesso Restrito',
  mensagem = 'Você não tem acesso a este módulo.',
}: SemAcessoProps) {
  const navigate = useNavigate()

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4 py-12 animate-in fade-in duration-200">
      <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mb-4">
        <ShieldAlert className="w-8 h-8" />
      </div>
      <h2 className="text-xl md:text-2xl font-bold text-foreground tracking-tight">{titulo}</h2>
      <p className="text-sm md:text-base text-muted-foreground mt-2 max-w-md">{mensagem}</p>
      <div className="mt-6 flex items-center gap-3">
        <Button
          onClick={() => navigate('/')}
          className="bg-[hsl(152_62%_38%)] text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs"
        >
          <ArrowLeft className="w-4 h-4" /> Voltar para a Visão Geral
        </Button>
      </div>
    </div>
  )
}
