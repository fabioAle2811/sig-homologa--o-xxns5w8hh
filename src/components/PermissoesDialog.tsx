import { useState, useEffect, useCallback } from 'react'
import { Shield, Loader2, RefreshCw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import type { Usuario } from '@/types/usuario'
import {
  MODULOS,
  NIVEIS,
  MODULO_LABELS,
  NIVEL_LABELS,
  type Modulo,
  type Nivel,
  type Permissao,
} from '@/types/permissoes'
import {
  fetchPermissoesUsuario,
  upsertPermissao,
  getDefaultPermissoes,
} from '@/services/permissoes'

interface PermissoesDialogProps {
  user: Usuario | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}

export function PermissoesDialog({ user, open, onOpenChange, onSaved }: PermissoesDialogProps) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [permissoesMap, setPermissoesMap] = useState<Record<Modulo, Nivel>>(() =>
    getDefaultPermissoes(user?.role),
  )
  const [recordsMap, setRecordsMap] = useState<Partial<Record<Modulo, string>>>({})

  const loadData = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    const defaults = getDefaultPermissoes(user.role)
    try {
      const records: Permissao[] = await fetchPermissoesUsuario(user.id)
      const nextMap = { ...defaults }
      const nextRecs: Partial<Record<Modulo, string>> = {}

      if (records && records.length > 0) {
        for (const r of records) {
          if (r.modulo && r.nivel) {
            nextMap[r.modulo] = r.nivel
            nextRecs[r.modulo] = r.id
          }
        }
      }

      setPermissoesMap(nextMap)
      setRecordsMap(nextRecs)
    } catch (err) {
      console.error('[PermissoesDialog] Erro ao carregar permissões', err)
      setPermissoesMap(defaults)
      toast({
        title: 'Não foi possível carregar as permissões do usuário.',
        action: (
          <Button variant="outline" size="sm" onClick={loadData} className="border-border">
            Tentar novamente
          </Button>
        ) as unknown as Parameters<typeof toast>[0]['action'],
      })
    } finally {
      setLoading(false)
    }
  }, [user, toast])

  useEffect(() => {
    if (open && user?.id) {
      loadData()
    }
  }, [open, user?.id, loadData])

  const handleNivelChange = (modulo: Modulo, nivel: Nivel) => {
    setPermissoesMap((prev) => ({
      ...prev,
      [modulo]: nivel,
    }))
  }

  const handleSave = async () => {
    if (!user?.id || saving) return
    setSaving(true)

    try {
      // Salva cada módulo sequencialmente ou via Promise.all
      const promises = MODULOS.map((modulo) => {
        const nivel = permissoesMap[modulo] || 'sem_acesso'
        const existingId = recordsMap[modulo]
        return upsertPermissao(user.id, modulo, nivel, existingId)
      })

      const updatedRecords = await Promise.all(promises)
      const updatedRecsMap: Partial<Record<Modulo, string>> = {}
      for (const rec of updatedRecords) {
        if (rec.modulo) {
          updatedRecsMap[rec.modulo] = rec.id
        }
      }
      setRecordsMap(updatedRecsMap)

      toast({
        title: 'Permissões atualizadas com sucesso.',
      })
      onSaved?.()
      onOpenChange(false)
    } catch (err) {
      console.error('[PermissoesDialog] Erro ao salvar permissões', err)
      toast({
        title: 'Não foi possível salvar as alterações. Tente novamente.',
        action: (
          <Button variant="outline" size="sm" onClick={handleSave} className="border-border">
            Tentar novamente
          </Button>
        ) as unknown as Parameters<typeof toast>[0]['action'],
      })
    } finally {
      setSaving(false)
    }
  }

  if (!user) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border">
        <DialogHeader className="pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[hsl(152_62%_38%_/_0.15)] text-[hsl(152_62%_38%)] flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <DialogTitle className="text-[1.125rem] font-bold text-foreground">
                Permissões de Acesso
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {user.name} ({user.email}) — Perfil:{' '}
                <span className="font-semibold">{user.role}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <Loader2 className="w-6 h-6 animate-spin text-[hsl(152_62%_38%)]" />
            <p className="text-sm text-muted-foreground">Carregando permissões...</p>
          </div>
        ) : (
          <div className="py-4">
            <div className="rounded-lg border border-border overflow-hidden bg-background">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-muted/60 border-b border-border select-none">
                    <th className="px-4 py-3 font-semibold text-xs text-muted-foreground uppercase tracking-wider">
                      Módulo
                    </th>
                    {NIVEIS.map((n) => (
                      <th
                        key={n}
                        className="px-3 py-3 font-semibold text-xs text-muted-foreground uppercase tracking-wider text-center"
                      >
                        {NIVEL_LABELS[n]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {MODULOS.map((mod) => {
                    const currentNivel = permissoesMap[mod] || 'sem_acesso'
                    return (
                      <tr key={mod} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3 font-medium text-foreground">
                          {MODULO_LABELS[mod]}
                        </td>
                        {NIVEIS.map((nivel) => {
                          const isChecked = currentNivel === nivel
                          return (
                            <td key={nivel} className="px-3 py-3 text-center align-middle">
                              <label className="inline-flex items-center justify-center cursor-pointer p-1 rounded-md hover:bg-muted/60 transition-colors">
                                <input
                                  type="radio"
                                  name={`perm-${mod}`}
                                  value={nivel}
                                  checked={isChecked}
                                  onChange={() => handleNivelChange(mod, nivel)}
                                  disabled={saving}
                                  className="w-4 h-4 text-[hsl(152_62%_38%)] focus:ring-[hsl(152_62%_38%)] border-border cursor-pointer disabled:cursor-not-allowed"
                                />
                                <span className="sr-only">
                                  {MODULO_LABELS[mod]} - {NIVEL_LABELS[nivel]}
                                </span>
                              </label>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-[0.75rem] text-muted-foreground mt-3">
              Administradores sempre possuem acesso irrestrito a todos os módulos independentemente
              dos níveis acima.
            </p>
          </div>
        )}

        <DialogFooter className="pt-2 gap-2 border-t border-border">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="h-10 rounded-lg border-border flex-1 sm:flex-initial"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={loading || saving}
            className="h-10 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] flex-1 sm:flex-initial gap-2 disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Salvando...
              </>
            ) : (
              'Salvar Permissões'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
