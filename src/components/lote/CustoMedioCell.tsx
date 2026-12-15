import { useEffect, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * Campo "Custo Médio" da grade de Lançamentos (desenho 13/11/2026).
 *
 * NÃO é um input: é um INDICADOR. O operador digita o $ Total e o $/Kg como
 * sempre; este campo compara o que ele digitou com a referência do item e
 * sinaliza quando o valor sai da régua.
 *
 * O motor é escolhido pelo SERVIDOR a partir do item_tipo enviado:
 *  - item_tipo 'sku'|'produto' → motor CUSTO: $/Kg da linha contra a mediana
 *    das compras do próprio item nos últimos 4 meses fechados.
 *  - sem item (conta de consumo/contrato) → motor VALOR: mês projetado da
 *    conta+filial contra a mediana de 6 meses fechados.
 *
 * Régua adaptativa: borda = max(10%, 2×CV) · alerta = max(20%, 4×CV).
 *
 * O número exibido é SEMPRE o que o servidor calculou — o componente não
 * recalcula nada. Sem resposta, mostra o motivo e não sinaliza: indicador
 * mudo é melhor que indicador inventado.
 *
 * 19/12/2026 — A MENSAGEM NÃO PODE MENTIR. Três causas distintas caíam todas
 * no mesmo "sem histórico":
 *   · conta SEM RÉGUA (não é N4 / apura_custo_medio desligado) → "conta sem régua"
 *   · item com menos compras que o mínimo → "2 de 3 compras"
 *   · erro de rede → "sem resposta"
 * O operador precisa saber se o problema é CADASTRO ou DADO.
 */

export interface CustoMedioResultado {
  status?: 'normal' | 'borda' | 'alerta' | 'sem_valor' | string
  referencia?: number | null
  desvio?: number | null
  unidade?: string | null
  motivo?: string | null
  mensagem?: string | null
  motor?: string | null
  projetado_mes?: number | null
  acumulado_mes?: number | null
  /** Quantas compras entraram na régua (recorte escolhido). */
  amostras?: number | null
  /** Quantas compras o item tem somando TODAS as filiais. */
  amostras_todas_filiais?: number | null
  /** Mínimo exigido pela régua. */
  minimo?: number | null
  /** 'filial' | 'item' — qual recorte foi usado na amostra. */
  recorte?: string | null
  nivel_conta?: number | null
}

export interface CustoMedioCellProps {
  contaId: string
  filialId: string
  valorLinha: number
  valorPesoKg?: number
  itemId?: string
  itemTipo?: 'sku' | 'produto' | ''
  /** Comportamento da CONTA — decide o motor (não o item preenchido). */
  comportamento?: string | null
  habilitado: boolean
}

function formatarBR(v: number | null | undefined): string {
  if (v === null || v === undefined || isNaN(Number(v))) return '—'
  return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function CustoMedioCell({
  contaId,
  filialId,
  valorLinha,
  valorPesoKg,
  itemId,
  itemTipo,
  comportamento,
  habilitado,
}: CustoMedioCellProps) {
  const [dados, setDados] = useState<CustoMedioResultado | null>(null)
  const [carregando, setCarregando] = useState(false)
  const pedidoRef = useRef(0)

  // O MOTOR é decidido pelo COMPORTAMENTO DA CONTA, não pelo item que por acaso
  // já foi escolhido na linha. Conta de insumo/produto → motor CUSTO (compara
  // $/Kg do item). Conta sem item (consumo/contrato) → motor VALOR (compara o
  // mês da conta+filial). Decidir pelo item fazia conta de insumo recém-aberta
  // cair no motor errado e comparar o que não devia.
  const ehContaComItem =
    comportamento === 'insumo_estoque' ||
    comportamento === 'produto_venda' ||
    comportamento === 'produto_preparado' ||
    comportamento === 'produto_revenda'

  const motor: 'custo' | 'valor' = ehContaComItem ? 'custo' : 'valor'
  // Motor custo só tem o que comparar quando a linha já tem item escolhido.
  const faltaItem = motor === 'custo' && !itemId
  const valorComparado = motor === 'custo' ? Number(valorPesoKg || 0) : Number(valorLinha || 0)

  useEffect(() => {
    if (!habilitado || !contaId || faltaItem) {
      setDados(null)
      return
    }
    const meuPedido = ++pedidoRef.current
    setCarregando(true)

    pb.send<CustoMedioResultado>('/backend/v1/lancamentos/referencia', {
      method: 'POST',
      body: {
        conta_id: contaId,
        filial_id: filialId || undefined,
        item_id: itemId || undefined,
        item_tipo: itemTipo || undefined,
        valor: valorComparado,
      },
    })
      .then((json) => {
        if (meuPedido !== pedidoRef.current) return
        setDados(json)
      })
      .catch(() => {
        if (meuPedido !== pedidoRef.current) return
        setDados(null)
      })
      .finally(() => {
        if (meuPedido === pedidoRef.current) setCarregando(false)
      })
  }, [habilitado, contaId, filialId, itemId, itemTipo, faltaItem, valorComparado])

  if (!habilitado) {
    return (
      <span
        className="text-[10px] text-stone-300 tabular-nums select-none"
        title="Conta sem 'Apura custo médio' — ligue no Plano de Contas (só item N4 apura)"
      >
        —
      </span>
    )
  }

  if (faltaItem) {
    return (
      <span
        className="text-[10px] text-stone-400 select-none cursor-help"
        title="Escolha o item na linha para comparar o custo"
      >
        sem item
      </span>
    )
  }

  if (carregando && !dados) {
    return <span className="text-[10px] text-stone-300 select-none">…</span>
  }

  const semReferencia = !dados || dados.referencia === null || dados.referencia === undefined
  const status = dados?.status || ''

  if (semReferencia) {
    // Três causas DIFERENTES não podem virar o mesmo texto.
    let motivo: string
    let detalhe: string
    if (!dados) {
      motivo = 'sem resposta'
      detalhe = 'Não foi possível consultar a régua de custo médio.'
    } else if (dados.motivo === 'conta_nao_apura_custo_medio') {
      motivo = 'conta sem régua'
      detalhe =
        dados.mensagem || 'Esta conta não apura custo médio: quem apura é o ITEM do plano (N4).'
    } else if (dados.motivo === 'historico_insuficiente') {
      // O MOTOR VALOR CONTA MESES; O MOTOR CUSTO CONTA COMPRAS. Ler `amostras`
      // nos dois casos fazia a conta de consumo exibir "0 de 4 compras" quando
      // o servidor havia respondido "3 meses, minimo 4" (Energia Spazio,
      // 14/12/2026): o numero real sumia e o operador lia que nao havia NADA.
      const ehMotorValor = dados.motor === 'valor' || dados.meses !== undefined
      const tem = ehMotorValor
        ? Number(dados.meses ?? 0)
        : Number(dados.amostras_todas_filiais ?? dados.amostras ?? 0)
      const min = Number(dados.minimo ?? (ehMotorValor ? 4 : 3))
      const unidade = ehMotorValor ? 'meses' : 'compras'
      motivo = `${tem} de ${min} ${unidade}`
      detalhe =
        dados.mensagem ||
        `Histórico de ${tem} ${ehMotorValor ? 'mês(es) fechado(s)' : 'compra(s)'}; mínimo ${min}.`
    } else if (dados.motivo === 'sem_valor') {
      motivo = 'sem valor'
      detalhe = dados.mensagem || 'Digite o valor da linha para comparar.'
    } else {
      motivo = 'sem ref'
      detalhe = dados.mensagem || 'Sem referência para comparar.'
    }
    return (
      <span
        className="text-[10px] text-stone-400 tabular-nums cursor-help whitespace-nowrap"
        title={detalhe}
      >
        {motivo}
      </span>
    )
  }

  const cor =
    status === 'alerta'
      ? 'text-red-700 border-red-400 bg-red-50/60'
      : status === 'borda'
        ? 'text-amber-800 border-amber-400 bg-amber-50/60'
        : 'text-stone-700 border-stone-200'

  const desvioTxt =
    dados?.desvio !== null && dados?.desvio !== undefined
      ? ` · desvio ${(Math.abs(Number(dados.desvio)) * 100).toFixed(1)}%`
      : ''

  const detalhe =
    (dados?.motor || motor) === 'custo'
      ? `Referência do item: R$ ${formatarBR(dados?.referencia)} / kg`
      : `Referência do mês: R$ ${formatarBR(dados?.referencia)}`

  // Deixa claro de onde veio a amostra: filial da linha ou item inteiro.
  const recorteTxt =
    dados?.recorte === 'filial'
      ? ` · ${Number(dados?.amostras || 0)} compra(s) desta filial`
      : dados?.amostras_todas_filiais
        ? ` · ${Number(dados.amostras_todas_filiais)} compra(s) somando as filiais`
        : ''

  return (
    <span
      className={`inline-flex items-center justify-end gap-1 rounded border px-1 py-0.5 text-[10px] font-mono tabular-nums ${cor}`}
      title={`${detalhe}${desvioTxt}${recorteTxt}${dados?.mensagem ? ' — ' + dados.mensagem : ''}`}
    >
      {formatarBR(dados?.referencia)}
    </span>
  )
}

export default CustoMedioCell
