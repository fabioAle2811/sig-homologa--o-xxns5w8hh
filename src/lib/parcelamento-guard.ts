/**
 * GUARD DE PARCELAMENTO — "a soma das parcelas tem de fechar o total".
 *
 * (Fábio, 12/12/2026, depois da pesquisa de referências de mercado.)
 *
 * A prática é unânime nos ERPs pesquisados: SAP (MIGO × MIRO), Omie, Bling,
 * GranMoney, Suporte Leilões e IzzyWay separam a ENTRADA (quantidade × valor
 * total) da AGENDA DE PAGAMENTO (parcelas) e todos conferem, antes de gravar,
 * que as parcelas fecham o total. O Omie bloqueia no campo uma parcela maior que
 * o total da NF-e; o IzzyWay pede revisão explícita ("revise se o valor total da
 * compra bate exatamente com o total das parcelas"); o SAP joga a diferença de
 * arredondamento na última prestação. Norma: CPC 16 item 11 — o custo do estoque
 * é o valor de aquisição dividido pela QUANTIDADE, e a parcela não entra nessa
 * conta.
 *
 * O SIG não tinha essa barreira. Em 12/12/2026 o lote 345bc21a (Mercado Livre)
 * foi gravado com 4 parcelas de R$ 7,37 para uma compra de R$ 117,90 — R$ 29,49
 * contra R$ 117,90, 75% do valor evaporou — e nada avisou, porque a cascata de
 * parcelas recebeu o valor de UMA parcela e o dividiu de novo.
 *
 * ─── A ÂNCORA É O TOTAL DA GRADE, NÃO A SOMA DAS PARCELAS ───────────────────
 *
 * A primeira versão deste módulo comparava a soma das parcelas com a soma das
 * próprias parcelas e nunca achava nada (erro pego no harness, não em produção).
 * A âncora tem de ser INDEPENDENTE: o valor total que a tela tem na linha — o
 * que o usuário digitou ou viu. É o que o IzzyWay manda revisar.
 *
 * Os dois regimes de gravação que existem hoje são aceitos:
 *   - NOVO: cada parcela guarda a SUA parte       -> soma(parcelas) == total
 *   - LEGADO: cada parcela repete o TOTAL da linha -> cada(parcela) == total
 * Qualquer outra coisa é distorção e barra.
 */

const arredonda2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

/**
 * Tolerância da conferência.
 *
 * Piso de 5 centavos: cada parcela arredonda até meio centavo, e a soma de N
 * parcelas acumula esse resíduo. Medido no lote 128939ec (6x de 44,93 mais um
 * 44,95), a soma dá 269,60 contra 269,58 do total — 2 centavos legítimos, que
 * NÃO podem barrar o save.
 *
 * Teto proporcional de 0,2%: num lote grande o resíduo cresce com N.
 *
 * O defeito que este guard existe para pegar nunca é de centavos: é de FATOR
 * (0,25x, 1,62x, 4x). Medido nos 6 lotes afetados, a menor distorção foi 25% do
 * valor — duas ordens de grandeza acima de qualquer tolerância aqui.
 */
export function toleranciaPara(valorTotal: number): number {
  return Math.max(0.05, Math.abs(Number(valorTotal) || 0) * 0.002)
}

export interface DivergenciaParcelas {
  rotulo: string
  /** O total da linha na tela — a âncora. */
  valorTotal: number
  /** O que as parcelas somam. */
  somaParcelas: number
  diferenca: number
  /** Quantas vezes a soma representa do total: 0,25 = um quarto; 4 = quatro vezes. */
  fator: number
}

/** O que uma linha da grade carrega, no que interessa ao guard. */
export interface LinhaDaGrade {
  conta?: string | null
  valorTotal: number
  descricao?: string | null
}

/**
 * Confere as parcelas que serão gravadas contra o total das linhas da grade.
 *
 * @param payloads as parcelas do save (cada uma com `conta` e `valor`)
 * @param linhas   as linhas da grade, com o total que está na tela (a âncora)
 * @returns as divergências; lista vazia = pode gravar
 */
export function conferirPayloadsContraGrade(
  payloads: Array<{ conta?: string | null; valor?: number | null }>,
  linhas: LinhaDaGrade[],
): DivergenciaParcelas[] {
  // Total por conta, tal como a tela mostra.
  const totalPorConta = new Map<string, { total: number; rotulo: string }>()
  for (const l of linhas) {
    const chave = String(l.conta || 'sem-conta')
    const atual = totalPorConta.get(chave)
    const valor = Number(l.valorTotal) || 0
    if (atual) atual.total = arredonda2(atual.total + valor)
    else totalPorConta.set(chave, { total: arredonda2(valor), rotulo: l.descricao || chave })
  }

  // Parcelas por conta.
  const parcelasPorConta = new Map<string, number[]>()
  for (const p of payloads) {
    const chave = String(p.conta || 'sem-conta')
    if (!parcelasPorConta.has(chave)) parcelasPorConta.set(chave, [])
    parcelasPorConta.get(chave)!.push(Number(p.valor) || 0)
  }

  const divergentes: DivergenciaParcelas[] = []

  for (const [conta, parcelas] of parcelasPorConta) {
    // Sem total na grade para comparar (linha criada só no payload): não opina.
    const ref = totalPorConta.get(conta)
    if (!ref || ref.total <= 0) continue
    // Compra à vista não tem parcela para conferir.
    if (parcelas.length <= 1) continue

    const total = ref.total
    const tol = toleranciaPara(total)
    const soma = arredonda2(parcelas.reduce((a, b) => a + b, 0))

    // Regime NOVO: a soma das partes reconstrói o total.
    if (Math.abs(arredonda2(soma - total)) <= tol) continue

    // Regime LEGADO: cada parcela repete o total da linha.
    if (parcelas.every((v) => Math.abs(arredonda2(v - total)) <= tol)) continue

    divergentes.push({
      rotulo: ref.rotulo,
      valorTotal: total,
      somaParcelas: soma,
      diferenca: arredonda2(soma - total),
      fator: Math.round((soma / total) * 100) / 100,
    })
  }

  return divergentes
}

/** Formata em Real com espaço comum (não o não-quebrável do toLocaleString). */
export function formatarReais(n: number): string {
  const [inteiro, decimal] = Math.abs(Number(n) || 0)
    .toFixed(2)
    .split('.')
  const comMilhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `R$ ${comMilhar},${decimal}`
}

/**
 * Mensagem para o usuário, em português e com os números.
 * Ex.: "As parcelas não fecham o total da compra: Mercado Livre — as parcelas
 * somam R$ 29,49 contra R$ 117,90 do total (faltam R$ 88,41)."
 */
export function mensagemDivergenciaParcelas(divergencias: DivergenciaParcelas[]): string {
  if (divergencias.length === 0) return ''

  const partes = divergencias.map((d) => {
    const falta = d.diferenca < 0
    return `${d.rotulo} — as parcelas somam ${formatarReais(d.somaParcelas)} contra ${formatarReais(
      d.valorTotal,
    )} do total (${falta ? 'faltam' : 'sobram'} ${formatarReais(Math.abs(d.diferenca))})`
  })

  const cabecalho =
    divergencias.length === 1
      ? 'As parcelas não fecham o total da compra'
      : `As parcelas não fecham o total da compra em ${divergencias.length} itens`

  return `${cabecalho}: ${partes.join('; ')}.`
}
