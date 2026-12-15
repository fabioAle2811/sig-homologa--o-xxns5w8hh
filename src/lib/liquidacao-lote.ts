/**
 * Regras canônicas da liquidação em LOTE de lançamentos (modal "Liquidar
 * Lançamentos" de /lancamentos).
 *
 * Bug v0.0.1778→v0.0.1790 (R$ 0,01 duplicado): as taxas (multa/juros/outras/
 * desconto) informadas no modal são um atributo do LOTE — o Total exibido no
 * modal aplica-as UMA vez sobre a soma do lote, mas a execução replicava-as
 * por item (2 itens × 0,01 = 0,02). Correção: as taxas do lote caem inteiras
 * no PRIMEIRO item liquidado com sucesso; os demais itens não recebem taxas.
 * Assim, soma dos totais gravados = Total exibido no modal.
 *
 * Este módulo é o espelho EXATO do hook backend pocketbase/hooks/
 * liquidar_lancamento.js (caminho em lote, modo 'taxas') — alterar um,
 * alterar o outro.
 *
 * Contrato de sinal (v0.0.1791): `valor` chega como está GRAVADO no banco —
 * MAGNITUDE positiva (débito também é positivo; o sinal do fluxo −R$ é
 * derivado pelo chamador a partir da natureza, como em bulkTotalValor e no
 * preview do modal, que usam flowSign/valor −). As taxas informadas são
 * magnitudes ≥ 0: multa/juros/outras_taxas SOMAM à magnitude paga (encargos
 * aumentam a dívida, desconto diminui) — valendo igualmente para débito e
 * crédito. A lib NUNCA inverte o sinal por item.
 */

export interface ItemLoteLiquidacao {
  /** Id do lançamento (determina quem carrega as taxas: o primeiro da lista). */
  id: string
  /** Valor original do lançamento (sinal incluído). */
  valor: number
  /** Campos de classificação — presentes para simetria com o backend. */
  natureza?: string
  tipo?: string
}

export interface TaxasLiquidacao {
  multa: number
  juros: number
  outras_taxas: number
  desconto: number
}

export interface TaxasAtribuidas extends TaxasLiquidacao {
  id: string
}

/** Arredondamento bancário simples a 2 casas (mesmo do backend). */
export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100
}

/**
 * Distribui as taxas do lote pelos itens: TODAS caem no primeiro item da
 * lista (que deve ser a ordem de processamento do backend). Itens sem taxas
 * recebem zeros. Ignora itens sem id.
 */
export function distribuicaoTaxasLote(
  items: ItemLoteLiquidacao[],
  taxas: TaxasLiquidacao,
): TaxasAtribuidas[] {
  const taxasZeradas: TaxasLiquidacao = {
    multa: 0,
    juros: 0,
    outras_taxas: 0,
    desconto: 0,
  }
  let primeiroComId = true
  return items.map((item) => {
    const taxasDoItem = primeiroComId ? taxas : taxasZeradas
    if (item.id) primeiroComId = false
    return {
      id: item.id,
      multa: taxasDoItem.multa,
      juros: taxasDoItem.juros,
      outras_taxas: taxasDoItem.outras_taxas,
      desconto: taxasDoItem.desconto,
    }
  })
}
