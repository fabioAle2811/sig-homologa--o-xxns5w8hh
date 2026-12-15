import { useEffect, useState, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  TableProperties,
  Layers,
  TrendingUp,
  PieChart as PieIcon,
  FileUp,
  ArrowRight,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import pb from '@/lib/pocketbase/client'
import useRealtime from '@/hooks/use-realtime'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import VendasResumo from '@/components/VendasResumo'
import RotinasStatus from '@/components/RotinasStatus'
import type { SKU, Grupo, Filial } from '@/types/inventory'
import {
  type F360Filters,
  type F360DashboardData,
  resolverIntervaloPreset,
  carregarDadosF360Dashboard,
} from '@/services/dashboard-f360'
import { DashboardFiltrosBar } from '@/components/dashboard-f360/DashboardFiltrosBar'
import { PainelVendasCard } from '@/components/dashboard-f360/PainelVendasCard'
import ProjecaoVendasCard from '@/components/dashboard-f360/ProjecaoVendasCard'
import { HojeCard } from '@/components/dashboard-f360/HojeCard'
import { ConciliacaoCard } from '@/components/dashboard-f360/ConciliacaoCard'
import { AnaliseVendasCard } from '@/components/dashboard-f360/AnaliseVendasCard'
import { AnaliseVendasModal } from '@/components/dashboard-f360/AnaliseVendasModal'

export default function Index() {
  const navigate = useNavigate()

  // --- Estados do Dashboard Original SIGGSD ---
  const [skus, setSkus] = useState<SKU[]>([])
  const [grupos, setGrupos] = useState<Grupo[]>([])
  const [loadingOriginal, setLoadingOriginal] = useState(true)

  // --- Estados dos Novos Blocos F360 ---
  const [filiaisDisponiveis, setFiliaisDisponiveis] = useState<{ id: string; nome: string }[]>([])
  const defaultDates = useMemo(() => resolverIntervaloPreset('acumulado_30'), [])
  const [f360Filters, setF360Filters] = useState<F360Filters>({
    preset: 'acumulado_30',
    dataInicio: defaultDates.dataInicio,
    dataFim: defaultDates.dataFim,
    filial: '', // Todas
  })
  const [f360Data, setF360Data] = useState<F360DashboardData | null>(null)
  const [f360Loading, setF360Loading] = useState(true)
  const [modalAnaliseOpen, setModalAnaliseOpen] = useState(false)

  // Carregar filiais disponíveis para o filtro
  useEffect(() => {
    let cancel = false
    pb.collection('filiais')
      .getFullList<Filial>({
        filter: 'ativa = true',
        sort: 'nome',
        requestKey: null,
      })
      .then((res) => {
        if (!cancel) {
          setFiliaisDisponiveis(res.map((f) => ({ id: f.id, nome: f.nome })))
        }
      })
      .catch((err) => console.error('Erro ao buscar filiais para filtro:', err))

    return () => {
      cancel = true
    }
  }, [])

  // Carregar dados F360 sempre que filtros mudarem
  const loadF360Data = useCallback(async (filters: F360Filters) => {
    setF360Loading(true)
    try {
      const res = await carregarDadosF360Dashboard(filters)
      setF360Data(res)
    } catch (err) {
      console.error('[Dashboard] Erro ao carregar blocos F360:', err)
    } finally {
      setF360Loading(false)
    }
  }, [])

  useEffect(() => {
    loadF360Data(f360Filters)
  }, [f360Filters, loadF360Data])

  const handleFilterChange = (updated: Partial<F360Filters>) => {
    setF360Filters((prev) => {
      let novaDataInicio = updated.dataInicio ?? prev.dataInicio
      let novaDataFim = updated.dataFim ?? prev.dataFim
      const novoPreset = updated.preset ?? prev.preset

      if (updated.preset && updated.preset !== 'personalizado') {
        const datasResolvidas = resolverIntervaloPreset(updated.preset)
        novaDataInicio = datasResolvidas.dataInicio
        novaDataFim = datasResolvidas.dataFim
      }

      return {
        ...prev,
        ...updated,
        preset: novoPreset,
        dataInicio: novaDataInicio,
        dataFim: novaDataFim,
      }
    })
  }

  // --- Carregamento de Insumos e Mogo original ---
  const loadData = async () => {
    setLoadingOriginal(true)
    try {
      const [skusRes, gruposRes] = await Promise.all([
        pb.collection('skus').getFullList<SKU>({ sort: 'codigo', requestKey: null }),
        pb.collection('mogo_tabela').getFullList<Grupo>({ sort: 'cod_grupo', requestKey: null }),
      ])
      setSkus(skusRes)
      setGrupos(gruposRes)
    } catch (e) {
      console.error('Error loading dashboard data', e)
    } finally {
      setLoadingOriginal(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Realtime updates
  useRealtime('skus', () => {
    loadData()
  })

  useRealtime('mogo_tabela', () => {
    loadData()
  })

  const totalInsumos = skus.length
  const totalGrupos = grupos.length

  const custosVariaveisCount = useMemo(() => {
    return skus.filter(
      (s) =>
        Number(s.cod_chave) === 3000 || s.chave?.trim().toUpperCase().includes('CUSTOS VARIAVEIS'),
    ).length
  }, [skus])

  const despesasFixasCount = useMemo(() => {
    return skus.filter(
      (s) =>
        Number(s.cod_chave) === 4000 || s.chave?.trim().toUpperCase().includes('DESPESAS FIXAS'),
    ).length
  }, [skus])

  const groupBarData = useMemo(() => {
    const countsMap = new Map<string, number>()
    for (const sku of skus) {
      const gName = sku.grupo || 'Outros'
      countsMap.set(gName, (countsMap.get(gName) || 0) + 1)
    }
    return Array.from(countsMap.entries())
      .map(([grupo, count]) => ({ grupo, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
  }, [skus])

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#a7c5c9] pb-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[#6a1228]">
            FRANK SIG
          </h1>
          <p className="text-sm text-[#2e6073] mt-1">Sistema&nbsp;Integrado de Gestão</p>
        </div>
      </div>

      {/* ======================================================== */}
      {/* SEÇÃO F360: FILTROS + BLOCOS FUNCIONAIS                  */}
      {/* ======================================================== */}
      <section className="space-y-4">
        {/* Barra de Filtros: Período Presets (Acumulado 30d default) + Filiais */}
        <DashboardFiltrosBar
          filters={f360Filters}
          onChange={handleFilterChange}
          filiaisDisponiveis={filiaisDisponiveis}
          loading={f360Loading}
        />

        {/* 1. Painel de Vendas (Valor total, transações, gráfico linha/área, KPIs inferiores) */}
        {f360Data && (
          <PainelVendasCard
            data={f360Data.painelVendas}
            dataInicio={f360Data.janela.dataInicio}
            dataFim={f360Data.janela.dataFim}
            loading={f360Loading}
            onAbrirAnaliseModalidades={() => setModalAnaliseOpen(true)}
          />
        )}

        {/* 2 & 3. Grade lado a lado: Card "Hoje" e Card "Conciliação" */}
        {f360Data && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <HojeCard data={f360Data.hoje} loading={f360Loading} />
            <ConciliacaoCard data={f360Data.conciliacao} loading={f360Loading} />
          </div>
        )}

        {/* 4. Análise de Vendas (Pizza por modalidade com legenda e percentual) */}
        {f360Data && (
          <AnaliseVendasCard
            data={f360Data.analiseModalidades}
            valorTotal={f360Data.painelVendas.valorTotal}
            dataInicio={f360Data.janela.dataInicio}
            dataFim={f360Data.janela.dataFim}
            filialNome={f360Filters.filial}
            loading={f360Loading}
          />
        )}

        {/* Modal de Análise de Vendas (aberto via botão "Detalhes das vendas" ou no cabeçalho) */}
        {f360Data && (
          <AnaliseVendasModal
            open={modalAnaliseOpen}
            onOpenChange={setModalAnaliseOpen}
            data={f360Data.analiseModalidades}
            valorTotal={f360Data.painelVendas.valorTotal}
            dataInicio={f360Data.janela.dataInicio}
            dataFim={f360Data.janela.dataFim}
            filialNome={f360Filters.filial}
          />
        )}
      </section>

      {/* Divisor elegante de transição para o conteúdo original preservado */}
      <div className="pt-2 border-t border-[#a7c5c9]/40" />

      {/* BLOCO 1 — Vendas (cards por filial + 30 dias) */}
      <VendasResumo filialId={f360Filters.filial} />

      {/* BLOCO 1.1 — Projeção de fechamento do mês corrente (segue os filtros de data) */}
      <ProjecaoVendasCard
        dataInicio={f360Filters.dataInicio}
        dataFim={f360Filters.dataFim}
        filial={f360Filters.filial}
      />

      {/* BLOCO 2 — Rotinas diárias (cards densos) */}
      <RotinasStatus />

      {/* BLOCO 3 — Catálogo de insumos (secundário) */}
      <div className="pt-1">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#2e6073]">
            Catálogo de Insumos
          </h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/insumos')}
            className="text-xs text-primary hover:text-[#731e34] hover:bg-primary/10"
          >
            Abrir insumos <ArrowRight className="w-3.5 h-3.5 ml-1" />
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          {[
            {
              titulo: 'Insumos',
              valor: totalInsumos,
              icone: <TableProperties className="w-3.5 h-3.5" />,
            },
            { titulo: 'Grupos', valor: totalGrupos, icone: <Layers className="w-3.5 h-3.5" /> },
            {
              titulo: 'Custos Variáveis',
              valor: custosVariaveisCount,
              icone: <TrendingUp className="w-3.5 h-3.5" />,
            },
            {
              titulo: 'Despesas Fixas',
              valor: despesasFixasCount,
              icone: <PieIcon className="w-3.5 h-3.5" />,
            },
          ].map((c) => (
            <Card key={c.titulo} className="border-[#a7c5c9] bg-white shadow-2xs">
              <CardContent className="p-3">
                <div className="flex items-center gap-2 text-[#2e6073]">
                  {c.icone}
                  <span className="text-[10px] font-semibold uppercase tracking-wider">
                    {c.titulo}
                  </span>
                </div>
                <div className="text-xl font-extrabold text-[#6a1228] tabular-nums mt-1">
                  {c.valor}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {totalInsumos > 0 && (
          <Card className="border-[#a7c5c9] bg-white shadow-2xs">
            <CardHeader className="pb-1">
              <CardTitle className="text-sm font-bold text-[#6a1228]">
                Insumos por Grupo (top 8)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[220px] w-full pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={groupBarData}
                    layout="vertical"
                    margin={{ top: 0, right: 20, left: 30, bottom: 0 }}
                  >
                    <XAxis type="number" stroke="#a7c5c9" fontSize={10} tickLine={false} />
                    <YAxis
                      dataKey="grupo"
                      type="category"
                      stroke="#6a1228"
                      fontSize={10}
                      width={130}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#6a1228',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#f6f1ea',
                        fontSize: '11px',
                      }}
                      itemStyle={{ color: '#f6f1ea' }}
                      labelStyle={{ color: '#f6f1ea', fontWeight: 700 }}
                      formatter={(val: number) => [`${val} itens`, 'Quantidade']}
                    />
                    <Bar
                      dataKey="count"
                      fill="#912b45"
                      radius={[0, 4, 4, 0]}
                      cursor="pointer"
                      onClick={(data: any) => {
                        if (data && data.grupo) {
                          navigate(`/insumos?grupo=${encodeURIComponent(String(data.grupo))}`)
                        }
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        )}

        {totalInsumos === 0 && !loadingOriginal && (
          <div className="p-6 rounded-2xl bg-white border border-[#a7c5c9] text-center space-y-3 shadow-2xs">
            <div className="w-10 h-10 rounded-full bg-primary/10 text-primary mx-auto flex items-center justify-center">
              <FileUp className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">Nenhum insumo importado ainda</h3>
              <p className="text-sm text-foreground/70 max-w-md mx-auto mt-1">
                Importe a planilha Excel para carregar os insumos do estoque.
              </p>
            </div>
            <Button
              onClick={() => navigate('/importar')}
              className="bg-primary hover:bg-[#731e34] text-primary-foreground"
            >
              Importar Planilha de Insumos
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
