import { useState } from 'react'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { migrarEmpresasFiliais } from '@/services/filiais'
import { useToast } from '@/hooks/use-toast'

interface FiliaisMigrationBannerProps {
  pendingCount: number
  onSuccess: () => Promise<void>
}

export function FiliaisMigrationBanner({ pendingCount, onSuccess }: FiliaisMigrationBannerProps) {
  const { toast } = useToast()
  const [dismissed, setDismissed] = useState(false)
  const [migrating, setMigrating] = useState(false)

  if (dismissed || pendingCount <= 0) return null

  const handleMigrar = async () => {
    setMigrating(true)
    try {
      const res = await migrarEmpresasFiliais()
      toast({
        title: 'Migração concluída',
        description: `${res.criados} filiais criadas, ${res.ja_existentes} já existentes, ${res.ignorados} ignoradas.`,
      })
      await onSuccess()
      setDismissed(true)
    } catch (err) {
      console.error('Erro na migração de empresas para filiais:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível migrar as empresas',
        description: 'Verifique sua conexão ou tente novamente.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleMigrar}
            className="text-white border-white/30 hover:bg-white/10"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setMigrating(false)
    }
  }

  return (
    <div
      role="region"
      aria-label="Alerta de migração pendente"
      className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-foreground flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-200"
    >
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-foreground">Migração pendente</h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            Existem empresas que ainda não são filiais ({pendingCount}{' '}
            {pendingCount === 1 ? 'empresa pendente' : 'empresas pendentes'}).
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setDismissed(true)}
          disabled={migrating}
          className="h-9 text-xs border-border"
        >
          Dispensar
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={handleMigrar}
          disabled={migrating}
          className="h-9 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 shadow-sm min-w-[130px]"
        >
          {migrating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Migrando...
            </>
          ) : (
            'Migrar empresas'
          )}
        </Button>
      </div>
    </div>
  )
}
