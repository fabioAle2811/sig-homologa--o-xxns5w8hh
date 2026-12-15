import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { fetchFiliais } from '@/services/filiais'
import { fetchAmbienteById, createAmbiente, updateAmbiente } from '@/services/ambientes'
import type { Filial } from '@/types/inventory'

export default function AmbienteEditor() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEditMode = Boolean(id && id !== 'new')
  const { toast } = useToast()

  // Form state
  const [nome, setNome] = useState('')
  const [filialId, setFilialId] = useState('')
  const [descricao, setDescricao] = useState('')
  const [ativo, setAtivo] = useState(true)

  // Loading & error states
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [touched, setTouched] = useState({ nome: false, filialId: false })

  // Load filiais and (if edit) ambiente
  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      setLoadError(false)

      const filiaisList = await fetchFiliais()
      setFiliais(filiaisList)

      if (isEditMode && id) {
        const amb = await fetchAmbienteById(id)
        setNome(amb.nome || '')
        setFilialId(amb.filialId || '')
        setDescricao(amb.descricao || '')
        setAtivo(amb.ativo !== false)
      } else {
        // Default to first filial in create mode
        if (filiaisList.length > 0) {
          setFilialId(filiaisList[0].id)
        }
      }
    } catch (err) {
      console.error(err)
      setLoadError(true)
      toast({
        title: 'Não foi possível carregar os dados',
        description: 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [id, isEditMode, toast])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Validation
  const nomeValid = nome.trim().length >= 2
  const filialValid = Boolean(filialId && filialId.trim())
  const isFormValid = nomeValid && filialValid

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched({ nome: true, filialId: true })

    if (!isFormValid || saving) return

    try {
      setSaving(true)
      if (isEditMode && id) {
        await updateAmbiente(id, {
          nome: nome.trim(),
          filialId,
          descricao: descricao.trim() || undefined,
          ativo,
        })
      } else {
        await createAmbiente({
          nome: nome.trim(),
          filialId,
          descricao: descricao.trim() || undefined,
          ativo,
        })
      }

      toast({
        title: 'Ambiente salvo com sucesso',
      })
      navigate('/ambientes')
    } catch (err) {
      console.error(err)
      toast({
        title: 'Não foi possível salvar o ambiente',
        description: 'Verifique os dados e tente novamente.',
        variant: 'destructive',
      })
      setSaving(false)
    }
  }

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center gap-4 border-b border-border pb-5">
        <Button
          variant="outline"
          size="icon"
          onClick={() => navigate('/ambientes')}
          aria-label="Voltar para Ambientes"
          title="Voltar para Ambientes"
          className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-lg border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {isEditMode ? 'Editar Ambiente' : 'Novo Ambiente'}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {isEditMode
              ? 'Atualize as informações do ambiente'
              : 'Preencha os campos para cadastrar um novo ambiente'}
          </p>
        </div>
      </div>

      {/* Loading state */}
      {loading ? (
        <div className="bg-card rounded-xl border border-border p-6 space-y-6">
          <div className="space-y-2">
            <div className="h-4 w-24 bg-muted/70 rounded animate-pulse" />
            <div className="h-11 bg-muted/50 rounded-lg animate-pulse" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-24 bg-muted/70 rounded animate-pulse" />
            <div className="h-11 bg-muted/50 rounded-lg animate-pulse" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-24 bg-muted/70 rounded animate-pulse" />
            <div className="h-24 bg-muted/50 rounded-lg animate-pulse" />
          </div>
        </div>
      ) : loadError ? (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-border">
          <p className="text-sm text-muted-foreground">
            Ocorreu um erro ao carregar os dados do ambiente.
          </p>
          <Button
            variant="outline"
            onClick={loadData}
            className="min-h-[44px] border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
          </Button>
        </div>
      ) : (
        /* Form */
        <form
          onSubmit={handleSubmit}
          className="bg-card rounded-xl border border-border p-6 shadow-xs space-y-6"
        >
          {/* Nome */}
          <div className="space-y-2">
            <Label htmlFor="ambiente-nome" className="text-sm font-semibold text-foreground">
              Nome <span className="text-destructive">*</span>
            </Label>
            <Input
              id="ambiente-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, nome: true }))}
              placeholder="Ex: Cozinha, Depósito, Bar..."
              disabled={saving}
              className={`h-11 min-h-[44px] rounded-lg border-border text-sm ${focusCls}`}
              aria-invalid={touched.nome && !nomeValid}
            />
            {touched.nome && !nomeValid && (
              <p className="text-xs text-destructive">
                Nome é obrigatório e deve ter no mínimo 2 caracteres.
              </p>
            )}
          </div>

          {/* Filial */}
          <div className="space-y-2">
            <Label htmlFor="ambiente-filial" className="text-sm font-semibold text-foreground">
              Filial <span className="text-destructive">*</span>
            </Label>
            <Select
              value={filialId}
              onValueChange={(v) => {
                setFilialId(v)
                setTouched((prev) => ({ ...prev, filialId: true }))
              }}
              disabled={saving}
            >
              <SelectTrigger
                id="ambiente-filial"
                className={`h-11 min-h-[44px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
                aria-invalid={touched.filialId && !filialValid}
              >
                <SelectValue placeholder="Selecione a filial" />
              </SelectTrigger>
              <SelectContent>
                {filiais.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {touched.filialId && !filialValid && (
              <p className="text-xs text-destructive">Selecione uma filial.</p>
            )}
          </div>

          {/* Descrição */}
          <div className="space-y-2">
            <Label htmlFor="ambiente-descricao" className="text-sm font-semibold text-foreground">
              Descrição
            </Label>
            <Textarea
              id="ambiente-descricao"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Observações ou detalhes sobre a localização física..."
              disabled={saving}
              rows={3}
              className={`rounded-lg border-border text-sm ${focusCls}`}
            />
          </div>

          {/* Ativo Toggle */}
          <div className="flex items-center justify-between p-4 rounded-lg bg-muted/30 border border-border">
            <div className="space-y-0.5">
              <Label
                htmlFor="ambiente-ativo"
                className="text-sm font-semibold text-foreground cursor-pointer"
              >
                Ambiente ativo
              </Label>
              <p className="text-xs text-muted-foreground">
                Ambientes inativos não aparecerão nas listas de contagem
              </p>
            </div>
            <Switch
              id="ambiente-ativo"
              checked={ativo}
              onCheckedChange={setAtivo}
              disabled={saving}
              aria-label="Ambiente ativo"
            />
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/ambientes')}
              disabled={saving}
              className="h-11 min-h-[44px] px-5 rounded-lg border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!isFormValid || saving}
              className="h-11 min-h-[44px] px-6 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Salvar Ambiente'
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
