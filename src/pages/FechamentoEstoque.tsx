import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import { fetchFiliais } from '@/services/filiais'
import {
  listarFechamentosEstoque,
  consolidarFechamentoEstoque,
  cancelarFechamentoEstoque,
} from '@/services/fechamentosEstoque'
import type { FechamentoEstoque } from '@/types/estoque'
import type { Filial } from '@/types/inventory'

import { FechamentoSkeleton } from '@/components/fechamento/FechamentoSkeleton'
import { ConsolidacaoForm } from '@/components/fechamento/ConsolidacaoForm'
import { FechamentosList } from '@/components/fechamento/FechamentosList'
import { FechamentoDetailPanel } from '@/components/fechamento/FechamentoDetailPanel'
import { FechamentoComparativo } from '@/components/fechamento/FechamentoComparativo'
import { CancelarFechamentoDialog } from '@/components/fechamento/CancelarFechamentoDialog'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Archive,
  BarChart3,
  CheckCircle2,
  DollarSign,
  Layers,
  Percent,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { formatCurrencyValue } from '@/lib/mascara-moeda'

export default function FechamentoEstoquePage() {
  const { user, role } = useAuth()
  const { toast } = useToast()

  const isAdmin = role === 'Admin' || (user as { role?: string } | null)?.role === 'Admin'

  const [filiais, setFiliais] = useState<Filial[]>([])
  const [fechamentos, setFechamentos] = useState<FechamentoEstoque[]>([])

  // Filtros
  const [filialFiltro, setFilialFiltro] = useState<string>('todas')
  const [anoFiltro, setAnoFiltro] = useState<string>('todos')

  // Estados principais
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isConsolidating, setIsConsolidating] = useState<boolean>(false)
  const [errorGeral, setErrorGeral] = useState<string | null>(null)

  // Seleção e Diálogo
  const [selectedFechamento, setSelectedFechamento] = useState<FechamentoEstoque | null>(null)
  const [fechamentoParaCancelar, setFechamentoParaCancelar] = useState<FechamentoEstoque | null>(
    null,
  )
  const [cancelarDialogOpen, setCancelarDialogOpen] = useState<boolean>(false)

  // 1. Carregar filiais
  useEffect(() => {
    let active = true
    async function carregarFiliais() {
      try {
        const lista = await fetchFiliais()
        if (active) {
          // Manter apenas filiais ativas ou todas se nenhuma estiver marcada
          const filiaisValidas = lista.filter((f) => f.ativa !== false)
          setFiliais(filiaisValidas.length > 0 ? filiaisValidas : lista)
        }
      } catch (err) {
        console.error('[FechamentoEstoquePage] Erro ao carregar filiais:', err)
      }
    }
    carregarFiliais()
    return () => {
      active = false
    }
  }, [])

  // 2. Carregar lista de fechamentos
  const carregarFechamentos = useCallback(
    async (silencioso = false) => {
      if (!silencioso) setIsLoading(true)
      setErrorGeral(null)
      try {
        const lista = await listarFechamentosEstoque(filialFiltro, anoFiltro)
        setFechamentos(lista)
        // Se o fechamento selecionado estiver aberto, atualiza seus dados
        setSelectedFechamento((prev) => {
          if (!prev) return null
          const atualizado = lista.find((it) => it.id === prev.id)
          return atualizado || prev
        })
      } catch (err) {
        console.error('[FechamentoEstoquePage] Erro ao carregar fechamentos:', err)
        const msg = extrairMensagemErro(err)
        setErrorGeral(msg || 'Erro ao carregar lista de fechamentos de estoque.')
        toast({
          title: 'Erro ao carregar fechamentos',
          description: 'Não foi possível carregar os registros de fechamento. Tente novamente.',
          variant: 'destructive',
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={() => carregarFechamentos(false)}
              className="text-xs"
            >
              Tentar novamente
            </Button>
          ),
        })
      } finally {
        if (!silencioso) setIsLoading(false)
      }
    },
    [filialFiltro, anoFiltro, toast],
  )

  useEffect(() => {
    carregarFechamentos()
  }, [carregarFechamentos])

  // Anos disponíveis para filtro baseados nos fechamentos existentes
  const anosDisponiveis = useMemo(() => {
    const anos = new Set<string>()
    const anoAtual = new Date().getFullYear().toString()
    anos.add(anoAtual)
    for (const f of fechamentos) {
      if (f.referencia) {
        const ano = f.referencia.split('-')[0]
        if (ano && /^\d{4}$/.test(ano)) {
          anos.add(ano)
        }
      }
    }
    return Array.from(anos).sort((a, b) => b.localeCompare(a))
  }, [fechamentos])

  // Ação primária: Consolidar fechamento
  const handleConsolidar = async (dados: {
    filialId: string
    referencia: string
    dataFechamento: string
  }) => {
    setIsConsolidating(true)
    try {
      const res = await consolidarFechamentoEstoque({
        filial: dados.filialId,
        referencia: dados.referencia,
        data_fechamento: dados.dataFechamento,
      })

      toast({
        title: 'Fechamento consolidado com sucesso!',
        description: `Referência ${res.referencia} congelada com ${res.itens_total} itens e cobertura de ${res.cobertura_percentual}%.`,
      })

      await carregarFechamentos(true)

      // Abre automaticamente o fechamento recém-criado
      if (res.id) {
        const novo = await listarFechamentosEstoque(filialFiltro, anoFiltro)
        const itemCriado = novo.find((it) => it.id === res.id)
        if (itemCriado) {
          setSelectedFechamento(itemCriado)
        }
      }
    } catch (err) {
      console.error('[FechamentoEstoquePage] Falha ao consolidar:', err)
      const msg = extrairMensagemErro(err)
      toast({
        title: 'Não foi possível consolidar o fechamento',
        description:
          msg ||
          'Ocorreu um problema ao processar a consolidação. Verifique os dados e tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setIsConsolidating(false)
    }
  }

  // Ação secundária: Cancelar fechamento (exclusivo Admin)
  const handleConfirmCancelar = async (id: string, motivo: string) => {
    try {
      const res = await cancelarFechamentoEstoque({
        id,
        motivo,
      })

      toast({
        title: 'Fechamento cancelado com sucesso',
        description:
          res.mensagem || `O fechamento de referência ${res.referencia || ''} foi cancelado.`,
      })

      await carregarFechamentos(true)
    } catch (err) {
      console.error('[FechamentoEstoquePage] Erro ao cancelar fechamento:', err)
      const msg = extrairMensagemErro(err)
      toast({
        title: 'Erro ao cancelar fechamento',
        description: msg || 'Não foi possível cancelar o fechamento selecionado.',
        variant: 'destructive',
      })
      throw err
    }
  }

  const handleRequestCancelar = (f: FechamentoEstoque) => {
    setFechamentoParaCancelar(f)
    setCancelarDialogOpen(true)
  }

  // Métricas globais dos fechamentos consolidados
  const metricasGlobais = useMemo(() => {
    const consolidados = fechamentos.filter((f) => f.status === 'Consolidado')
    const totalValor = consolidados.reduce((acc, f) => acc + (f.valor_total || 0), 0)
    const totalItens = consolidados.reduce((acc, f) => acc + (f.itens_total || 0), 0)
    const mediaCobertura =
      consolidados.length > 0
        ? Math.round(
            (consolidados.reduce((acc, f) => acc + (f.cobertura_percentual || 0), 0) /
              consolidados.length) *
              10,
          ) / 10
        : 0

    return {
      totalConsolidados: consolidados.length,
      totalValor,
      totalItens,
      mediaCobertura,
    }
  }, [fechamentos])

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* STEP 1: Cabeçalho da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-primary" />
            Fechamento de Estoque
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            O fechamento congela a posição valorizada do inventário para o cálculo do custo real de
            mercadorias consumidas (CMV).
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => carregarFechamentos(false)}
          disabled={isLoading || isConsolidating}
          className="self-start sm:self-auto min-h-[44px] sm:min-h-0"
        >
          <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
      </div>

      {/* Cards de Métricas Globais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-border shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Fechamentos Consolidados
              </span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold font-mono text-foreground mt-2">
              {metricasGlobais.totalConsolidados}
            </div>
            <p className="text-[11px] text-muted-foreground/80 mt-1">posições congeladas ativas</p>
          </CardContent>
        </Card>

        <Card className="border-border shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Valor Total em Estoque
              </span>
              <DollarSign className="w-4 h-4 text-primary" />
            </div>
            <div className="text-2xl font-bold font-mono text-foreground mt-2">
              {formatCurrencyValue(metricasGlobais.totalValor, true) || 'R$ 0,00'}
            </div>
            <p className="text-[11px] text-muted-foreground/80 mt-1">
              soma das posições consolidadas
            </p>
          </CardContent>
        </Card>

        <Card className="border-border shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Total de Itens Registrados
              </span>
              <Layers className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold font-mono text-foreground mt-2">
              {metricasGlobais.totalItens}
            </div>
            <p className="text-[11px] text-muted-foreground/80 mt-1">
              itens nos fechamentos consolidados
            </p>
          </CardContent>
        </Card>

        <Card className="border-border shadow-xs">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Cobertura Média de Custo
              </span>
              <Percent className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-bold font-mono text-foreground mt-2">
              {metricasGlobais.mediaCobertura.toFixed(1).replace('.', ',')}%
            </div>
            <p className="text-[11px] text-muted-foreground/80 mt-1">
              itens com custo médio válido
            </p>
          </CardContent>
        </Card>
      </div>

      {/* STEP 2: Formulário de Consolidação */}
      <ConsolidacaoForm
        filiais={filiais}
        onConsolidar={handleConsolidar}
        loading={isConsolidating}
        disabled={isLoading}
      />

      {/* STEP 4: Painel de Detalhes se houver fechamento selecionado */}
      {selectedFechamento && (
        <FechamentoDetailPanel
          fechamento={selectedFechamento}
          filiais={filiais}
          isAdmin={isAdmin}
          onClose={() => setSelectedFechamento(null)}
          onRequestCancelar={handleRequestCancelar}
        />
      )}

      {/* STEP 7: Quatro Estados da Lista (Loading, Empty, Error, Success) */}
      {isLoading ? (
        <FechamentoSkeleton />
      ) : errorGeral ? (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="p-8 text-center space-y-3">
            <p className="text-sm font-medium text-destructive">{errorGeral}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => carregarFechamentos(false)}
              className="min-h-[44px] sm:min-h-0"
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      ) : fechamentos.length === 0 ? (
        <Card className="border-dashed border-border shadow-xs">
          <CardContent className="p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
              <Archive className="w-7 h-7" />
            </div>
            <div className="max-w-md mx-auto space-y-1">
              <h3 className="text-base font-semibold text-foreground">
                Nenhum fechamento de estoque encontrado
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Ainda não foram gerados fechamentos consolidados para os filtros selecionados. Use o
                formulário acima para consolidar a primeira competência.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        /* STEP 3: Tabela/Cards da Lista de Fechamentos */
        <FechamentosList
          fechamentos={fechamentos}
          filiais={filiais}
          filialFiltro={filialFiltro}
          anoFiltro={anoFiltro}
          anosDisponiveis={anosDisponiveis}
          onFilialChange={setFilialFiltro}
          onAnoChange={setAnoFiltro}
          onSelectFechamento={(f) => setSelectedFechamento(f)}
          selectedId={selectedFechamento?.id}
        />
      )}

      {/* STEP 5: Comparativo entre Fechamentos */}
      <FechamentoComparativo fechamentos={fechamentos} filiais={filiais} />

      {/* STEP 6: Diálogo de Cancelamento de Fechamento (Admin) */}
      <CancelarFechamentoDialog
        fechamento={fechamentoParaCancelar}
        filiais={filiais}
        open={cancelarDialogOpen}
        onOpenChange={setCancelarDialogOpen}
        onConfirmCancelar={handleConfirmCancelar}
      />
    </div>
  )
}
