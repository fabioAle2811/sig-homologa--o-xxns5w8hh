import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, RefreshCw, AlertTriangle, Copy, Check, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { useF360SyncDetail } from '@/hooks/use-f360-sync-detail'
import JsonTree from '@/components/JsonTree'
import type { F360Sync } from '@/types/f360'

const PRIMARY = 'hsl(152 62% 38%)'

/* ---------- helpers ---------- */

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statusBadgeClass(status: string): string {
  const base =
    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none border'
  if (status === 'Concluido') return base + ' bg-green-50 text-green-700 border-green-200'
  if (status === 'Processando') return base + ' bg-amber-50 text-amber-700 border-amber-200'
  if (status === 'Erro') return base + ' bg-red-50 text-red-700 border-red-200'
  if (status === 'Pendente') return base + ' bg-secondary text-secondary-foreground border-border'
  // Compat com status legado "Aguardando"
  if (status === 'Aguardando') return base + ' bg-amber-50 text-amber-700 border-amber-200'
  return base + ' bg-secondary text-secondary-foreground border-border'
}

function statusDotClass(status: string): string {
  if (status === 'Concluido') return 'bg-green-500'
  if (status === 'Processando') return 'bg-amber-500'
  if (status === 'Erro') return 'bg-red-500'
  if (status === 'Aguardando') return 'bg-amber-500'
  return 'bg-muted-foreground'
}

/* ---------- field ---------- */

function MetaField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-4 py-3">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
      <span className="text-sm text-foreground break-all">{value}</span>
    </div>
  )
}

/* ---------- main page ---------- */

export default function F360SyncDetail() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { id } = useParams<{ id: string }>()
  const { sync, loading, error, notFound, refetch } = useF360SyncDetail(id)
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback(async () => {
    if (!sync?.dados) return
    try {
      const text = JSON.stringify(sync.dados, null, 2)
      await navigator.clipboard.writeText(text)
      setCopied(true)
      toast({
        title: 'JSON copiado!',
        description: 'O conteúdo foi copiado para a área de transferência.',
      })
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast({
        title: 'Erro',
        description: 'Não foi possível copiar o JSON.',
        variant: 'destructive',
      })
    }
  }, [sync, toast])

  const goBack = useCallback(() => navigate('/f360-integracao'), [navigate])

  /* ---------- loading state ---------- */
  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-md" />
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[72px] rounded-lg" />
          ))}
        </div>
        <Card className="bg-card border-border">
          <CardHeader>
            <Skeleton className="h-6 w-40" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-[300px] w-full rounded-md" />
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- error state ---------- */
  if (error) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="flex items-center gap-3">
          <Button
            onClick={goBack}
            variant="outline"
            className="h-11 gap-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="Voltar para a integração F360"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </Button>
        </div>
        <Card className="bg-card border-red-300 border-2">
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <AlertTriangle className="w-10 h-10 text-destructive" />
            <p className="text-sm text-foreground max-w-[420px]">
              Erro ao carregar os dados do sync.
            </p>
            <Button
              onClick={refetch}
              className="h-11 gap-2 text-white font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
              aria-label="Tentar carregar novamente"
            >
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- not found state ---------- */
  if (notFound || !sync) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="flex items-center gap-3">
          <Button
            onClick={goBack}
            variant="outline"
            className="h-11 gap-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="Voltar para a integração F360"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </Button>
        </div>
        <Card className="bg-card border-border">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <SearchX className="w-12 h-12 text-muted-foreground" aria-hidden />
            <h3 className="text-lg font-semibold text-foreground">Sync não encontrado.</h3>
            <p className="text-sm text-muted-foreground max-w-[360px]">
              O registro solicitado não existe ou foi removido.
            </p>
            <Button
              onClick={goBack}
              className="h-11 gap-2 text-white font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
              aria-label="Voltar para a integração F360"
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- success state ---------- */
  const record: F360Sync = sync
  const hasDados = record.dados != null

  return (
    <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
      {/* Header */}
      <div className="border-b border-border pb-5">
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            onClick={goBack}
            variant="outline"
            className="h-11 gap-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="Voltar para a integração F360"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </Button>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Sync F360 — {record.tipo || 'Sem tipo'}
          </h1>
        </div>
      </div>

      {/* Metadata card */}
      <Card className="bg-card border-border">
        <CardHeader>
          <CardTitle className="text-base font-semibold text-foreground">Metadados</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <MetaField
              label="Status"
              value={
                <span
                  className={statusBadgeClass(record.status)}
                  aria-label={`Status: ${record.status}`}
                  role="status"
                >
                  <span
                    aria-hidden
                    className={`inline-block w-2 h-2 rounded-full ${statusDotClass(record.status)}`}
                  />
                  {record.status}
                </span>
              }
            />
            <MetaField
              label="Report ID"
              value={
                record.report_id ? (
                  <span className="font-mono text-xs break-all">{record.report_id}</span>
                ) : (
                  '—'
                )
              }
            />
            <MetaField label="Tentativas" value={String(record.tentativas ?? 0)} />
            <MetaField label="Data Início" value={formatDateTime(record.data_inicio)} />
            <MetaField label="Data Fim" value={formatDateTime(record.data_fim)} />
            <MetaField label="Webhook Recebido" value={record.webhook_recebido ? 'Sim' : 'Não'} />
            <MetaField label="Criado em" value={formatDateTime(record.created)} />
            <MetaField label="Atualizado em" value={formatDateTime(record.updated)} />
            <MetaField
              label="ID"
              value={<span className="font-mono text-xs break-all">{record.id}</span>}
            />
          </div>
        </CardContent>
      </Card>

      {/* Dados JSON card */}
      <Card className="bg-card border-border">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base font-semibold text-foreground">Dados (JSON)</CardTitle>
          {hasDados && (
            <Button
              onClick={handleCopy}
              variant="outline"
              size="sm"
              className="h-9 gap-2 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              aria-label="Copiar JSON"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-green-600" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar JSON
                </>
              )}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {hasDados ? (
            <div
              className="overflow-auto rounded-lg border border-border bg-background/60 p-4"
              style={{ maxHeight: '70vh' }}
            >
              <JsonTree data={record.dados} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground py-8 text-center">
              Este sync não possui dados (JSON vazio).
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
