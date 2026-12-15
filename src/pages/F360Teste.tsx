import { useState, useCallback } from 'react'
import { CheckCircle2, XCircle, Loader2, RefreshCw, Plug, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { testF360Connection, testF360Report } from '@/services/f360'
import type { F360TestResponse, F360TestReportResponse } from '@/types/f360'

const PRIMARY = 'hsl(152 62% 38%)'

type Status = 'idle' | 'loading' | 'success' | 'error'

function statusBadgeClass(status: number): string {
  const base =
    'inline-flex items-center justify-center rounded-full px-2.5 py-1 text-xs font-semibold leading-none border'
  if (status === 0) return base + ' bg-red-50 text-red-700 border-red-200'
  if (status >= 200 && status < 300) return base + ' bg-green-50 text-green-700 border-green-200'
  if (status >= 300 && status < 400) return base + ' bg-blue-50 text-blue-700 border-blue-200'
  if (status >= 400 && status < 500) return base + ' bg-amber-50 text-amber-700 border-amber-200'
  if (status >= 500) return base + ' bg-red-50 text-red-700 border-red-200'
  return base + ' bg-secondary text-secondary-foreground border-border'
}

function statusLabel(status: number): string {
  if (status === 0) return 'Sem resposta'
  return String(status)
}

/* ============================ main page ============================== */

function F360Teste() {
  const [status, setStatus] = useState<Status>('idle')
  const [data, setData] = useState<F360TestResponse | null>(null)
  const [errorMsg, setErrorMsg] = useState<string>('')

  // Estado do teste de relatório
  const [reportStatus, setReportStatus] = useState<Status>('idle')
  const [reportData, setReportData] = useState<F360TestReportResponse | null>(null)
  const [reportErrorMsg, setReportErrorMsg] = useState<string>('')

  const runTest = useCallback(async () => {
    setStatus('loading')
    setErrorMsg('')
    setData(null)
    try {
      const res = await testF360Connection()
      if (res.error && res.error.trim() !== '') {
        setStatus('error')
        setErrorMsg(res.error)
        return
      }
      setData(res)
      setStatus('success')
    } catch (err) {
      setStatus('error')
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Não foi possível concluir o teste de conexão.'
      setErrorMsg(msg)
    }
  }, [])

  const runReportTest = useCallback(async () => {
    setReportStatus('loading')
    setReportErrorMsg('')
    setReportData(null)
    try {
      const res = await testF360Report()
      if (!res.success || (res.error && res.error.trim() !== '')) {
        setReportStatus('error')
        setReportErrorMsg(
          res.error && res.error.trim() !== ''
            ? res.error
            : 'Não foi possível concluir o teste de relatório.',
        )
        return
      }
      setReportData(res)
      setReportStatus('success')
    } catch (err) {
      setReportStatus('error')
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Não foi possível concluir o teste de relatório.'
      setReportErrorMsg(msg)
    }
  }, [])

  const isLoading = status === 'loading'
  const isReportLoading = reportStatus === 'loading'

  return (
    <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
      {/* Header */}
      <div className="border-b border-border pb-5">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Teste de Integração F360
          </h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Verifica a conexão com a API pública do F360
        </p>
      </div>

      {/* Ação principal */}
      <Card className="bg-card border-border">
        <CardContent className="flex flex-col items-center justify-center gap-4 py-12">
          <Button
            onClick={runTest}
            disabled={isLoading}
            className="h-11 px-6 gap-2 text-white font-semibold disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            style={{ background: PRIMARY }}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                Testando...
              </>
            ) : (
              <>
                <Plug className="w-4 h-4" />
                Testar Conexão
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* ERRO */}
      {status === 'error' && (
        <Card className="bg-card border-red-300 border-2">
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <XCircle className="w-10 h-10 text-destructive" />
            <p className="text-sm text-foreground max-w-[420px] break-words">
              Erro ao testar conexão: {errorMsg}
            </p>
            <Button
              onClick={runTest}
              disabled={isLoading}
              className="h-10 gap-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
            >
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* SUCESSO */}
      {status === 'success' && data && (
        <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
          {/* Seção 1 — Autenticação */}
          <Card className="bg-card border-border">
            <CardHeader>
              <CardTitle className="text-foreground">Autenticação</CardTitle>
              <CardDescription>Resultado do login na API do F360</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <span className="text-sm font-medium text-foreground">Login realizado</span>
                {data.loginSuccess ? (
                  <span className="flex items-center gap-2 text-sm font-semibold text-green-700">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                    Sim
                  </span>
                ) : (
                  <span className="flex items-center gap-2 text-sm font-semibold text-red-700">
                    <XCircle className="w-5 h-5 text-red-600" />
                    Não
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
                <span className="text-sm font-medium text-foreground">JWT recebido</span>
                {data.jwtReceived ? (
                  <span className="flex items-center gap-2 text-sm font-semibold text-green-700">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                    Sim
                  </span>
                ) : (
                  <span className="flex items-center gap-2 text-sm font-semibold text-red-700">
                    <XCircle className="w-5 h-5 text-red-600" />
                    Não
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Seção 2 — Endpoints */}
          <Card className="bg-card border-border">
            <CardHeader>
              <CardTitle className="text-foreground">Endpoints</CardTitle>
              <CardDescription>Resultado da sondagem dos endpoints candidatos</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[40%]">Path</TableHead>
                      <TableHead className="w-[10%]">Status</TableHead>
                      <TableHead className="w-[50%]">Preview</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.endpoints.map((ep, idx) => (
                      <TableRow key={idx}>
                        <TableCell className="font-mono text-xs break-all align-top">
                          {ep.path}
                        </TableCell>
                        <TableCell className="align-top">
                          <span className={statusBadgeClass(ep.status)}>
                            {statusLabel(ep.status)}
                          </span>
                        </TableCell>
                        <TableCell className="align-top">
                          <span className="block font-mono text-xs max-w-[400px] overflow-hidden whitespace-nowrap text-ellipsis">
                            {ep.preview || '—'}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* =================== Teste de Relatório =================== */}
      <Card className="bg-card border-border">
        <CardContent className="flex flex-col items-center justify-center gap-4 py-12">
          <Button
            onClick={runReportTest}
            disabled={isReportLoading}
            className="h-11 px-6 gap-2 text-white font-semibold disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            style={{ background: PRIMARY }}
          >
            {isReportLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                Gerando relatório...
              </>
            ) : (
              <>
                <FileText className="w-4 h-4" />
                Testar Relatório
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* ERRO — Relatório */}
      {reportStatus === 'error' && (
        <Card className="bg-card border-red-300 border-2">
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <XCircle className="w-10 h-10 text-destructive" />
            <p className="text-sm text-foreground max-w-[420px] break-words">{reportErrorMsg}</p>
            <Button
              onClick={runReportTest}
              disabled={isReportLoading}
              className="h-10 gap-2 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              style={{ background: PRIMARY }}
            >
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {/* SUCESSO — Relatório */}
      {reportStatus === 'success' && reportData && (
        <Card className="bg-card border-border animate-in fade-in duration-300 motion-reduce:animate-none">
          <CardHeader>
            <CardTitle className="text-foreground">Relatório de Teste</CardTitle>
            <CardDescription>Resultado da geração e download do relatório no F360</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* loginSuccess */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
              <span className="text-sm font-medium text-foreground">Login realizado</span>
              {reportData.loginSuccess ? (
                <span className="flex items-center gap-2 text-sm font-semibold text-green-700">
                  <CheckCircle2 className="w-5 h-5 text-green-600" />
                  Sim
                </span>
              ) : (
                <span className="flex items-center gap-2 text-sm font-semibold text-red-700">
                  <XCircle className="w-5 h-5 text-red-600" />
                  Não
                </span>
              )}
            </div>

            {/* reportId */}
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-4 py-3">
              <span className="text-sm font-medium text-foreground">ID do Relatório</span>
              <span className="font-mono text-xs text-muted-foreground break-all">
                {reportData.reportId || '—'}
              </span>
            </div>

            {/* reportOk */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
              <span className="text-sm font-medium text-foreground">Relatório gerado</span>
              {reportData.reportOk ? (
                <span className="flex items-center gap-2 text-sm font-semibold text-green-700">
                  <CheckCircle2 className="w-5 h-5 text-green-600" />
                  Sim
                </span>
              ) : (
                <span className="flex items-center gap-2 text-sm font-semibold text-red-700">
                  <XCircle className="w-5 h-5 text-red-600" />
                  Não
                </span>
              )}
            </div>

            {/* downloadStatus */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 px-4 py-3">
              <span className="text-sm font-medium text-foreground">Status do download</span>
              <span className={statusBadgeClass(reportData.downloadStatus)}>
                {statusLabel(reportData.downloadStatus)}
              </span>
            </div>

            {/* downloadPreview */}
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-4 py-3">
              <span className="text-sm font-medium text-foreground">
                Pré-visualização do download
              </span>
              <pre
                className="font-mono text-xs max-h-[300px] overflow-y-auto break-all whitespace-pre-wrap rounded bg-background/60 p-2"
                style={{ wordBreak: 'break-all' }}
              >
                {reportData.downloadPreview || '—'}
              </pre>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export default F360Teste
