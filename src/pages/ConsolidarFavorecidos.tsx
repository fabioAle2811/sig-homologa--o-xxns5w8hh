import { useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  GitMerge,
  Users,
  RefreshCw,
  Layers,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { useConsolidarFavorecidos, previewMerge } from '@/hooks/use-consolidar-favorecidos'
import type { TipoFavorecido } from '@/types/inventory'
import type { GrupoDuplicata } from '@/types/consolidarFavorecidos'

const PRIMARY = 'hsl(152 62% 38%)'
const AMBER = 'hsl(38 92% 50%)'

/* ------------------------------ helpers ------------------------------ */

type ToastKind = 'success' | 'error'

function styledToast(
  toastFn: ReturnType<typeof useToast>['toast'],
  kind: ToastKind,
  title: string,
) {
  const isError = kind === 'error'
  const icon = isError ? (
    <AlertCircle className="w-4 h-4 shrink-0" />
  ) : (
    <CheckCircle2 className="w-4 h-4 shrink-0" />
  )
  toastFn({
    title: (
      <span className="flex items-center gap-2 text-white text-sm font-medium">
        {icon}
        {title}
      </span>
    ),
    className:
      'insumos-toast-in border-0 rounded-lg px-4 py-3 text-sm shadow-[0_4px_12px_rgba(0,0,0,0.15)] ' +
      (isError ? 'bg-[hsl(0_84%_60%)] text-white' : 'bg-[hsl(152_62%_38%)] text-white'),
    variant: isError ? 'destructive' : 'default',
  } as unknown as Parameters<typeof toastFn>[0])
}

function formatData(iso: string | undefined): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  } catch {
    return '—'
  }
}

const TIPO_FAVORECIDO_STYLE: Record<TipoFavorecido, { bg: string; text: string; border: string }> =
  {
    Fornecedor: {
      bg: 'hsl(152 62% 38% / 0.15)',
      text: 'hsl(152 62% 25%)',
      border: '1px solid hsl(152 62% 38% / 0.30)',
    },
    Cliente: {
      bg: 'hsl(215 90% 50% / 0.15)',
      text: 'hsl(215 90% 35%)',
      border: '1px solid hsl(215 90% 50% / 0.30)',
    },
    Ambos: {
      bg: 'hsl(270 70% 55% / 0.15)',
      text: 'hsl(270 70% 40%)',
      border: '1px solid hsl(270 70% 55% / 0.30)',
    },
  }

const BADGE_CLASS =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.7rem] font-semibold leading-none'

function TipoFavorecidoBadge({ value }: { value: TipoFavorecido | string }) {
  const s = TIPO_FAVORECIDO_STYLE[value as TipoFavorecido]
  if (!s) return <span className="text-muted-foreground">—</span>
  return (
    <span className={BADGE_CLASS} style={{ background: s.bg, color: s.text, border: s.border }}>
      {value === 'Ambos' && <Users className="w-3.5 h-3.5" />}
      {value}
    </span>
  )
}

/* ============================ main page ============================== */

function ConsolidarFavorecidos() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const {
    estado,
    etapa,
    grupos,
    gruposSelecionados,
    destinoPorGrupo,
    progresso,
    resultado,
    error,
    analisarDuplicatas,
    toggleGrupo,
    selecionarTodos,
    deselecionarTodos,
    setDestino,
    executarConsolidacao,
    resetar,
  } = useConsolidarFavorecidos()

  /* análise automática ao montar */
  useEffect(() => {
    analisarDuplicatas()
  }, [analisarDuplicatas])

  const totalRegistros = useMemo(
    () => grupos.reduce((acc, g) => acc + g.registros.length, 0),
    [grupos],
  )

  const selecionadosCount = gruposSelecionados.size

  const handleExecutar = useCallback(async () => {
    if (selecionadosCount === 0) return
    await executarConsolidacao()
  }, [executarConsolidacao, selecionadosCount])

  /* toast ao concluir consolidação */
  useEffect(() => {
    if (estado === 'done' && resultado) {
      if (resultado.erros.length > 0) {
        styledToast(toast, 'error', `Consolidação concluída com ${resultado.erros.length} erro(s).`)
      } else {
        styledToast(
          toast,
          'success',
          `${resultado.gruposProcessados} grupo(s) consolidado(s) com sucesso.`,
        )
      }
    }
  }, [estado, resultado, toast])

  /* =========================== render =========================== */
  return (
    <div className="space-y-6 animate-in fade-in duration-300 motion-reduce:animate-none">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
              Consolidar Favorecidos
            </h1>
            <Badge
              variant="secondary"
              className="bg-secondary text-secondary-foreground border border-border font-mono tabular-nums"
            >
              Etapa {etapa} de 4
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Detecte e una registros duplicados por CNPJ e similaridade de nome
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => navigate('/fornecedores')}
          className="h-10 rounded-lg border-border font-semibold gap-2 bg-card hover:bg-[hsl(152_30%_95%)]"
        >
          <ArrowLeft className="w-4 h-4" /> Voltar
        </Button>
      </div>

      {/* ETAPA 1 — ANÁLISE */}
      {estado === 'analyzing' && (
        <Card className="bg-card border-border">
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <Loader2
              className="w-10 h-10 animate-spin motion-reduce:animate-none"
              style={{ color: PRIMARY }}
            />
            <div>
              <h3 className="text-lg font-semibold text-foreground">Analisando duplicatas…</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Buscando e comparando todos os favorecidos ativos.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ERRO inicial */}
      {estado === 'error' && (
        <Card className="bg-card border-border">
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <AlertCircle className="w-12 h-12 text-destructive" />
            <h3 className="text-lg font-semibold text-foreground">
              Não foi possível analisar os favorecidos.
            </h3>
            <p className="text-sm text-muted-foreground max-w-[320px]">{error}</p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => navigate('/fornecedores')}
                className="h-10 gap-2"
              >
                <ArrowLeft className="w-4 h-4" /> Voltar para Favorecidos
              </Button>
              <Button
                onClick={() => analisarDuplicatas()}
                className="h-10 gap-2 text-white"
                style={{ background: PRIMARY }}
              >
                <RefreshCw className="w-4 h-4" /> Tentar novamente
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ETAPA 1 (review) — resumo + vazio */}
      {estado === 'review' && (
        <>
          {grupos.length === 0 ? (
            <Card className="bg-card border-border">
              <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
                <CheckCircle2 className="w-14 h-14" style={{ color: PRIMARY }} />
                <h3 className="text-xl font-semibold text-foreground">
                  Nenhuma duplicata encontrada
                </h3>
                <p className="text-sm text-muted-foreground max-w-[340px]">
                  Todos os favorecidos ativos foram analisados e nenhuma duplicata por CNPJ ou
                  similaridade de nome foi encontrada.
                </p>
                <Button
                  onClick={() => navigate('/fornecedores')}
                  className="h-10 gap-2 text-white"
                  style={{ background: PRIMARY }}
                >
                  <ArrowLeft className="w-4 h-4" /> Voltar para Favorecidos
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="bg-card border-border">
              <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-foreground">
                    <GitMerge className="w-5 h-5" style={{ color: PRIMARY }} />
                    Análise concluída
                  </CardTitle>
                  <CardDescription className="mt-1">
                    {grupos.length} {grupos.length === 1 ? 'grupo' : 'grupos'} de possíveis
                    duplicatas encontrados, totalizando {totalRegistros} registros.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="border border-border">
                    {grupos.filter((g) => g.estrategia === 'cnpj').length} por CNPJ
                  </Badge>
                  <Badge variant="secondary" className="border border-border">
                    {grupos.filter((g) => g.estrategia === 'nome').length} por nome similar
                  </Badge>
                </div>
                <Button
                  onClick={() => {
                    /* já está em review; o botão rola para os grupos */
                    document
                      .getElementById('grupos-revisao')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  className="h-10 gap-2 text-white"
                  style={{ background: PRIMARY }}
                >
                  Revisar duplicatas <ArrowRight className="w-4 h-4" />
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* ETAPA 2 — REVISÃO */}
      {estado === 'review' && grupos.length > 0 && (
        <div id="grupos-revisao" className="space-y-4 scroll-mt-24">
          {/* Barra de seleção */}
          <Card className="bg-card border-border">
            <CardContent className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-3">
                <Checkbox
                  checked={grupos.length > 0 && grupos.every((g) => gruposSelecionados.has(g.id))}
                  onCheckedChange={(checked) => {
                    if (checked) selecionarTodos()
                    else deselecionarTodos()
                  }}
                  aria-label="Selecionar todos os grupos"
                  className="data-[state=checked]:bg-[hsl(152_62%_38%)] data-[state=checked]:text-white"
                />
                <span className="text-sm font-semibold text-foreground">
                  {selecionadosCount} de {grupos.length} grupos selecionados
                </span>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={selecionarTodos}
                  className="h-9 border-border"
                >
                  Selecionar todos
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={deselecionarTodos}
                  className="h-9 border-border"
                >
                  Desselecionar todos
                </Button>
              </div>
            </CardContent>
          </Card>

          {grupos.map((grupo, idx) => (
            <GrupoCard
              key={grupo.id}
              grupo={grupo}
              numero={idx + 1}
              selecionado={gruposSelecionados.has(grupo.id)}
              destinoId={destinoPorGrupo[grupo.id]}
              onToggle={() => toggleGrupo(grupo.id)}
              onSetDestino={(rid) => setDestino(grupo.id, rid)}
            />
          ))}

          {/* Footer de ação */}
          <div className="sticky bottom-4 z-10 flex flex-col sm:flex-row items-center justify-between gap-3 bg-card border border-border rounded-xl px-4 py-3 shadow-md">
            <span className="text-sm text-muted-foreground">
              {selecionadosCount === 0
                ? 'Nenhum grupo selecionado'
                : `${selecionadosCount} ${
                    selecionadosCount === 1 ? 'grupo será consolidado' : 'grupos serão consolidados'
                  }`}
            </span>
            <div className="flex gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                onClick={() => navigate('/fornecedores')}
                className="h-10 flex-1 sm:flex-none border-border"
              >
                <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
              </Button>
              <Button
                onClick={handleExecutar}
                disabled={selecionadosCount === 0}
                className="h-10 flex-1 sm:flex-none text-white font-semibold gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ background: AMBER }}
              >
                <GitMerge className="w-4 h-4" /> Consolidar {selecionadosCount}{' '}
                {selecionadosCount === 1 ? 'grupo' : 'grupos'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ETAPA 3 — EXECUÇÃO */}
      {estado === 'executing' && (
        <Card className="bg-card border-border">
          <CardContent className="flex flex-col items-center gap-6 py-12 text-center">
            <Loader2
              className="w-10 h-10 animate-spin motion-reduce:animate-none"
              style={{ color: AMBER }}
            />
            <div className="w-full max-w-md space-y-3">
              <h3 className="text-lg font-semibold text-foreground">
                Consolidando… {progresso.atual} de {progresso.total} grupos processados
              </h3>
              <Progress
                value={progresso.total === 0 ? 0 : (progresso.atual / progresso.total) * 100}
                className="h-3"
              />
            </div>
            <p className="text-sm text-muted-foreground">
              Não feche esta página enquanto a consolidação estiver em andamento.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ETAPA 4 — RESULTADOS */}
      {estado === 'done' && resultado && (
        <div className="space-y-4">
          <Card className="bg-card border-border">
            <CardContent className="py-8">
              <div className="flex flex-col items-center gap-4 text-center">
                <CheckCircle2
                  className="w-14 h-14"
                  style={{ color: resultado.erros.length > 0 ? AMBER : PRIMARY }}
                />
                <h3 className="text-xl font-semibold text-foreground">Consolidação concluída</h3>
                <p className="text-sm text-muted-foreground max-w-[400px]">
                  {resultado.gruposProcessados}{' '}
                  {resultado.gruposProcessados === 1 ? 'grupo consolidado' : 'grupos consolidados'},{' '}
                  {resultado.registrosDesativados}{' '}
                  {resultado.registrosDesativados === 1
                    ? 'registro desativado'
                    : 'registros desativados'}
                  {resultado.erros.length > 0 ? `, ${resultado.erros.length} erro(s)` : ''}.
                </p>

                {/* métricas */}
                <div className="grid grid-cols-3 gap-3 w-full max-w-md mt-2">
                  <MetricBox
                    label="Consolidados"
                    value={resultado.gruposProcessados}
                    color={PRIMARY}
                  />
                  <MetricBox
                    label="Desativados"
                    value={resultado.registrosDesativados}
                    color="hsl(215 90% 50%)"
                  />
                  <MetricBox label="Erros" value={resultado.erros.length} color="hsl(0 84% 60%)" />
                </div>

                {resultado.erros.length > 0 && (
                  <div className="w-full max-w-md mt-2 text-left">
                    <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-2">
                      <p className="text-sm font-semibold text-destructive flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" /> Grupos com falha:
                      </p>
                      <ul className="text-xs text-muted-foreground space-y-1">
                        {resultado.erros.map((e, i) => (
                          <li key={i} className="font-mono">
                            • {e.grupoId}: {e.motivo}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2 mt-2 w-full max-w-md">
                  <Button
                    onClick={() => navigate('/fornecedores')}
                    className="h-10 flex-1 gap-2 text-white"
                    style={{ background: PRIMARY }}
                  >
                    Ver Favorecidos
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      resetar()
                      analisarDuplicatas()
                    }}
                    className="h-10 flex-1 gap-2 border-border"
                  >
                    <RefreshCw className="w-4 h-4" /> Nova consolidação
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}

/* --------------------------- subcomponentes --------------------------- */

function MetricBox({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 text-center">
      <div className="text-2xl font-bold tabular-nums" style={{ color }}>
        {value}
      </div>
      <div className="text-[0.7rem] uppercase tracking-wide text-muted-foreground mt-1">
        {label}
      </div>
    </div>
  )
}

function GrupoCard({
  grupo,
  numero,
  selecionado,
  destinoId,
  onToggle,
  onSetDestino,
}: {
  grupo: GrupoDuplicata
  numero: number
  selecionado: boolean
  destinoId: string
  onToggle: () => void
  onSetDestino: (registroId: string) => void
}) {
  const destinoFinal = destinoId || grupo.registros[0]?.id
  const preview = useMemo(() => previewMerge(grupo, destinoFinal), [grupo, destinoFinal])

  return (
    <Card
      className={`bg-card border-border transition-opacity ${
        selecionado ? 'opacity-100' : 'opacity-60'
      }`}
    >
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Checkbox
              checked={selecionado}
              onCheckedChange={onToggle}
              aria-label={`Selecionar grupo ${numero}`}
              className="mt-1 data-[state=checked]:bg-[hsl(152_62%_38%)] data-[state=checked]:text-white"
            />
            <div>
              <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                Grupo #{numero} — {grupo.registros.length} registros
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                {grupo.estrategia === 'cnpj' ? (
                  <Badge className="bg-[hsl(215_90%_50%_/_0.15)] text-[hsl(215_90%_35%)] border border-[hsl(215_90%_50%_/_0.30)] font-mono">
                    CNPJ: {grupo.registros[0]?.cnpj || '—'}
                  </Badge>
                ) : (
                  <Badge className="bg-[hsl(270_70%_55%_/_0.15)] text-[hsl(270_70%_40%)] border border-[hsl(270_70%_55%_/_0.30)]">
                    Nome similar
                    {grupo.similaridade !== undefined
                      ? ` (${Math.round(grupo.similaridade * 100)}%)`
                      : ''}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Tabela de registros */}
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-[44px] text-center">Destino</TableHead>
                <TableHead className="min-w-[180px]">Nome</TableHead>
                <TableHead className="w-[150px]">CNPJ/CPF</TableHead>
                <TableHead className="w-[110px]">Tipo</TableHead>
                <TableHead className="w-[150px]">Contato</TableHead>
                <TableHead className="w-[200px]">Email</TableHead>
                <TableHead className="w-[110px]">Criado em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grupo.registros.map((r) => (
                <TableRow
                  key={r.id}
                  className={r.id === destinoFinal ? 'bg-[hsl(152_30%_95%)]' : ''}
                >
                  <TableCell className="text-center">
                    <input
                      type="radio"
                      name={`grupo-${grupo.id}-destino`}
                      checked={r.id === destinoFinal}
                      onChange={() => onSetDestino(r.id)}
                      aria-label={`Marcar ${r.nome} como registro destino`}
                      className="h-4 w-4 cursor-pointer accent-[hsl(152_62%_38%)]"
                    />
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {r.nome || '—'}
                    {r.id === destinoFinal && (
                      <Badge className="ml-2 bg-[hsl(152_62%_38%_/_0.15)] text-[hsl(152_62%_25%)] border border-[hsl(152_62%_38%_/_0.30)] text-[0.65rem]">
                        destino
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{r.cnpj || '—'}</TableCell>
                  <TableCell>
                    <TipoFavorecidoBadge value={r.tipo_favorecido} />
                  </TableCell>
                  <TableCell className="text-xs">{r.contato || '—'}</TableCell>
                  <TableCell className="text-xs">{r.email || '—'}</TableCell>
                  <TableCell className="text-xs">{formatData(r.created)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Preview do merge */}
        <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Layers className="w-4 h-4" style={{ color: PRIMARY }} />
            Preview da consolidação
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-xs uppercase text-muted-foreground">Nome final</span>
              <p className="font-semibold text-foreground">{preview.destino.nome || '—'}</p>
            </div>
            <div>
              <span className="text-xs uppercase text-muted-foreground">CNPJ final</span>
              <p className="font-mono text-foreground">{preview.destino.cnpj || '—'}</p>
            </div>
            <div>
              <span className="text-xs uppercase text-muted-foreground">Tipo resultante</span>
              <div className="mt-1">
                <TipoFavorecidoBadge value={preview.tipoFavorecidoFinal} />
              </div>
            </div>
            <div>
              <span className="text-xs uppercase text-muted-foreground">
                Planos de contas resultante
              </span>
              <div className="flex flex-wrap gap-1 mt-1">
                {preview.planosContasFinal.length === 0 ? (
                  <span className="text-muted-foreground text-xs">—</span>
                ) : (
                  preview.planosContasFinal.map((p, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center rounded-md bg-[hsl(152_62%_38%_/_0.12)] text-[hsl(152_62%_25%)] border border-[hsl(152_62%_38%_/_0.25)] px-2 py-0.5 text-[0.7rem] font-medium"
                    >
                      {p}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground pt-1 border-t border-border">
            {preview.camposAlterados === 0
              ? 'Nenhum campo será alterado no registro destino.'
              : `${preview.camposAlterados} campo(s) será(ão) atualizado(s) com valores mais completos dos demais registros.`}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

export default ConsolidarFavorecidos
