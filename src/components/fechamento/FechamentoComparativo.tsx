import React, { useState, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatCurrencyValue } from '@/lib/mascara-moeda'
import type { FechamentoEstoque } from '@/types/estoque'
import type { Filial } from '@/types/inventory'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  Calculator,
  Info,
} from 'lucide-react'

interface FechamentoComparativoProps {
  fechamentos: FechamentoEstoque[]
  filiais: Filial[]
}

/**
 * Converte referência YYYY-MM para número inteiro de meses desde o ano zero
 * para verificar se dois fechamentos são meses consecutivos.
 */
function mesIndex(ref: string): number {
  if (!ref) return 0
  const [anoStr, mesStr] = ref.split('-')
  const ano = parseInt(anoStr, 10) || 0
  const mes = parseInt(mesStr, 10) || 0
  return ano * 12 + mes
}

function formatRef(refStr: string): string {
  if (!refStr) return '—'
  const parts = refStr.split('-')
  if (parts.length === 2) {
    return `${parts[1]}/${parts[0]}`
  }
  return refStr
}

export const FechamentoComparativo: React.FC<FechamentoComparativoProps> = ({
  fechamentos,
  filiais,
}) => {
  // Filtramos por filial ativa nos fechamentos
  const [filialSelecionada, setFilialSelecionada] = useState<string>('')
  const [fechamentoAnteriorId, setFechamentoAnteriorId] = useState<string>('')
  const [fechamentoAtualId, setFechamentoAtualId] = useState<string>('')

  // Filiais que têm pelo menos 2 fechamentos para comparar
  const filiaisComFechamentos = useMemo(() => {
    const filialIds = Array.from(new Set(fechamentos.map((f) => f.filial)))
    return filiais.filter((f) => filialIds.includes(f.id))
  }, [fechamentos, filiais])

  // Ajustar filial inicial
  const filialEfetiva = filialSelecionada || filiaisComFechamentos[0]?.id || ''

  // Fechamentos da filial efetiva ordenados por referência crescente
  const fechamentosDaFilial = useMemo(() => {
    if (!filialEfetiva) return []
    return fechamentos
      .filter((f) => f.filial === filialEfetiva && f.status !== 'Cancelado')
      .sort((a, b) => a.referencia.localeCompare(b.referencia))
  }, [fechamentos, filialEfetiva])

  // Obter fechamentos selecionados
  const fechamentoAnterior = useMemo(() => {
    if (fechamentoAnteriorId) {
      return fechamentosDaFilial.find((f) => f.id === fechamentoAnteriorId) || null
    }
    // Default: penúltimo fechamento disponível
    if (fechamentosDaFilial.length >= 2) {
      return fechamentosDaFilial[fechamentosDaFilial.length - 2]
    }
    return fechamentosDaFilial[0] || null
  }, [fechamentosDaFilial, fechamentoAnteriorId])

  const fechamentoAtual = useMemo(() => {
    if (fechamentoAtualId) {
      return fechamentosDaFilial.find((f) => f.id === fechamentoAtualId) || null
    }
    // Default: último fechamento disponível
    if (fechamentosDaFilial.length >= 2) {
      return fechamentosDaFilial[fechamentosDaFilial.length - 1]
    }
    return fechamentosDaFilial[fechamentosDaFilial.length - 1] || null
  }, [fechamentosDaFilial, fechamentoAtualId])

  // Verificar se são meses consecutivos
  const spanMonths = useMemo(() => {
    if (!fechamentoAnterior || !fechamentoAtual) return 0
    const idxAnt = mesIndex(fechamentoAnterior.referencia)
    const idxAtual = mesIndex(fechamentoAtual.referencia)
    return Math.abs(idxAtual - idxAnt)
  }, [fechamentoAnterior, fechamentoAtual])

  const saoConsecutivos = spanMonths === 1

  // Cálculos do comparativo
  const comparacao = useMemo(() => {
    if (!fechamentoAnterior || !fechamentoAtual) return null

    const valAnt = Number(fechamentoAnterior.valor_total) || 0
    const valAtual = Number(fechamentoAtual.valor_total) || 0

    // Variação do estoque: Estoque Final (atual) - Estoque Inicial (anterior)
    const variacao = Math.round((valAtual - valAnt) * 100) / 100

    // Movimentação líquida do período:
    // Se o estoque aumentou (variacao > 0): entradas líquidas implícitas superaram saídas
    // Se o estoque diminuiu (variacao < 0): saídas líquidas implícitas superaram entradas
    const entradaImplicita = variacao > 0 ? variacao : 0
    const saidaImplicita = variacao < 0 ? Math.abs(variacao) : 0

    // Custo Real de Mercadorias Consumidas (Fórmula em palavras):
    // Custo Real = Estoque Inicial (fechamento anterior) + Entradas do período - Estoque Final (fechamento atual)
    // Na ausência de registro externo isolado de compras/entradas, a variação líquida reflete o consumo deduzido:
    const custoRealConsumo = Math.max(
      0,
      Math.round((valAnt + entradaImplicita - valAtual) * 100) / 100,
    )

    const pctVariacao = valAnt > 0 ? Math.round((variacao / valAnt) * 1000) / 10 : 0

    return {
      valAnt,
      valAtual,
      variacao,
      pctVariacao,
      entradaImplicita,
      saidaImplicita,
      custoRealConsumo,
    }
  }, [fechamentoAnterior, fechamentoAtual])

  if (fechamentosDaFilial.length < 2) {
    return (
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-primary" />
            Comparativo de Fechamentos e Custo Real
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="p-6 text-center border border-dashed rounded-lg border-border text-muted-foreground text-sm">
            <Info className="w-6 h-6 mx-auto mb-2 text-muted-foreground/60" />
            São necessários pelo menos 2 fechamentos consolidados da mesma filial para apurar o
            comparativo e a variação do custo real.
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-4 border-b border-border/70">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-primary" />
              Comparativo de Fechamentos e Custo Real
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Compare duas posições congeladas da mesma filial para apurar o consumo e a evolução
              patrimonial.
            </p>
          </div>

          {/* Seletor de Filial do Comparativo */}
          <div className="w-full sm:w-56">
            <Select
              value={filialEfetiva}
              onValueChange={(val) => {
                setFilialSelecionada(val)
                setFechamentoAnteriorId('')
                setFechamentoAtualId('')
              }}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Filial para comparação" />
              </SelectTrigger>
              <SelectContent>
                {filiaisComFechamentos.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.nome_fantasia || f.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 space-y-5">
        {/* Seletores dos dois fechamentos */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Fechamento Inicial (Base)</label>
            <Select value={fechamentoAnterior?.id || ''} onValueChange={setFechamentoAnteriorId}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue placeholder="Selecione o fechamento inicial" />
              </SelectTrigger>
              <SelectContent>
                {fechamentosDaFilial.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {formatRef(f.referencia)} —{' '}
                    {formatCurrencyValue(f.valor_total, true) || 'R$ 0,00'} ({f.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">Fechamento Final (Atual)</label>
            <Select value={fechamentoAtual?.id || ''} onValueChange={setFechamentoAtualId}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue placeholder="Selecione o fechamento final" />
              </SelectTrigger>
              <SelectContent>
                {fechamentosDaFilial.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {formatRef(f.referencia)} —{' '}
                    {formatCurrencyValue(f.valor_total, true) || 'R$ 0,00'} ({f.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* STEP 5: Aviso quando os fechamentos não são de meses consecutivos */}
        {!saoConsecutivos && (
          <Alert className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-sm font-semibold">
              Aviso: Comparação entre períodos não consecutivos ({spanMonths} meses de intervalo)
            </AlertTitle>
            <AlertDescription className="text-xs mt-1 text-amber-800 dark:text-amber-300 leading-relaxed">
              Os fechamentos selecionados (
              {fechamentoAnterior ? formatRef(fechamentoAnterior.referencia) : '—'} e{' '}
              {fechamentoAtual ? formatRef(fechamentoAtual.referencia) : '—'}) não pertencem a meses
              consecutivos. Os indicadores calculados refletem a variação agregada de múltiplos
              períodos somados.
            </AlertDescription>
          </Alert>
        )}

        {/* Indicadores do Comparativo */}
        {comparacao && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Valor do Fechamento Anterior */}
              <div className="p-4 rounded-lg border border-border bg-card">
                <div className="text-xs text-muted-foreground font-medium">
                  Posição inicial (
                  {fechamentoAnterior ? formatRef(fechamentoAnterior.referencia) : '—'})
                </div>
                <div className="text-lg font-bold font-mono text-foreground mt-1">
                  {formatCurrencyValue(comparacao.valAnt, true) || 'R$ 0,00'}
                </div>
                <div className="text-[11px] text-muted-foreground/80 mt-1">
                  {fechamentoAnterior?.itens_total ?? 0} itens congelados
                </div>
              </div>

              {/* Valor do Fechamento Atual */}
              <div className="p-4 rounded-lg border border-border bg-card">
                <div className="text-xs text-muted-foreground font-medium">
                  Posição final ({fechamentoAtual ? formatRef(fechamentoAtual.referencia) : '—'})
                </div>
                <div className="text-lg font-bold font-mono text-foreground mt-1">
                  {formatCurrencyValue(comparacao.valAtual, true) || 'R$ 0,00'}
                </div>
                <div className="text-[11px] text-muted-foreground/80 mt-1">
                  {fechamentoAtual?.itens_total ?? 0} itens congelados
                </div>
              </div>

              {/* Variação do Valor Total */}
              <div className="p-4 rounded-lg border border-border bg-card">
                <div className="text-xs text-muted-foreground font-medium flex items-center justify-between">
                  <span>Variação total</span>
                  {comparacao.variacao >= 0 ? (
                    <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ArrowDownRight className="w-4 h-4 text-rose-600" />
                  )}
                </div>
                <div
                  className={`text-lg font-bold font-mono mt-1 ${
                    comparacao.variacao >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {comparacao.variacao >= 0 ? '+' : ''}
                  {formatCurrencyValue(comparacao.variacao, true)}
                </div>
                <div className="text-[11px] text-muted-foreground/80 mt-1 font-mono">
                  {comparacao.pctVariacao >= 0 ? '+' : ''}
                  {comparacao.pctVariacao.toFixed(1).replace('.', ',')}% em relação ao inicial
                </div>
              </div>

              {/* Custo Real Resultante */}
              <div className="p-4 rounded-lg border border-primary/20 bg-primary/5">
                <div className="text-xs text-primary font-semibold flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5" />
                  Custo real de consumo
                </div>
                <div className="text-lg font-bold font-mono text-primary mt-1">
                  {formatCurrencyValue(comparacao.custoRealConsumo, true) || 'R$ 0,00'}
                </div>
                <div className="text-[11px] text-muted-foreground/80 mt-1">
                  {comparacao.saidaImplicita > 0
                    ? `Saída líquida implícita: ${formatCurrencyValue(comparacao.saidaImplicita, true)}`
                    : `Entrada líquida implícita: ${formatCurrencyValue(comparacao.entradaImplicita, true)}`}
                </div>
              </div>
            </div>

            {/* Explicação da Fórmula em Palavras em Português do Brasil */}
            <div className="p-4 rounded-lg bg-muted/40 border border-border text-xs text-muted-foreground space-y-2">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-primary" />
                Fórmula de Apuração do Custo Real (em palavras):
              </div>
              <p className="leading-relaxed">
                <strong>
                  Custo Real = Valor do Fechamento Anterior + Entradas do Período − Valor do
                  Fechamento Atual.
                </strong>
              </p>
              <p className="leading-relaxed">
                A variação total representa a diferença direta entre o estoque final congelado e o
                estoque inicial congelado. Quando as entradas de insumos no período superam o
                consumo, o estoque final é maior (variação positiva). Quando o consumo de insumos
                supera as novas entradas, o estoque é reduzido (saída líquida implícita).
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
