import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CalendarClock,
  Plus,
  Search,
  Building2,
  Calendar,
  AlertCircle,
  RefreshCw,
  FolderTree,
  Users,
} from 'lucide-react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { useCompromissos } from '@/hooks/use-compromissos'
import { fetchFiliaisForSelect } from '@/services/compromissos'
import type { FilialOption } from '@/types/compromissos'
import {
  computeCompromissoStatus,
  formatDataVencimento,
  getTipoBadgeClass,
} from '@/lib/compromisso-utils'

/* ============================================================
   COMPROMISSOS — grade de cartoes (proposta D, aprovada 20/11/2026)

   O que mudou e por que:

   1. SEM BOTAO NO CARTAO. O lapis de editar saiu. O cartao inteiro e o
      caminho de acesso, e o TITULO ganha sublinhado no hover — sem isso,
      tirar o botao deixaria o cartao sem nenhuma pista de que abre algo.

   2. TAG DE TIPO MANTIDA, MAS MUDOU DE LUGAR. Antes ela ficava na primeira
      linha, brigando com o titulo e com o lapis. Agora abre a faixa de
      campos. A cor continua distinguindo o tipo (que e o pedido).

   3. O RODAPE E UMA ANCORA FIXA — foi o motivo da proposta. Havia DUAS
      causas de flutuacao: (a) cartao com 2 campos deixava o pe mais alto
      que um com 3; (b) o "X dias" ficava numa SEGUNDA LINHA dentro do bloco
      de status, entao dias longos empurravam o rodape. Agora:
        - `margin-top: auto` empurra o rodape para o pe do cartao;
        - `min-height` de 38px garante que a faixa nao encolha;
        - status e dias dividem a MESMA linha.
      Resultado medido no mock: cartoes de 2 e 3 campos com a mesma altura
      e o mesmo pe.

   4. Controles em 32px (o resto do sistema ja estava; aqui eram 44px).
   ============================================================ */

/* A cor da tag de TIPO vem de `getTipoBadgeClass` (lib/compromisso-utils),
   que ja cobre os 6 tipos do dominio — Licenca, Certificado, Contrato,
   Seguro, Alvara e Outro. Nao criar um mapa paralelo aqui: dois mapas de cor
   para o mesmo conceito divergem na primeira mudanca. */

const FILTRO_STATUS = ['Vigente', 'Atenção', 'Vencido', 'Renovado', 'Arquivado']
export default function Compromissos() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { data, status, error, refetch, filters } = useCompromissos()
  const [filiais, setFiliais] = useState<FilialOption[]>([])
  const [loadingFiliais, setLoadingFiliais] = useState(true)

  // Carrega filiais para o seletor de filtros
  useEffect(() => {
    let mounted = true
    fetchFiliaisForSelect()
      .then((res) => {
        if (mounted) {
          setFiliais(res)
        }
      })
      .catch((err) => {
        console.warn('Erro ao carregar filiais para filtro:', err)
      })
      .finally(() => {
        if (mounted) setLoadingFiliais(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  // Disparo de toast em caso de erro da listagem
  useEffect(() => {
    if (status === 'error' && error) {
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar compromissos',
        description: 'Não foi possível carregar os compromissos. Tente novamente.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            className="h-8 border-white/30 text-white hover:bg-white/10"
          >
            Tentar novamente
          </Button>
        ),
      })
    }
  }, [status, error, refetch, toast])

  const isLoading = status === 'loading'
  const isError = status === 'error'
  const isEmpty = status === 'success' && (!data?.items || data.items.length === 0)
  const temFiltro = Boolean(filters.search || filters.filialId || filters.status)

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Compromissos</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Acompanhamento de licenças, certificados, contratos e prazos de renovação.
          </p>
        </div>
        <Button asChild className="shrink-0 h-8 gap-1.5 rounded-sm text-xs font-medium">
          <Link to="/compromissos/new">
            <Plus className="w-3.5 h-3.5" />
            Novo Compromisso
          </Link>
        </Button>
      </div>

      {/* Barra de filtros — uma linha, controles em 32px (padrao Grafite) */}
      <div className="bg-card flex flex-wrap items-center gap-2 px-3 py-2 rounded-sm border border-border">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Buscar por título…"
            value={filters.search}
            onChange={(e) => filters.setSearch(e.target.value)}
            disabled={isLoading}
            aria-label="Buscar por título"
            className="h-8 rounded-sm pl-8 text-xs placeholder:text-muted-foreground"
          />
        </div>

        <Select
          value={filters.filialId ?? 'all'}
          onValueChange={(val) => filters.setFilialId(val === 'all' ? null : val)}
          disabled={isLoading || loadingFiliais}
        >
          <SelectTrigger
            className="h-8 w-[180px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por filial"
          >
            <SelectValue placeholder="Todas as filiais" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as filiais</SelectItem>
            {filiais.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.status ?? 'all'}
          onValueChange={(val) => filters.setStatus(val === 'all' ? null : val)}
          disabled={isLoading}
        >
          <SelectTrigger
            className="h-8 w-[140px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por status"
          >
            <SelectValue placeholder="Todos os status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            {FILTRO_STATUS.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 1. LOADING — o skeleton repete a anatomia do cartao real (titulo,
             campos e rodape de 38px) para a tela nao "pular" ao carregar. */}
      {isLoading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="border border-border bg-card flex flex-col rounded-sm overflow-hidden"
            >
              <div className="p-3 pb-0 min-h-[46px]">
                <Skeleton className="h-4 w-4/5" />
              </div>
              <div className="p-3 space-y-2 flex-1">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-2/3" />
              </div>
              <div className="border-t border-[#eceef1] px-3 py-2 min-h-[38px] flex items-center justify-between">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-4 w-16" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. ERRO */}
      {!isLoading && isError && (
        <div className="rounded-sm border border-destructive/30 bg-destructive/5 p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-destructive mx-auto" />
          <div className="space-y-1">
            <h3 className="font-semibold text-foreground text-sm">
              Não foi possível carregar os compromissos
            </h3>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Ocorreu uma falha na comunicação com o servidor. Verifique sua conexão e tente
              novamente.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => refetch()}
            className="h-8 gap-1.5 rounded-sm text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* 3. VAZIO — a mensagem muda com o motivo. Antes dizia "Nenhum
             compromisso cadastrado" mesmo quando o filtro escondia tudo. */}
      {!isLoading && !isError && isEmpty && (
        <div className="rounded-sm border border-dashed border-border bg-card p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-full border border-border text-muted-foreground flex items-center justify-center mx-auto">
            <CalendarClock className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="font-semibold text-foreground text-sm">
              {temFiltro ? 'Nenhum compromisso encontrado' : 'Nenhum compromisso cadastrado'}
            </h3>
            <p className="text-xs text-muted-foreground">
              {temFiltro
                ? 'Ajuste a busca ou os filtros de filial e status.'
                : 'Cadastre licenças, certificados, contratos e outros prazos para receber alertas de renovação.'}
            </p>
          </div>
          {!temFiltro && (
            <Button asChild className="h-8 gap-1.5 rounded-sm text-xs font-medium">
              <Link to="/compromissos/new">
                <Plus className="w-3.5 h-3.5" />
                Criar primeiro compromisso
              </Link>
            </Button>
          )}
        </div>
      )}

      {/* 4. GRADE DE CARTOES */}
      {!isLoading && !isError && !isEmpty && data && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 animate-in fade-in duration-200">
          {data.items.map((item) => {
            const computed = computeCompromissoStatus(
              item.data_vencimento,
              item.dias_alerta,
              item.status,
            )
            const filialNome = item.expand?.filial_id?.nome || 'Filial não informada'
            const listaResp = item.responsaveis || []

            let responsavelText = ''
            if (listaResp.length > 0) {
              responsavelText =
                listaResp.length <= 2
                  ? listaResp.map((r) => r.name).join(', ')
                  : `${listaResp
                      .slice(0, 2)
                      .map((r) => r.name)
                      .join(', ')} +${listaResp.length - 2} mais`
            }

            return (
              <div
                key={item.id}
                onClick={() => navigate(`/compromissos/${item.id}`)}
                tabIndex={0}
                role="button"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    navigate(`/compromissos/${item.id}`)
                  }
                }}
                className="group border border-border bg-card flex flex-col cursor-pointer rounded-sm transition-colors hover:border-[#9aa2ad] hover:shadow-[0_2px_6px_rgba(17,20,24,0.07)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
              >
                {/* Faixa 1: titulo. Altura minima fixa (2 linhas) para os
                    titulos curtos e longos comecarem o resto na mesma linha. */}
                <div className="px-3 pt-3 min-h-[46px] flex items-start">
                  <h3 className="font-bold text-[13px] leading-tight text-foreground line-clamp-2 group-hover:underline decoration-1 underline-offset-2">
                    {item.titulo}
                  </h3>
                </div>

                {/* Faixa 2: campos. Cresce e EMPURRA o rodape para o pe. */}
                <div className="px-3 pt-2 pb-2.5 flex-1 flex flex-col gap-1">
                  <Badge
                    variant="outline"
                    className={`w-fit text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0 border ${getTipoBadgeClass(item.tipo)}`}
                  >
                    {item.tipo}
                  </Badge>

                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-h-[15px]">
                    <Building2 className="w-[11px] h-[11px] shrink-0 text-[#a4a9b2]" />
                    <span className="truncate">{filialNome}</span>
                  </div>

                  {item.plano_conta_id && item.expand?.plano_conta_id?.nome && (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-h-[15px]">
                      <FolderTree className="w-[11px] h-[11px] shrink-0 text-[#a4a9b2]" />
                      <span className="truncate">{item.expand.plano_conta_id.nome}</span>
                    </div>
                  )}

                  {responsavelText && (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground min-h-[15px]">
                      <Users className="w-[11px] h-[11px] shrink-0 text-[#a4a9b2]" />
                      <span className="truncate" title={listaResp.map((r) => r.name).join(', ')}>
                        {responsavelText}
                      </span>
                    </div>
                  )}
                </div>

                {/* Faixa 3: RODAPE ANCORA. margin-top:auto empurra para o pe;
                    min-height 38px impede que encolha nos cartoes de 2 campos;
                    status e dias na MESMA linha para dias longos nao crescerem. */}
                <div className="mt-auto border-t border-[#eceef1] px-3 py-2 min-h-[38px] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground whitespace-nowrap">
                    <Calendar className="w-[11px] h-[11px] text-[#a4a9b2]" />
                    {formatDataVencimento(item.data_vencimento)}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0 border ${computed.badgeClass}`}
                    >
                      {computed.label}
                    </Badge>
                    <span className="text-[10.5px] text-muted-foreground tabular-nums whitespace-nowrap">
                      {computed.daysText}
                    </span>
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
