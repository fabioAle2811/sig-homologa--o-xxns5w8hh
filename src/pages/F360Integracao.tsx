import { useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Loader2,
  RefreshCw,
  Zap,
  AlertTriangle,
  Minus,
  Eye,
  Cloud,
  Clock,
  Check,
  ExternalLink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { useToast } from '@/hooks/use-toast'
import { useF360Syncs } from '@/hooks/use-f360-syncs'
import type { F360Sync } from '@/types/f360'

const PRIMARY = 'hsl(152 62% 38%)'

/* ---------- helpers ---------- */

function formatDateTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function statusBadgeClass(status: string): string {
  const base =
    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none border'
  if (status === 'Aguardando') return base + ' bg-amber-50 text-amber-700 border-amber-200'
  if (status === 'Concluido') return base + ' bg-green-50 text-green-700 border-green-200'
  if (status === 'Erro') return base + ' bg-red-50 text-red-700 border-red-200'
  return base + ' bg-secondary text-secondary-foreground border-border'
}

function statusDotClass(status: string): string {
  if (status === 'Aguardando') return 'bg-amber-500'
  if (status === 'Concluido') return 'bg-green-500'
  if (status === 'Erro') return 'bg-red-500'
  return 'bg-muted-foreground'
}

function statusAria(status: string): string {
  if (status === 'Aguardando') return 'Status: Aguardando'
  if (status === 'Concluido') return 'Status: Concluído'
  if (status === 'Erro') return 'Status: Erro'
  return `Status: ${status}`
}

/* ---------- stat card ---------- */

function StatCard({
  label,
  count,
  dotClass,
  loading,
}: {
  label: string
  count: number
  dotClass: string
  loading: boolean
}) {
  return (
    <Card className="bg-card border-border">
      <CardContent className="flex items-center gap-3 p-4 min-h-[72px]">
        <span aria-hidden className={`inline-block w-3 h-3 rounded-full shrink-0 ${dotClass}`} />
        <div className="flex flex-col">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            {label}
          </span>
          {loading ? (
            <Skeleton className="h-6 w-8 mt-1" />
          ) : (
            <span className="text-2xl font-bold text-foreground tabular-nums">{count}</span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/* ---------- field row for detail sheet ---------- */

function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-4 py-3">
      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
      <span className="text-sm text-foreground break-all">{value}</span>
    </div>
  )
}

/* ============================== main page ============================== */

export default function F360Integracao() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { syncs, loading, error, triggerSync, checkPending, refresh } = useF360Syncs()

  const [triggering, setTriggering] = useState(false)
  const [checking, setChecking] = useState(false)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailRecord, setDetailRecord] = useState<F360Sync | null>(null)
  const [dataOpen, setDataOpen] = useState(false)
  const [dataRecord, setDataRecord] = useState<F360Sync | null>(null)

  const hasPending = useMemo(() => syncs.some((s) => s.status === 'Aguardando'), [syncs])

  const counts = useMemo(() => {
    let aguardando = 0
    let concluido = 0
    let erro = 0
    for (const s of syncs) {
      if (s.status === 'Aguardando') aguardando++
      else if (s.status === 'Concluido') concluido++
      else if (s.status === 'Erro') erro++
    }
    return { aguardando, concluido, erro }
  }, [syncs])

  const handleTriggerSync = useCallback(async () => {
    setTriggering(true)
    try {
      await triggerSync()
      toast({
        title: 'Sincronização iniciada!',
        description: 'O relatório está sendo gerado no F360.',
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Não foi possível iniciar a sincronização.'
      toast({
        title: 'Erro',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setTriggering(false)
    }
  }, [triggerSync, toast])

  const handleCheckPending = useCallback(async () => {
    setChecking(true)
    try {
      const res = await checkPending()
      toast({
        title: 'Verificação concluída.',
        description: `${res.completed} concluída(s), ${res.remaining} pendente(s).`,
      })
      await refresh()
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : 'Não foi possível verificar as sincronizações pendentes.'
      toast({
        title: 'Erro',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setChecking(false)
    }
  }, [checkPending, refresh, toast])

  const openDetail = useCallback((rec: F360Sync) => {
    setDetailRecord(rec)
    setDetailOpen(true)
  }, [])

  const openData = useCallback((rec: F360Sync) => {
    setDataRecord(rec)
    setDataOpen(true)
  }, [])

  const goToDetail = useCallback(
    (rec: F360Sync) => {
      navigate(`/f360-syncs/${rec.id}`)
    },
    [navigate],
  )

  const isTriggerDisabled = loading || triggering || hasPending

  /* ---------- loading skeleton ---------- */

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="border-b border-border pb-5">
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Integração F360
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Sincronização de relatórios gerenciais
          </p>
          <div className="flex flex-wrap gap-3 mt-4">
            <Skeleton className="h-11 w-40 rounded-md" />
            <Skeleton className="h-11 w-44 rounded-md" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Skeleton className="h-[72px] rounded-lg" />
          <Skeleton className="h-[72px] rounded-lg" />
          <Skeleton className="h-[72px] rounded-lg" />
        </div>
        <Card className="bg-card border-border">
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-4 py-3">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-10" />
                  <Skeleton className="h-4 w-10" />
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- error state ---------- */

  if (error) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="border-b border-border pb-5">
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Integração F360
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Sincronização de relatórios gerenciais
          </p>
        </div>
        <Card className="bg-card border-red-300 border-2">
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <AlertTriangle className="w-10 h-10 text-destructive" />
            <p className="text-sm text-foreground max-w-[420px]">
              Não foi possível carregar as sincronizações.
            </p>
            <Button
              onClick={refresh}
              className="h-11 gap-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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

  /* ---------- empty state ---------- */

  if (syncs.length === 0) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
        <div className="border-b border-border pb-5">
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Integração F360
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Sincronização de relatórios gerenciais
          </p>
          <div className="flex flex-wrap gap-3 mt-4">
            <Button
              onClick={handleTriggerSync}
              disabled={triggering}
              className="h-11 gap-2 text-white font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
              aria-label="Disparar primeira sincronização"
            >
              {triggering ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                  Disparando...
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  Disparar Primeira Sync
                </>
              )}
            </Button>
          </div>
        </div>
        <Card className="bg-card border-border">
          <CardContent className="flex flex-col items-center gap-4 py-14 text-center">
            <Cloud
              className="w-14 h-14 text-muted-foreground motion-reduce:animate-none"
              aria-hidden
            />
            <h3 className="text-lg font-semibold text-foreground">Nenhuma sincronização ainda</h3>
            <p className="text-sm text-muted-foreground max-w-[360px]">
              Dispare a primeira sincronização para buscar o relatório gerencial do F360.
            </p>
            <Button
              onClick={handleTriggerSync}
              disabled={triggering}
              className="h-11 gap-2 text-white font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
              aria-label="Disparar primeira sincronização"
            >
              {triggering ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                  Disparando...
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4" />
                  Disparar Primeira Sync
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- success state ---------- */

  return (
    <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
      {/* Header */}
      <div className="border-b border-border pb-5">
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
          Integração F360
        </h1>
        <p className="text-sm text-muted-foreground mt-1">Sincronização de relatórios gerenciais</p>
        <div className="flex flex-wrap gap-3 mt-4">
          <Button
            onClick={handleTriggerSync}
            disabled={isTriggerDisabled}
            className="h-11 gap-2 text-white font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            style={{ background: PRIMARY }}
            aria-label="Disparar sincronização"
          >
            {triggering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                Disparando...
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                Disparar Sync
              </>
            )}
          </Button>
          <Button
            onClick={handleCheckPending}
            disabled={checking}
            variant="outline"
            className="h-11 gap-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="Verificar sincronizações pendentes"
          >
            {checking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                Verificando...
              </>
            ) : (
              <>
                <Clock className="w-4 h-4" />
                Verificar Pendentes
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Aguardando"
          count={counts.aguardando}
          dotClass="bg-amber-500"
          loading={false}
        />
        <StatCard
          label="Concluído"
          count={counts.concluido}
          dotClass="bg-green-500"
          loading={false}
        />
        <StatCard label="Erro" count={counts.erro} dotClass="bg-red-500" loading={false} />
      </div>

      {/* Desktop table (md and up) */}
      <Card className="hidden md:block bg-card border-border">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="w-[160px]">
                  Data
                </TableHead>
                <TableHead scope="col" className="w-[120px]">
                  Tipo
                </TableHead>
                <TableHead scope="col" className="w-[130px]">
                  Status
                </TableHead>
                <TableHead scope="col" className="w-[140px]">
                  Report ID
                </TableHead>
                <TableHead scope="col" className="w-[90px] text-center">
                  Tentativas
                </TableHead>
                <TableHead scope="col" className="w-[90px] text-center">
                  Webhook
                </TableHead>
                <TableHead scope="col" className="w-[100px] text-center">
                  Dados
                </TableHead>
                <TableHead scope="col">Erro</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {syncs.map((s) => (
                <TableRow
                  key={s.id}
                  onClick={() => openDetail(s)}
                  className="cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openDetail(s)
                    }
                  }}
                >
                  <TableCell className="text-sm text-foreground whitespace-nowrap">
                    {formatDateTime(s.created)}
                  </TableCell>
                  <TableCell className="text-sm text-foreground">{s.tipo || '—'}</TableCell>
                  <TableCell>
                    <span
                      className={statusBadgeClass(s.status)}
                      aria-label={statusAria(s.status)}
                      role="status"
                    >
                      <span
                        aria-hidden
                        className={`inline-block w-2 h-2 rounded-full ${statusDotClass(s.status)}`}
                      />
                      {s.status}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-[140px]">
                    {s.report_id ? (
                      <span
                        className="font-mono text-xs text-muted-foreground block truncate"
                        title={s.report_id}
                      >
                        {s.report_id}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-center text-sm tabular-nums text-foreground">
                    {s.tentativas ?? 0}
                  </TableCell>
                  <TableCell className="text-center">
                    {s.webhook_recebido ? (
                      <Check
                        className="w-4 h-4 text-green-600 mx-auto"
                        aria-label="Webhook recebido"
                      />
                    ) : (
                      <Minus
                        className="w-4 h-4 text-muted-foreground mx-auto"
                        aria-label="Webhook não recebido"
                      />
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-1">
                      {s.dados != null ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 gap-1.5 text-xs font-medium"
                          onClick={(e) => {
                            e.stopPropagation()
                            openData(s)
                          }}
                          aria-label={`Ver dados da sincronização ${s.tipo}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ver dados
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-9 w-9 p-0 text-xs font-medium"
                        onClick={(e) => {
                          e.stopPropagation()
                          goToDetail(s)
                        }}
                        aria-label={`Abrir página de detalhes da sincronização ${s.tipo}`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    {s.erro ? (
                      <span className="text-xs text-red-600 block truncate" title={s.erro}>
                        {s.erro}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Mobile cards (below md) */}
      <div className="md:hidden space-y-3">
        {syncs.map((s) => (
          <Card
            key={s.id}
            className="bg-card border-border cursor-pointer hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            role="button"
            tabIndex={0}
            onClick={() => openDetail(s)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                openDetail(s)
              }
            }}
            aria-label={`Abrir detalhes da sincronização ${s.tipo}`}
          >
            <CardContent className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">{s.tipo || '—'}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(s.created)}</p>
                </div>
                <span
                  className={statusBadgeClass(s.status)}
                  aria-label={statusAria(s.status)}
                  role="status"
                >
                  <span
                    aria-hidden
                    className={`inline-block w-2 h-2 rounded-full ${statusDotClass(s.status)}`}
                  />
                  {s.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">Report ID</span>
                  <span className="font-mono text-foreground truncate" title={s.report_id || ''}>
                    {s.report_id || '—'}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">Tentativas</span>
                  <span className="text-foreground tabular-nums">{s.tentativas ?? 0}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">Webhook</span>
                  <span className="flex items-center gap-1 text-foreground">
                    {s.webhook_recebido ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-green-600" />
                        Sim
                      </>
                    ) : (
                      <>
                        <Minus className="w-3.5 h-3.5 text-muted-foreground" />
                        Não
                      </>
                    )}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground">Ações</span>
                  <div className="flex items-center gap-1">
                    {s.dados != null ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-fit gap-1.5 px-2 text-xs font-medium"
                        onClick={(e) => {
                          e.stopPropagation()
                          openData(s)
                        }}
                        aria-label={`Ver dados da sincronização ${s.tipo}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Dados
                      </Button>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-xs font-medium"
                      onClick={(e) => {
                        e.stopPropagation()
                        goToDetail(s)
                      }}
                      aria-label={`Abrir página de detalhes da sincronização ${s.tipo}`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
              {s.erro && (
                <p className="text-xs text-red-600 truncate" title={s.erro}>
                  {s.erro}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Detail Sheet */}
      <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-md overflow-y-auto motion-reduce:transition-none"
        >
          <SheetHeader>
            <SheetTitle>Detalhes da Sincronização</SheetTitle>
            <SheetDescription>Informações completas do registro selecionado.</SheetDescription>
          </SheetHeader>
          {detailRecord && (
            <div className="space-y-3 mt-4 pb-6">
              <DetailField
                label="ID"
                value={<span className="font-mono text-xs">{detailRecord.id}</span>}
              />
              <DetailField label="Tipo" value={detailRecord.tipo || '—'} />
              <DetailField
                label="Status"
                value={
                  <span
                    className={statusBadgeClass(detailRecord.status)}
                    aria-label={statusAria(detailRecord.status)}
                    role="status"
                  >
                    <span
                      aria-hidden
                      className={`inline-block w-2 h-2 rounded-full ${statusDotClass(detailRecord.status)}`}
                    />
                    {detailRecord.status}
                  </span>
                }
              />
              <DetailField
                label="Report ID"
                value={
                  detailRecord.report_id ? (
                    <span className="font-mono text-xs break-all">{detailRecord.report_id}</span>
                  ) : (
                    '—'
                  )
                }
              />
              <DetailField
                label="Data de início"
                value={formatDateTime(detailRecord.data_inicio || '')}
              />
              <DetailField
                label="Data de fim"
                value={formatDateTime(detailRecord.data_fim || '')}
              />
              <DetailField label="Tentativas" value={String(detailRecord.tentativas ?? 0)} />
              <DetailField
                label="Webhook recebido"
                value={detailRecord.webhook_recebido ? 'Sim' : 'Não'}
              />
              <DetailField label="Criado em" value={formatDateTime(detailRecord.created)} />
              <DetailField label="Atualizado em" value={formatDateTime(detailRecord.updated)} />
              <DetailField label="Erro" value={detailRecord.erro || '—'} />
              <DetailField
                label="Dados"
                value={
                  detailRecord.dados != null ? (
                    <pre
                      className="font-mono text-xs max-h-[240px] overflow-y-auto break-all whitespace-pre-wrap rounded bg-background/60 p-2 motion-reduce:transition-none"
                      style={{ wordBreak: 'break-all' }}
                    >
                      {JSON.stringify(detailRecord.dados, null, 2)}
                    </pre>
                  ) : (
                    '—'
                  )
                }
              />
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Data Sheet */}
      <Sheet open={dataOpen} onOpenChange={setDataOpen}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-md overflow-y-auto motion-reduce:transition-none"
        >
          <SheetHeader>
            <SheetTitle>Dados da Sincronização</SheetTitle>
            <SheetDescription>Conteúdo JSON retornado pelo F360.</SheetDescription>
          </SheetHeader>
          {dataRecord && (
            <div className="mt-4 pb-6">
              <pre
                className="font-mono text-xs max-h-[70vh] overflow-y-auto break-all whitespace-pre-wrap rounded bg-background/60 p-3 border border-border motion-reduce:transition-none"
                style={{ wordBreak: 'break-all' }}
              >
                {JSON.stringify(dataRecord.dados, null, 2)}
              </pre>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}
