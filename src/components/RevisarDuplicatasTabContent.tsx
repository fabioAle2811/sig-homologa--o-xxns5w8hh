import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  GitMerge,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useDebounce } from '@/hooks/use-debounce'
import { useToast } from '@/hooks/use-toast'
import { unificarCliente } from '@/services/clientesAlias'
import { dedupeClientScan } from '@/services/dedupeClientScan'
import type { DedupeCandidato, DedupeScanResponse } from '@/types/dedupeClientes'

const PAGE_SIZE = 50

function formatarDataCriacao(criado?: string): string {
  if (!criado) return ''
  try {
    const d = new Date(criado)
    if (Number.isNaN(d.getTime())) return ''
    const dia = String(d.getDate()).padStart(2, '0')
    const mes = String(d.getMonth() + 1).padStart(2, '0')
    const ano = d.getFullYear()
    const horas = String(d.getHours()).padStart(2, '0')
    const minutos = String(d.getMinutes()).padStart(2, '0')
    return `${dia}/${mes}/${ano} ${horas}:${minutos}`
  } catch {
    return ''
  }
}

function formatarOrigemCadastro(origem?: string): string {
  if (!origem) return ''
  const o = origem.trim().toLowerCase()
  if (o === 'manual' || o === 'cadastro-manual') return 'Manual'
  if (o === 'sistema' || o === 'vendas-consolidar' || o === 'importacao' || o === 'mogo')
    return 'Sistema'
  // Capitalização simples como fallback
  return origem.charAt(0).toUpperCase() + origem.slice(1).toLowerCase()
}

function renderOrigemData(criado?: string, origem?: string): string {
  const dataFormatada = formatarDataCriacao(criado)
  const origemFormatada = formatarOrigemCadastro(origem)
  if (dataFormatada && origemFormatada) {
    return `${dataFormatada} (${origemFormatada})`
  }
  if (dataFormatada) return dataFormatada
  if (origemFormatada) return `(${origemFormatada})`
  return ''
}

function calcularLadoCanonicoSugerido(c: DedupeCandidato): 'A' | 'B' {
  // 0. Sugestão vinda do SERVIDOR (scanner v2): o canônico já foi escolhido
  //    por evidência (mais lançamentos > origem na ponte > mais antigo).
  if (c.canonicoSugerido) {
    if (c.canonicoSugerido === c.idA) return 'A'
    if (c.canonicoSugerido === c.idB) return 'B'
  }

  // Cascata de sugestão de canônico:
  // 1. Se exatamente um lado tem ponte=true, pré-selecionar o lado que NÃO é da ponte
  if (c.ponteA && !c.ponteB) return 'B'
  if (!c.ponteA && c.ponteB) return 'A'

  // 2. Senão, pré-selecionar o lado com MAIS lançamentos
  if (c.lancamentosA > c.lancamentosB) return 'A'
  if (c.lancamentosB > c.lancamentosA) return 'B'

  // 3. Quando as contagens de lançamentos forem iguais, pré-selecionar o lado mais antigo comparando criado
  if (c.criadoA && c.criadoB) {
    const timeA = new Date(c.criadoA).getTime()
    const timeB = new Date(c.criadoB).getTime()
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
      if (timeA < timeB) return 'A'
      if (timeB < timeA) return 'B'
    }
  } else if (c.criadoA && !c.criadoB) {
    return 'A'
  } else if (!c.criadoA && c.criadoB) {
    return 'B'
  }

  // 4. Por fim, lado A quando tudo empatar
  return 'A'
}

function getPairKey(c: DedupeCandidato): string {
  return c.idA < c.idB ? `${c.idA}::${c.idB}` : `${c.idB}::${c.idA}`
}

export function RevisarDuplicatasTabContent({ guia }: { guia?: React.ReactNode } = {}) {
  const { toast } = useToast()

  // Estados principais
  const [scanning, setScanning] = useState(false)
  const [hasScanned, setHasScanned] = useState(false)
  const [candidatos, setCandidatos] = useState<DedupeCandidato[]>([])
  const [totalFound, setTotalFound] = useState(0)
  const [truncado, setTruncado] = useState(false)

  // Filtros locais
  const [confiancaFilter, setConfiancaFilter] = useState<'Todas' | 'Alta' | 'Média'>('Todas')
  const [searchTerm, setSearchTerm] = useState('')
  const debouncedSearch = useDebounce(searchTerm, 300)

  // Paginação
  const [currentPage, setCurrentPage] = useState(1)

  // Estado de sessão
  const [differentPairIds, setDifferentPairIds] = useState<Set<string>>(new Set())
  const [skippedPairIds, setSkippedPairIds] = useState<Set<string>>(new Set())
  const [resolvedCount, setResolvedCount] = useState(0)

  // Diálogo de unificação
  const [unifyDialogOpen, setUnifyDialogOpen] = useState(false)
  const [selectedCandidate, setSelectedCandidate] = useState<DedupeCandidato | null>(null)
  const [canonicalSide, setCanonicalSide] = useState<'A' | 'B'>('A')
  const [unifying, setUnifying] = useState(false)

  // Ação de varredura
  const handleRunScan = useCallback(async () => {
    setScanning(true)
    try {
      const res: DedupeScanResponse = await dedupeClientScan()

      // Filtrar candidatos marcados como "diferentes" nesta sessão
      const filtered = res.candidatos.filter((cand) => {
        const pairKey = getPairKey(cand)
        return !differentPairIds.has(pairKey)
      })

      setCandidatos(filtered)
      setTotalFound(res.total)
      setTruncado(res.truncado)
      setHasScanned(true)
      setCurrentPage(1)

      if (filtered.length === 0) {
        toast({
          title: 'Varredura concluída',
          description: 'Nenhum par de duplicatas pendente de revisão.',
        })
      } else {
        toast({
          title: 'Varredura concluída',
          description: `${res.total} ${res.total === 1 ? 'par encontrado' : 'pares encontrados'}${
            res.truncado ? ' (exibindo os primeiros 500)' : ''
          }.`,
        })
      }
    } catch (err) {
      console.error('[RevisarDuplicatas] Erro ao rodar varredura:', err)
      toast({
        title: 'Erro na varredura',
        description: 'Não foi possível verificar os cadastros duplicados.',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleRunScan}
            className="h-8 min-h-[36px] bg-background text-foreground"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setScanning(false)
    }
  }, [differentPairIds, toast])

  // Filtragem local (useMemo)
  const filteredCandidatos = useMemo(() => {
    const term = debouncedSearch.trim().toLowerCase()
    return candidatos.filter((cand) => {
      // Filtro de confiança
      if (confiancaFilter === 'Alta' && cand.confianca !== 'Confiança alta') return false
      if (confiancaFilter === 'Média' && cand.confianca !== 'Confiança média') return false

      // Filtro por texto em nomeA ou nomeB
      if (term) {
        const matchA = cand.nomeA.toLowerCase().includes(term)
        const matchB = cand.nomeB.toLowerCase().includes(term)
        if (!matchA && !matchB) return false
      }

      return true
    })
  }, [candidatos, confiancaFilter, debouncedSearch])

  const totalPages = Math.max(1, Math.ceil(filteredCandidatos.length / PAGE_SIZE))

  // Paginação client-side (useMemo)
  const paginatedCandidatos = useMemo(() => {
    const validPage = Math.min(Math.max(1, currentPage), totalPages)
    const start = (validPage - 1) * PAGE_SIZE
    return filteredCandidatos.slice(start, start + PAGE_SIZE)
  }, [filteredCandidatos, currentPage, totalPages])

  // Ajustar página se filtros reduzirem a quantidade de páginas
  const effectivePage = Math.min(Math.max(1, currentPage), totalPages)

  const handlePrevPage = useCallback(() => {
    setCurrentPage((prev) => Math.max(1, prev - 1))
  }, [])

  const handleNextPage = useCallback(() => {
    setCurrentPage((prev) => Math.min(totalPages, prev + 1))
  }, [totalPages])

  const handleClearFilters = useCallback(() => {
    setConfiancaFilter('Todas')
    setSearchTerm('')
    setCurrentPage(1)
  }, [])

  // Ações por linha
  const handleOpenUnify = useCallback((c: DedupeCandidato) => {
    setSelectedCandidate(c)
    const suggested = calcularLadoCanonicoSugerido(c)
    setCanonicalSide(suggested)
    setUnifyDialogOpen(true)
  }, [])

  const handleMarkDifferent = useCallback((c: DedupeCandidato) => {
    const pairKey = getPairKey(c)
    setDifferentPairIds((prev) => new Set(prev).add(pairKey))
    setCandidatos((prev) => prev.filter((item) => getPairKey(item) !== pairKey))
    setResolvedCount((prev) => prev + 1)
  }, [])

  const handleSkip = useCallback((c: DedupeCandidato) => {
    const pairKey = getPairKey(c)
    setSkippedPairIds((prev) => new Set(prev).add(pairKey))
  }, [])

  // Confirmação de unificação
  const handleConfirmUnify = useCallback(async () => {
    if (!selectedCandidate) return

    const c = selectedCandidate
    const canonicoId = canonicalSide === 'A' ? c.idA : c.idB
    const duplicadoId = canonicalSide === 'A' ? c.idB : c.idA
    const pairKey = getPairKey(c)

    setUnifying(true)
    try {
      await unificarCliente({
        duplicado_id: duplicadoId,
        canonico_id: canonicoId,
      })

      toast({
        title: 'Cadastros unificados com sucesso',
        description: 'Os lançamentos foram remapeados e o cadastro duplicado foi inativado.',
      })

      setUnifyDialogOpen(false)
      setSelectedCandidate(null)

      // Remove par da lista local mantendo a página estável
      setCandidatos((prev) => prev.filter((item) => getPairKey(item) !== pairKey))
      setResolvedCount((prev) => prev + 1)
    } catch (err) {
      console.error('[RevisarDuplicatas] Erro ao unificar:', err)
      // Mostrar a causa REAL (ex.: "Failed to authenticate" = sessão expirada
      // — clique em qualquer lugar da tela re-autentica; o botão abaixo refaz
      // a unificação). Toast genérico escondia a causa e parecia bug do sistema.
      const causa =
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível unificar os cadastros selecionados.'
      const causaAmigavel = /auth|401|403/i.test(causa)
        ? 'Sua sessão expirou — faça login novamente e tente de novo (nada foi alterado).'
        : causa
      toast({
        title: 'Erro ao unificar cadastros',
        description: causaAmigavel,
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleConfirmUnify}
            className="h-8 min-h-[36px] bg-background text-foreground"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setUnifying(false)
    }
  }, [selectedCandidate, canonicalSide, toast])

  return (
    <div className="space-y-6">
      {/* Header com botão "Rodar varredura" */}
      <div className="bg-muted/40 p-4 rounded-xl border border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Sparkles className="w-5 h-5" />
              Revisar Duplicatas de Clientes
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Varredura automática para identificar clientes com nomes idênticos ou com alta
              semelhança ortográfica.
            </p>
          </div>
          {guia ? <div className="shrink-0">{guia}</div> : null}
        </div>

        <Button
          onClick={handleRunScan}
          disabled={scanning}
          className="h-11 min-h-[44px] px-5 rounded-lg bg-[#2e6073] font-semibold text-white gap-2 hover:bg-[#2e6073]/90 w-full sm:w-auto shrink-0"
        >
          {scanning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Varrendo cadastros...
            </>
          ) : (
            <>
              <Search className="w-4 h-4" />
              Rodar varredura
            </>
          )}
        </Button>
      </div>

      {/* Linha de resumo + contador de resolvidos */}
      {hasScanned && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-foreground">
              {totalFound} {totalFound === 1 ? 'par encontrado' : 'pares encontrados'}
            </span>

            {truncado && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="outline"
                      className="cursor-help gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs py-0.5"
                    >
                      <Info className="w-3 h-3" />
                      Lista truncada
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs text-xs">
                    A varredura encontrou mais de 500 pares. Apenas os 500 primeiros com maior
                    relevância e confiança são exibidos nesta rodada.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            <span className="text-xs text-muted-foreground ml-2">
              • {resolvedCount} {resolvedCount === 1 ? 'par resolvido' : 'pares resolvidos'} nesta
              sessão
            </span>
          </div>

          {candidatos.length > 0 && (
            <span className="text-xs font-medium text-muted-foreground">
              Restantes na fila: {candidatos.length}
            </span>
          )}
        </div>
      )}

      {/* Barra de Filtros Locais (acima da lista) */}
      {hasScanned && candidatos.length > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-card p-3 rounded-xl border border-border">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar por nome A ou B..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                setCurrentPage(1)
              }}
              disabled={scanning}
              className="pl-9 h-10 min-h-[40px] text-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setCurrentPage(1)
                }}
                aria-label="Limpar texto de busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-48 shrink-0">
            <Select
              value={confiancaFilter}
              onValueChange={(val) => {
                setConfiancaFilter(val as 'Todas' | 'Alta' | 'Média')
                setCurrentPage(1)
              }}
              disabled={scanning}
            >
              <SelectTrigger className="h-10 min-h-[40px] text-sm">
                <SelectValue placeholder="Confiança" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todas">Todas as confianças</SelectItem>
                <SelectItem value="Alta">Confiança alta</SelectItem>
                <SelectItem value="Média">Confiança média</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* ESTADO 1: LOADING — Skeleton rows em formato tabela */}
      {scanning && (
        <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
          <div className="divide-y divide-border">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={`skel-row-${idx}`}
                className="p-4 grid grid-cols-1 md:grid-cols-[1fr_180px_1fr_auto] gap-4 items-center"
              >
                {/* Lado A */}
                <div className="space-y-2">
                  <Skeleton className="h-5 w-44" />
                  <div className="flex gap-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                </div>

                {/* Centro */}
                <div className="flex flex-col items-center gap-1.5">
                  <Skeleton className="h-5 w-28 rounded-full" />
                  <Skeleton className="h-3.5 w-16" />
                </div>

                {/* Lado B */}
                <div className="space-y-2">
                  <Skeleton className="h-5 w-44" />
                  <div className="flex gap-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                </div>

                {/* Ações */}
                <div className="flex items-center gap-2 justify-end">
                  <Skeleton className="h-11 w-20 rounded-md" />
                  <Skeleton className="h-11 w-24 rounded-md" />
                  <Skeleton className="h-11 w-16 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ESTADO 2: EMPTY — Antes de rodar ou quando não há duplicatas */}
      {!scanning && (!hasScanned || candidatos.length === 0) && (
        <div className="bg-card rounded-xl border border-border p-12 text-center shadow-xs">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center mb-4">
              <Search className="w-8 h-8" />
            </div>

            <h3 className="text-xl font-bold text-foreground">Nenhuma duplicata encontrada</h3>

            <p className="text-sm text-muted-foreground mt-2 mb-6">
              Rode a varredura para procurar cadastros com nomes idênticos ou parecidos.
            </p>

            <Button
              onClick={handleRunScan}
              disabled={scanning}
              className="h-11 min-h-[44px] px-6 rounded-lg bg-[#2e6073] font-semibold text-white gap-2 hover:bg-[#2e6073]/90"
            >
              <RefreshCw className="w-4 h-4" />
              Rodar varredura
            </Button>
          </div>
        </div>
      )}

      {/* ESTADO 2B: EMPTY por filtros locais */}
      {!scanning && hasScanned && candidatos.length > 0 && filteredCandidatos.length === 0 && (
        <div className="bg-card rounded-xl border border-border p-10 text-center shadow-xs">
          <div className="max-w-md mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-2xl bg-muted text-muted-foreground flex items-center justify-center mb-3">
              <Search className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              Nenhum par corresponde aos filtros aplicados
            </h3>
            <p className="text-xs text-muted-foreground mt-1 mb-5">
              Tente redefinir a busca por nome ou a seleção de confiança.
            </p>
            <Button
              onClick={handleClearFilters}
              variant="outline"
              className="h-11 min-h-[44px] px-4 font-medium"
            >
              Limpar filtros
            </Button>
          </div>
        </div>
      )}

      {/* LISTA COMPACTA EM FORMATO TABELA (50 pares por página) */}
      {!scanning && hasScanned && paginatedCandidatos.length > 0 && (
        <TooltipProvider>
          <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs animate-in fade-in duration-300">
            {/* Header da tabela (apenas desktop/tablet) */}
            <div className="hidden md:grid grid-cols-[1fr_190px_1fr_auto] gap-4 px-4 py-3 bg-muted/40 border-b border-border text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <div>Registro A</div>
              <div className="text-center">Confiança / Score</div>
              <div>Registro B</div>
              <div className="text-right pr-2">Ações</div>
            </div>

            {/* Linhas */}
            <div className="divide-y divide-border">
              {paginatedCandidatos.map((c) => {
                const pairKey = getPairKey(c)
                const isSkipped = skippedPairIds.has(pairKey)
                const metaA = renderOrigemData(c.criadoA, c.origemCadastroA)
                const metaB = renderOrigemData(c.criadoB, c.origemCadastroB)

                return (
                  <div
                    key={pairKey}
                    className={`p-4 transition-colors duration-150 ${
                      isSkipped
                        ? 'bg-muted/15 opacity-70 border-l-2 border-l-muted-foreground/40'
                        : 'hover:bg-muted/20'
                    }`}
                  >
                    {/* Modo Desktop: Linha em formato tabela */}
                    <div className="hidden md:grid grid-cols-[1fr_190px_1fr_auto] gap-4 items-center">
                      {/* Célula Esquerda: Registro A */}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-foreground text-sm truncate max-w-full">
                            {c.nomeA}
                          </span>
                          {c.ponteA && (
                            <Badge
                              variant="secondary"
                              className="text-[0.68rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30 font-medium shrink-0"
                            >
                              Ponte Mogo
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                          {metaA && <span>{metaA}</span>}
                          {metaA && <span>•</span>}
                          <span className="font-medium">
                            {c.lancamentosA} {c.lancamentosA === 1 ? 'lanç' : 'lanç'}
                          </span>
                        </div>
                      </div>

                      {/* Célula Central: Confiança e Score com Tooltip do Motivo */}
                      <div className="flex flex-col items-center justify-center text-center gap-1">
                        {c.evidencia && (
                          <span
                            className={`text-[0.65rem] font-semibold leading-tight max-w-[180px] ${
                              c.tier === 'C'
                                ? 'text-red-600 dark:text-red-400'
                                : c.tier === 'A'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {c.tier ? `Tier ${c.tier} · ` : ''}
                            {c.evidencia}
                            {c.tamanhoGrupo && c.tamanhoGrupo > 2
                              ? ` · ${c.tamanhoGrupo} cadastros`
                              : ''}
                          </span>
                        )}
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help inline-flex">
                              <Badge
                                variant="outline"
                                className={`text-[0.7rem] px-2 py-0.5 font-semibold ${
                                  c.confianca === 'Confiança alta'
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {c.confianca}
                              </Badge>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs text-xs">
                            <p className="font-semibold">{c.motivo}</p>
                          </TooltipContent>
                        </Tooltip>

                        <span className="text-[0.75rem] font-mono text-muted-foreground">
                          score {c.score.toFixed(2)}
                        </span>
                      </div>

                      {/* Célula Direita: Registro B */}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-foreground text-sm truncate max-w-full">
                            {c.nomeB}
                          </span>
                          {c.ponteB && (
                            <Badge
                              variant="secondary"
                              className="text-[0.68rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30 font-medium shrink-0"
                            >
                              Ponte Mogo
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                          {metaB && <span>{metaB}</span>}
                          {metaB && <span>•</span>}
                          <span className="font-medium">
                            {c.lancamentosB} {c.lancamentosB === 1 ? 'lanç' : 'lanç'}
                          </span>
                        </div>
                      </div>

                      {/* Célula de Ações: Unificar, Diferentes, Pular */}
                      <div className="flex items-center gap-2 justify-end shrink-0">
                        <Button
                          onClick={() => handleOpenUnify(c)}
                          className="h-11 min-h-[44px] px-3.5 bg-[#2e6073] hover:bg-[#2e6073]/90 text-white font-semibold text-xs gap-1.5"
                        >
                          <GitMerge className="w-3.5 h-3.5" />
                          Unificar
                        </Button>

                        <Button
                          onClick={() => handleMarkDifferent(c)}
                          variant="outline"
                          className="h-11 min-h-[44px] px-3 border-border text-foreground hover:bg-muted text-xs font-medium"
                        >
                          Diferentes
                        </Button>

                        <Button
                          onClick={() => handleSkip(c)}
                          variant="ghost"
                          className="h-11 min-h-[44px] px-3 text-muted-foreground hover:text-foreground text-xs font-medium"
                        >
                          Pular
                        </Button>
                      </div>
                    </div>

                    {/* Modo Mobile (< md): Card empilhado mantendo todos os dados visíveis */}
                    <div className="md:hidden space-y-4">
                      {/* Centro / Metadados no topo */}
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help inline-flex">
                              <Badge
                                variant="outline"
                                className={`text-[0.7rem] px-2 py-0.5 font-semibold ${
                                  c.confianca === 'Confiança alta'
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {c.confianca}
                              </Badge>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs text-xs">
                            <p className="font-semibold">{c.motivo}</p>
                          </TooltipContent>
                        </Tooltip>

                        <span className="text-[0.75rem] font-mono text-muted-foreground">
                          score {c.score.toFixed(2)}
                        </span>
                      </div>

                      {/* Registro A */}
                      <div className="p-3 rounded-lg border border-border/80 bg-background/50 space-y-1.5">
                        <span className="text-[0.65rem] font-semibold uppercase tracking-wider text-muted-foreground block">
                          Registro A
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-foreground text-sm break-words">
                            {c.nomeA}
                          </span>
                          {c.ponteA && (
                            <Badge
                              variant="secondary"
                              className="text-[0.65rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700"
                            >
                              Ponte Mogo
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                          {metaA && <span>{metaA}</span>}
                          {metaA && <span>•</span>}
                          <span className="font-medium">
                            {c.lancamentosA} {c.lancamentosA === 1 ? 'lanç' : 'lanç'}
                          </span>
                        </div>
                      </div>

                      {/* Registro B */}
                      <div className="p-3 rounded-lg border border-border/80 bg-background/50 space-y-1.5">
                        <span className="text-[0.65rem] font-semibold uppercase tracking-wider text-muted-foreground block">
                          Registro B
                        </span>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-foreground text-sm break-words">
                            {c.nomeB}
                          </span>
                          {c.ponteB && (
                            <Badge
                              variant="secondary"
                              className="text-[0.65rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700"
                            >
                              Ponte Mogo
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                          {metaB && <span>{metaB}</span>}
                          {metaB && <span>•</span>}
                          <span className="font-medium">
                            {c.lancamentosB} {c.lancamentosB === 1 ? 'lanç' : 'lanç'}
                          </span>
                        </div>
                      </div>

                      {/* Ações Mobile */}
                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <Button
                          onClick={() => handleOpenUnify(c)}
                          className="h-11 min-h-[44px] bg-[#2e6073] hover:bg-[#2e6073]/90 text-white font-semibold text-xs gap-1"
                        >
                          <GitMerge className="w-3.5 h-3.5" />
                          Unificar
                        </Button>
                        <Button
                          onClick={() => handleMarkDifferent(c)}
                          variant="outline"
                          className="h-11 min-h-[44px] border-border text-foreground hover:bg-muted text-xs font-medium"
                        >
                          Diferentes
                        </Button>
                        <Button
                          onClick={() => handleSkip(c)}
                          variant="ghost"
                          className="h-11 min-h-[44px] text-muted-foreground hover:text-foreground text-xs font-medium"
                        >
                          Pular
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Controles de Paginação Client-Side */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-muted/30 border-t border-border text-xs text-muted-foreground">
              <div>
                Mostrando{' '}
                <span className="font-semibold text-foreground">
                  {(effectivePage - 1) * PAGE_SIZE + 1}
                </span>{' '}
                a{' '}
                <span className="font-semibold text-foreground">
                  {Math.min(effectivePage * PAGE_SIZE, filteredCandidatos.length)}
                </span>{' '}
                de{' '}
                <span className="font-semibold text-foreground">{filteredCandidatos.length}</span>{' '}
                pares
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrevPage}
                  disabled={effectivePage <= 1}
                  className="h-9 min-h-[36px] px-2.5 text-xs border-border"
                >
                  <ChevronLeft className="w-4 h-4 mr-1" />
                  Anterior
                </Button>

                <span className="px-2 font-medium text-foreground">
                  Página {effectivePage} de {totalPages}
                </span>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleNextPage}
                  disabled={effectivePage >= totalPages}
                  className="h-9 min-h-[36px] px-2.5 text-xs border-border"
                >
                  Próxima
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          </div>
        </TooltipProvider>
      )}

      {/* DIÁLOGO DE UNIFICAÇÃO (PT-BR) */}
      <Dialog open={unifyDialogOpen} onOpenChange={setUnifyDialogOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <GitMerge className="w-5 h-5 text-[#2e6073]" />
              Unificar Cadastros
            </DialogTitle>
            <DialogDescription>
              Selecione qual cadastro deve ser mantido como o registro oficial (canônico).
            </DialogDescription>
          </DialogHeader>

          {selectedCandidate && (
            <div className="space-y-5 py-2">
              <div className="space-y-3">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Escolha o cadastro canônico (oficial)
                </Label>

                <RadioGroup
                  value={canonicalSide}
                  onValueChange={(val) => setCanonicalSide(val as 'A' | 'B')}
                  className="space-y-2.5"
                >
                  {/* Opção A */}
                  <div
                    onClick={() => setCanonicalSide('A')}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      canonicalSide === 'A'
                        ? 'border-[#2e6073] bg-[#2e6073]/5'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    <RadioGroupItem value="A" id="option-a" className="mt-0.5" />
                    <div className="flex-1 space-y-1">
                      <Label
                        htmlFor="option-a"
                        className="font-bold text-foreground text-sm cursor-pointer block leading-tight"
                      >
                        {selectedCandidate.nomeA}
                      </Label>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                        <span>
                          {selectedCandidate.lancamentosA}{' '}
                          {selectedCandidate.lancamentosA === 1 ? 'lançamento' : 'lançamentos'}
                        </span>
                        {selectedCandidate.ponteA && (
                          <Badge
                            variant="secondary"
                            className="text-[0.65rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700"
                          >
                            Ponte
                          </Badge>
                        )}
                        {renderOrigemData(
                          selectedCandidate.criadoA,
                          selectedCandidate.origemCadastroA,
                        ) && (
                          <span className="text-muted-foreground">
                            •{' '}
                            {renderOrigemData(
                              selectedCandidate.criadoA,
                              selectedCandidate.origemCadastroA,
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Opção B */}
                  <div
                    onClick={() => setCanonicalSide('B')}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                      canonicalSide === 'B'
                        ? 'border-[#2e6073] bg-[#2e6073]/5'
                        : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    <RadioGroupItem value="B" id="option-b" className="mt-0.5" />
                    <div className="flex-1 space-y-1">
                      <Label
                        htmlFor="option-b"
                        className="font-bold text-foreground text-sm cursor-pointer block leading-tight"
                      >
                        {selectedCandidate.nomeB}
                      </Label>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                        <span>
                          {selectedCandidate.lancamentosB}{' '}
                          {selectedCandidate.lancamentosB === 1 ? 'lançamento' : 'lançamentos'}
                        </span>
                        {selectedCandidate.ponteB && (
                          <Badge
                            variant="secondary"
                            className="text-[0.65rem] px-1.5 py-0 h-4 bg-blue-500/10 text-blue-700"
                          >
                            Ponte
                          </Badge>
                        )}
                        {renderOrigemData(
                          selectedCandidate.criadoB,
                          selectedCandidate.origemCadastroB,
                        ) && (
                          <span className="text-muted-foreground">
                            •{' '}
                            {renderOrigemData(
                              selectedCandidate.criadoB,
                              selectedCandidate.origemCadastroB,
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </RadioGroup>
              </div>

              {/* Aviso obrigatório */}
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <p className="leading-relaxed">
                  Os lançamentos do outro cadastro serão movidos para o escolhido e ele ficará
                  inativo. Isso não pode ser desfeito aqui.
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUnifyDialogOpen(false)}
              disabled={unifying}
              className="h-11 min-h-[44px] border-border"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmUnify}
              disabled={!canonicalSide || unifying}
              className="h-11 min-h-[44px] px-5 bg-[#2e6073] text-white hover:bg-[#2e6073]/90 font-semibold gap-2"
            >
              {unifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Unificando...
                </>
              ) : (
                <>
                  <GitMerge className="w-4 h-4" />
                  Unificar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
