import { useState, useEffect, useCallback, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MapPin, Search, Plus, X, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { fetchFiliais } from '@/services/filiais'
import { fetchAmbientesPaginated } from '@/services/ambientes'
import type { AmbienteStatusFiltro } from '@/services/ambientes'
import type { Filial } from '@/types/inventory'
import type { Ambiente } from '@/types/ambientes-templates'

/** Opcoes do filtro de status. Rótulo curto porque fica ao lado do seletor de
 *  filial e da busca, na mesma linha. */
const STATUS_OPCOES: { valor: AmbienteStatusFiltro; rotulo: string }[] = [
  { valor: 'ativos', rotulo: 'Ativos' },
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'inativos', rotulo: 'Inativos' },
]

export default function Ambientes() {
  const navigate = useNavigate()
  const { toast } = useToast()

  // Filiais state
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [selectedFilialId, setSelectedFilialId] = useState<string>('')
  const [loadingFiliais, setLoadingFiliais] = useState(true)

  // Search & pagination state
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(20)
  // Default "ativos": a grade mostra o que esta em uso. Inativo continua a um
  // clique, nao desaparece.
  const [status, setStatus] = useState<AmbienteStatusFiltro>('ativos')

  // Ambientes data state
  const [ambientes, setAmbientes] = useState<Ambiente[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Search debounce
  useEffect(() => {
    const handler = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(handler)
  }, [searchInput])

  // Load filiais on mount
  useEffect(() => {
    let mounted = true
    async function loadFiliais() {
      try {
        setLoadingFiliais(true)
        const data = await fetchFiliais()
        if (!mounted) return
        setFiliais(data)
        if (data.length > 0) {
          setSelectedFilialId(data[0].id)
        }
      } catch (err) {
        console.error(err)
        if (mounted) {
          toast({
            title: 'Não foi possível carregar as filiais',
            variant: 'destructive',
          })
        }
      } finally {
        if (mounted) setLoadingFiliais(false)
      }
    }
    loadFiliais()
    return () => {
      mounted = false
    }
  }, [toast])

  // Fetch ambientes
  const loadData = useCallback(async () => {
    if (!selectedFilialId) {
      setAmbientes([])
      setTotalItems(0)
      setTotalPages(1)
      setLoading(false)
      return
    }

    try {
      setLoading(true)
      setError(false)
      const res = await fetchAmbientesPaginated({
        page,
        perPage,
        filialId: selectedFilialId,
        search,
        status,
      })
      setAmbientes(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error(err)
      setError(true)
      toast({
        title: 'Não foi possível carregar os ambientes',
        description: 'Tente novamente clicando no botão abaixo',
        variant: 'destructive',
        action: (
          <Button variant="outline" size="sm" onClick={() => loadData()}>
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, selectedFilialId, search, status, toast])

  useEffect(() => {
    if (selectedFilialId) {
      loadData()
    }
  }, [loadData, selectedFilialId])

  // Realtime subscription on ambientes collection com proteção contra falhas
  useRealtime<Ambiente>(
    'ambientes',
    useCallback(
      (e) => {
        try {
          if (e.action === 'create' || e.action === 'update' || e.action === 'delete') {
            loadData()
          }
        } catch (realtimeErr) {
          console.warn('[Ambientes] Erro ao processar evento realtime:', realtimeErr)
        }
      },
      [loadData],
    ),
  )

  // Selected filial display name
  const selectedFilialNome = useMemo(() => {
    return filiais.find((f) => f.id === selectedFilialId)?.nome || ''
  }, [filiais, selectedFilialId])

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
              Ambientes
            </h1>
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-border bg-secondary px-2.5 py-1 text-[0.7rem] font-semibold text-secondary-foreground font-mono tabular-nums">
              {loading ? '…' : `${totalItems} ambientes`}
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Cadastre os espaços físicos de cada filial para contagens
          </p>
        </div>
        <Button
          onClick={() => navigate('/ambientes/new')}
          className="h-8 gap-1.5 rounded-sm text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Novo Ambiente
        </Button>
      </div>

      {/* Barra de filtros — UMA linha, controles em 32px (padrao Grafite).
          A filial e o eixo da tela; o status ganhou controle proprio porque
          saiu da grade (era o selo "Sim" repetido em toda linha). */}
      <div className="bg-card flex flex-wrap items-center gap-2 px-3 py-2 rounded-sm border border-border">
        <Select
          value={selectedFilialId}
          onValueChange={(v) => {
            setSelectedFilialId(v)
            setPage(1)
          }}
          disabled={loading || loadingFiliais}
        >
          <SelectTrigger
            className={`h-8 w-[190px] rounded-sm border-border bg-card text-xs ${focusCls}`}
            aria-label="Filtrar por filial"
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

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar por nome ou descrição…"
            disabled={loading || loadingFiliais}
            aria-label="Buscar por nome ou descrição"
            className={`h-8 rounded-sm border-border pl-8 pr-8 text-xs placeholder:text-muted-foreground ${focusCls}`}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Limpar busca"
              className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-6 w-6 flex items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v as AmbienteStatusFiltro)
            setPage(1)
          }}
          disabled={loading || loadingFiliais}
        >
          <SelectTrigger
            className={`h-8 w-[110px] rounded-sm border-border bg-card text-xs ${focusCls}`}
            aria-label="Filtrar por status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPCOES.map((o) => (
              <SelectItem key={o.valor} value={o.valor}>
                {o.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Main Content Area */}
      {error ? (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-border">
          <MapPin className="w-12 h-12 text-destructive" />
          <h3 className="text-lg font-semibold text-foreground">
            Não foi possível carregar os ambientes
          </h3>
          <Button
            variant="outline"
            onClick={loadData}
            className="min-h-[44px] border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
          >
            <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
          </Button>
        </div>
      ) : loading ? (
        <div className="bg-card rounded-xl border border-border p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 w-full rounded-md bg-muted/60 animate-pulse" />
          ))}
        </div>
      ) : ambientes.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border">
          <div className="w-12 h-12 rounded-full border border-border flex items-center justify-center text-muted-foreground">
            <MapPin className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-foreground">
              {status === 'inativos'
                ? 'Nenhum ambiente inativo'
                : search
                  ? 'Nenhum ambiente encontrado'
                  : 'Nenhum ambiente cadastrado'}
            </h3>
            <p className="text-xs text-muted-foreground max-w-[380px]">
              {status === 'inativos'
                ? 'Todos os ambientes desta filial estão ativos.'
                : search
                  ? 'Ajuste a busca ou o filtro de status.'
                  : 'Crie ambientes para organizar suas contagens por espaço físico.'}
            </p>
          </div>
          {!search && status !== 'inativos' && (
            <Button
              onClick={() => navigate('/ambientes/new')}
              className="h-8 gap-1.5 rounded-sm text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Criar primeiro ambiente
            </Button>
          )}
        </div>
      ) : (
        <div className="bg-card rounded-sm border border-border overflow-hidden flex flex-col">
          {/* GRADE DE CARTOES (opcao C, aprovada em 20/11/2026).
              Motivo de nao ser tabela: com a Filial presa no filtro sobram 3
              campos efetivos (Nome, Descricao, Status), e a grade de 4 colunas
              gastava 14% da largura repetindo "Santo Disco" e mais espaco com
              quatro travessoes na coluna de descricao. Aqui cada ambiente e um
              cartao: o nome e o alvo do clique, a descricao aparece so quando
              existe e o status e um ponto — nao um selo verde em toda linha. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-3">
            {ambientes.map((amb) => (
              <Link
                key={amb.id}
                to={`/ambientes/${amb.id}`}
                className="group rounded-sm border border-border bg-card px-3 py-2.5 hover:border-foreground hover:bg-[#fbfbfa] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-foreground truncate">
                    {amb.nome}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        amb.ativo ? 'bg-[#1f6b45]' : 'bg-[#b9bec6]'
                      }`}
                      aria-hidden
                    />
                    <span className="text-[11px] text-muted-foreground">
                      {amb.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                  </span>
                </div>
                {amb.descricao && (
                  <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    {amb.descricao}
                  </p>
                )}
              </Link>
            ))}
          </div>

          {/* Rodape no padrao do sistema (PaginadorGrafite) */}
          <PaginadorGrafite
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            shown={ambientes.length}
            perPage={perPage}
            onPageChange={setPage}
            onPerPageChange={(novo) => {
              setPerPage(novo)
              setPage(1)
            }}
            itemLabel="ambientes"
            loading={loading}
            idSuffix="ambientes"
          />
        </div>
      )}
    </div>
  )
}
