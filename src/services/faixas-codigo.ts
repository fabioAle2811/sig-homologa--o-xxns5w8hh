import pb from '@/lib/pocketbase/client'

/**
 * FAIXA DE NUMERAÇÃO DAS CONTAS (mogo_tabela)
 * ============================================================================
 * O código de uma conta N4 NÃO é um número qualquer: ele diz A QUAL GRUPO a
 * conta pertence. A régua está em `mogo_tabela`, com 45 grupos, cada um com
 * `itens_de` e `itens_ate`. Ex.: MPP EMBALAGENS (3011700) só aceita
 * 3011701..3011899; MPP MATERIA-PRIMA (3014800) aceita 3014801..3999999.
 *
 * O BUG QUE ISTO CORRIGE (12/11/2026, Fábio)
 * O formulário "Nova Conta" gerava o código somando 1 ao MAIOR código ativo da
 * chave contábil inteira, ignorando o grupo. Com o maior código da chave 3000
 * em 3014819, TODO grupo passava a receber 3014820 — número de matéria-prima
 * sendo proposto para CERVEJAS, EMBALAGENS, GELATOS e os outros 37.
 *
 * Consequência: a conta nasce com código de outro grupo; o hook `skus.js`,
 * ao validar a faixa do grupo, recusa criar o item — e a conta fica sem item.
 * Foi exatamente o que aconteceu com o Envelope Pequeno (3014821).
 *
 * A REGRA CERTA: o próximo código é o primeiro LIVRE dentro da faixa do grupo
 * da conta PAI. `itens_de` é o primeiro código permitido do grupo (o grupo em
 * si é a conta N3, de mesmo prefixo), então a varredura começa nele.
 * ========================================================================= */

export interface FaixaGrupo {
  cod_grupo: number
  grupo: string
  itens_de: number
  itens_ate: number
}

let cacheFaixas: FaixaGrupo[] | null = null

/** Todas as faixas de numeração. Cache em memória — muda raríssimo. */
export async function fetchFaixasGrupos(): Promise<FaixaGrupo[]> {
  if (cacheFaixas) return cacheFaixas
  const lista = await pb.collection('mogo_tabela').getFullList<FaixaGrupo>({
    sort: 'cod_grupo',
    requestKey: null,
  })
  cacheFaixas = lista
    .filter((g) => g?.cod_grupo && g?.itens_de && g?.itens_ate)
    .map((g) => ({
      cod_grupo: Number(g.cod_grupo),
      grupo: String(g.grupo || g.cod_grupo),
      itens_de: Number(g.itens_de),
      itens_ate: Number(g.itens_ate),
    }))
  return cacheFaixas
}

export function invalidarCacheFaixas(): void {
  cacheFaixas = null
}

/** Faixa do grupo dono daquele código de conta pai (N3). */
export function faixaDoGrupo(faixas: FaixaGrupo[], codGrupo: number): FaixaGrupo | null {
  return faixas.find((f) => f.cod_grupo === Number(codGrupo)) || null
}

/**
 * Próximo código LIVRE dentro da faixa do grupo.
 *
 * Nunca devolve um número fora de `itens_de..itens_ate`; se a faixa estiver
 * cheia, devolve null (a tela avisa em vez de propor código inválido).
 */
export function proximoCodigoNaFaixa(
  faixa: FaixaGrupo,
  codigosUsados: Iterable<number>,
): number | null {
  const usados = new Set<number>()
  for (const c of codigosUsados) usados.add(Number(c))

  for (let n = faixa.itens_de; n <= faixa.itens_ate; n++) {
    if (!usados.has(n)) return n
  }
  return null
}
