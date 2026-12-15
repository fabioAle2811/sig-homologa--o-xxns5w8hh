import React, { useState, useEffect } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Building2,
  Calendar,
  Clock,
  User,
  Layers,
  FileDown,
  Archive,
  RefreshCw,
  AlertCircle,
  FileText,
  Loader2,
  Pencil,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useCompromissoDetail } from '@/hooks/use-compromissos'
import {
  arquivarCompromisso,
  fetchPlanoContasForCompromissos,
  buildPlanoContaCaminho,
} from '@/services/compromissos'
import {
  computeCompromissoStatus,
  formatDataVencimento,
  getTipoBadgeClass,
} from '@/lib/compromisso-utils'

export default function CompromissoDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { toast } = useToast()

  const { data: compromisso, status, error, refetch } = useCompromissoDetail(id)
  const [isArchiving, setIsArchiving] = useState(false)
  const [caminhoPlanoConta, setCaminhoPlanoConta] = useState<string | null>(null)

  // Busca e calcula caminho completo do plano de contas se houver plano_conta_id vinculado
  useEffect(() => {
    let mounted = true
    if (!compromisso?.plano_conta_id) {
      setCaminhoPlanoConta(null)
      return
    }

    // Se temos a árvore completa ou expand, montamos o caminho hierárquico
    fetchPlanoContasForCompromissos()
      .then((itens) => {
        if (!mounted) return
        const caminho = buildPlanoContaCaminho(itens, compromisso.plano_conta_id!)
        setCaminhoPlanoConta(caminho || compromisso.expand?.plano_conta_id?.nome || null)
      })
      .catch((err) => {
        console.warn('Erro ao carregar itens de plano de contas para hierarquia:', err)
        if (mounted) {
          setCaminhoPlanoConta(compromisso.expand?.plano_conta_id?.nome || null)
        }
      })

    return () => {
      mounted = false
    }
  }, [compromisso?.plano_conta_id, compromisso?.expand?.plano_conta_id])

  const handleArquivar = async () => {
    if (!compromisso?.id) return
    setIsArchiving(true)
    try {
      await arquivarCompromisso(compromisso.id)
      toast({
        title: 'Sucesso',
        description: 'Compromisso arquivado.',
      })
      navigate('/compromissos')
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Erro ao arquivar',
        description:
          err instanceof Error
            ? err.message
            : 'Não foi possível arquivar o compromisso. Tente novamente.',
      })
    } finally {
      setIsArchiving(false)
    }
  }

  // 1. ESTADO LOADING
  if (status === 'loading' || status === 'idle') {
    return (
      <div className="space-y-6 max-w-4xl mx-auto pb-12">
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-lg" />
          <div className="space-y-2 flex-1">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-1/4" />
          </div>
        </div>

        <Card className="p-6 border-[#b8aab4]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-6 w-48" />
              </div>
            ))}
          </div>
        </Card>
      </div>
    )
  }

  // 2. ESTADO ERROR / NOT FOUND
  if (status === 'error' || !compromisso) {
    const isNotFound = error?.includes('404') || !compromisso
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-[#b8aab4] mx-auto" />
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-[#1b0714]">
            {isNotFound ? 'Compromisso não encontrado' : 'Erro ao carregar o compromisso'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isNotFound
              ? 'O compromisso solicitado não existe ou você não tem permissão para visualizá-lo.'
              : 'Não foi possível carregar o compromisso.'}
          </p>
        </div>
        <div className="flex justify-center gap-3 pt-2">
          <Button asChild variant="outline" className="min-h-[44px]">
            <Link to="/compromissos">Voltar para a lista</Link>
          </Button>
          {!isNotFound && (
            <Button onClick={() => refetch()} className="min-h-[44px] gap-2">
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </Button>
          )}
        </div>
      </div>
    )
  }

  // 3. ESTADO SUCCESS
  const computed = computeCompromissoStatus(
    compromisso.data_vencimento,
    compromisso.dias_alerta,
    compromisso.status,
  )

  const filialNome = compromisso.expand?.filial_id?.nome || 'Filial não vinculada'

  // Trata responsáveis da multi-relação
  const responsaveisList = compromisso.responsaveis || []
  const hasResponsaveis = responsaveisList.length > 0
  const responsaveisTexto = hasResponsaveis
    ? responsaveisList.map((r) => r.name).join(', ')
    : 'Sem responsável'

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12 animate-in fade-in duration-200">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="h-11 w-11 rounded-lg text-[#2e6073] hover:text-[#1b0714] shrink-0"
          >
            <Link to="/compromissos" aria-label="Voltar para compromissos">
              <ArrowLeft className="w-5 h-5" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[#1b0714] truncate">
              {compromisso.titulo}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Visualização detalhada em modo somente leitura
            </p>
          </div>
        </div>

        {/* Ações: Editar e Arquivar */}
        {compromisso.status !== 'Arquivado' && (
          <div className="flex items-center gap-2 shrink-0">
            <Button
              asChild
              variant="outline"
              className="gap-2 min-h-[44px] text-[#2e6073] hover:text-[#1b0714]"
            >
              <Link to={`/compromissos/${compromisso.id}/editar`}>
                <Pencil className="w-4 h-4" />
                Editar
              </Link>
            </Button>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="gap-2 min-h-[44px] text-[#2e6073] hover:text-[#1b0714]"
                  disabled={isArchiving}
                >
                  {isArchiving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                  Arquivar
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Deseja arquivar este compromisso?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Deseja arquivar este compromisso? O registro será preservado mas não aparecerá
                    nos alertas ativos.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="min-h-[44px]">Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={handleArquivar}
                    className="min-h-[44px] bg-primary hover:bg-[#3a1025]"
                  >
                    Confirmar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
      </div>

      {/* Grid de Informações (1 coluna mobile, 2 colunas desktop) */}
      <Card className="border-[#b8aab4]/80 shadow-xs">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg">Informações do Registro</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-8">
            {/* Tipo */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Tipo
              </span>
              <Badge
                variant="outline"
                className={`text-xs px-2.5 py-1 border font-medium ${getTipoBadgeClass(compromisso.tipo)}`}
              >
                {compromisso.tipo}
              </Badge>
            </div>

            {/* Filial */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Filial
              </span>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1b0714]">
                <Building2 className="w-4 h-4 text-[#b8aab4]" />
                <span>{filialNome}</span>
              </div>
            </div>

            {/* Status */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Status
              </span>
              <Badge
                variant="outline"
                className={`text-xs px-2.5 py-1 font-semibold border ${computed.badgeClass}`}
              >
                {computed.label}
              </Badge>
            </div>

            {/* Responsável */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Responsável
              </span>
              <div className="flex items-center gap-1.5 text-sm text-[#2e6073]">
                <User className="w-4 h-4 text-[#b8aab4] shrink-0" />
                <span className={hasResponsaveis ? 'text-[#2e6073]' : 'text-muted-foreground'}>
                  {responsaveisTexto}
                </span>
              </div>
            </div>

            {/* Plano de Contas */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Plano de Contas
              </span>
              {compromisso.plano_conta_id ? (
                <div className="text-sm font-medium text-[#2e6073]">
                  {caminhoPlanoConta || compromisso.expand?.plano_conta_id?.nome || 'Carregando...'}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">Nao vinculado</span>
              )}
            </div>

            {/* Data de Emissão */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Data de Emissão
              </span>
              <div className="flex items-center gap-1.5 text-sm text-[#2e6073]">
                <Calendar className="w-4 h-4 text-[#b8aab4]" />
                <span>{formatDataVencimento(compromisso.data_emissao)}</span>
              </div>
            </div>

            {/* Data de Vencimento */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Data de Vencimento
              </span>
              <div className="flex items-center gap-1.5 text-base font-bold text-[#1b0714]">
                <Calendar className="w-4 h-4 text-primary" />
                <span>{formatDataVencimento(compromisso.data_vencimento)}</span>
              </div>
            </div>

            {/* Dias Restantes */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Prazo Restante
              </span>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#2e6073]">
                <Clock className="w-4 h-4 text-[#b8aab4]" />
                <span>{computed.daysText}</span>
              </div>
            </div>

            {/* Dias de Alerta */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Alerta de Renovação
              </span>
              <div className="text-sm text-[#2e6073]">{compromisso.dias_alerta} dias</div>
            </div>

            {/* Versão */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#2e6073] uppercase tracking-wider block">
                Versão
              </span>
              <div className="flex items-center gap-1.5 text-sm text-[#2e6073]">
                <Layers className="w-4 h-4 text-[#b8aab4]" />
                <span>Versão {compromisso.versao}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Seção Arquivo (só se arquivo não for nulo) */}
      {compromisso.arquivo && (
        <Card className="border-[#b8aab4]/80 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Documento Anexo</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-[#f6f1ea] border border-[#b8aab4] rounded-lg">
              <div className="flex items-center gap-2 overflow-hidden">
                <FileText className="w-5 h-5 text-[#2e6073] shrink-0" />
                <span className="text-sm font-medium text-[#1b0714] truncate">
                  {compromisso.arquivo.split('/').pop()?.split('?')[0] || 'Documento Anexo'}
                </span>
              </div>
              <Button asChild variant="outline" size="sm" className="gap-2 min-h-[44px] shrink-0">
                <a href={compromisso.arquivo} target="_blank" rel="noopener noreferrer" download>
                  <FileDown className="w-4 h-4" />
                  Baixar Arquivo
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Seção Descrição (só se descricao não vazia) */}
      {compromisso.descricao && compromisso.descricao.trim().length > 0 && (
        <Card className="border-[#b8aab4]/80 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Descrição</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className="text-sm text-[#2e6073] leading-relaxed whitespace-pre-wrap break-words"
              dangerouslySetInnerHTML={{ __html: compromisso.descricao }}
            />
          </CardContent>
        </Card>
      )}

      {/* Seção Observações (só se observacoes não vazia) */}
      {compromisso.observacoes && compromisso.observacoes.trim().length > 0 && (
        <Card className="border-[#b8aab4]/80 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Observações</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-[#2e6073] leading-relaxed whitespace-pre-wrap break-words">
              {compromisso.observacoes}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
