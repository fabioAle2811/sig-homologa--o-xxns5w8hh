import pb from '@/lib/pocketbase/client'

/**
 * CAMADA DE CARDÁPIO — leitura e vínculo (De-Para).
 *
 * Regras no Hades (módulo Cardapios, migs 0497 e 0498):
 *  - o vínculo é SEMPRE pelo código da conta N4 Destinado a venda (conta_id);
 *    vínculo errado se desvincula (inativa com motivo) e se liga de novo;
 *  - sugestão só de pares com nome idêntico, e nada é gravado sem confirmação;
 *  - um cardápio por filial e formato; a filial do cadastro do item é filtro;
 *  - o cardápio não escreve preço: preço e canal vêm do item vivo do código.
 */

export type Apresentacao =
  | 'Grande'
  | 'Individual'
  | 'Taça'
  | 'Garrafa'
  | '330 ml'
  | '600 ml'
  | 'Única'

export const APRESENTACOES: Apresentacao[] = [
  'Grande',
  'Individual',
  'Taça',
  'Garrafa',
  '330 ml',
  '600 ml',
  'Única',
]

export interface CardapioCanal {
  id: string
  nome: string
}

export interface CardapioSecao {
  id: string
  nome: string
  ordem: number
  secao_pai: string
}

export interface CardapioPrecoCanal {
  habilitado: boolean
  preco: number
}

export interface CardapioVinculo {
  id: string
  codigo: number
  apresentacao: Apresentacao
  ordem_preco: number
  /** false = a conta perdeu (ou nunca teve) "Destinado a venda": desvincular. */
  conta_destinado_venda: boolean
  item_vivo: {
    colecao: 'produtos' | 'skus'
    id: string
    nome: string
    /** filiais onde o item está disponível (cadastro do item; a filial é filtro). */
    filiais: string[]
  } | null
  precos: Record<string, CardapioPrecoCanal>
}

export type FormatoCardapio = 'Salão' | 'Balcão' | 'Folder Delivery'

/** Template: um por filial e formato (mig 0498). */
export interface CardapioModelo {
  id: string
  nome: string
  filial_id: string
  filial_nome: string
  formato: FormatoCardapio
  canal_id: string
  itens_ocultos: string[]
}

export interface CardapioItemDePara {
  id: string
  nome_cardapio: string
  secao_id: string
  secao_nome: string
  ordem: number
  exibir: boolean
  vinculos: CardapioVinculo[]
}

export interface CardapioDeParaResposta {
  sucesso: boolean
  canais: CardapioCanal[]
  secoes: CardapioSecao[]
  cardapios: CardapioModelo[]
  itens: CardapioItemDePara[]
}

export interface SugestaoVinculoMembro {
  conta_id: string
  codigo: number
  nome: string
  colecao: 'produtos' | 'skus'
  apresentacao: Apresentacao
}

export interface SugestaoVinculo {
  chave: string
  nome_sugerido: string
  confianca: 'alta'
  evidencia: string
  deslocamento_codigo: number | null
  vinculos: SugestaoVinculoMembro[]
}

export interface SugestoesResposta {
  sucesso: boolean
  total: number
  contas_sem_item_vivo: number
  sugestoes: SugestaoVinculo[]
}

export async function fetchCardapioDePara(): Promise<CardapioDeParaResposta> {
  const r = await pb.send<CardapioDeParaResposta>('/backend/v1/cardapio/de-para', {
    method: 'GET',
    requestKey: null,
  })
  return { ...r, cardapios: r.cardapios || [] }
}

export async function fetchSugestoesVinculo(): Promise<SugestoesResposta> {
  return await pb.send<SugestoesResposta>('/backend/v1/cardapio/sugerir-vinculos', {
    method: 'GET',
    requestKey: null,
  })
}

/**
 * Busca a conta N4 Analítica ativa com "Destinado a venda" pelo código.
 * Vínculo nunca nasce por nome; o servidor repete a checagem no guarda.
 */
export async function buscarContaN4PorCodigo(
  codigo: number,
): Promise<{ id: string; codigo: number; nome: string } | null> {
  if (!Number.isFinite(codigo) || codigo <= 0) return null
  try {
    const rec = await pb
      .collection('plano_contas_itens')
      .getFirstListItem(
        `codigo = ${Math.trunc(codigo)} && nivel = 4 && tipo = 'Analitica' && ativo = true && destinado_venda = true`,
        {
          requestKey: null,
        },
      )
    return {
      id: rec.id,
      codigo: Number(rec.codigo),
      nome: String(rec.nome || ''),
    }
  } catch {
    return null
  }
}

export interface ContaVenda {
  id: string
  codigo: number
  nome: string
  conta_pai_nome: string
}

/** Contas N4 Analíticas ativas com "Destinado a venda" (candidatas a item de cardápio). */
export async function listarContasVenda(): Promise<ContaVenda[]> {
  const recs = await pb.collection('plano_contas_itens').getFullList({
    filter: "nivel = 4 && tipo = 'Analitica' && ativo = true && destinado_venda = true",
    fields: 'id,codigo,nome,conta_pai_nome',
    sort: 'nome',
    requestKey: null,
  })
  return recs.map((r) => ({
    id: r.id,
    codigo: Number(r.codigo),
    nome: String(r.nome || ''),
    conta_pai_nome: String(r.conta_pai_nome || ''),
  }))
}

export async function criarItemCardapio(nome: string, secaoId: string): Promise<string> {
  const rec = await pb.collection('cardapio_itens').create(
    {
      nome_cardapio: nome.trim(),
      secao_id: secaoId,
      exibir: true,
      ativo: true,
    },
    { requestKey: null },
  )
  return rec.id
}

export async function criarVinculo(
  itemId: string,
  contaId: string,
  apresentacao: Apresentacao,
): Promise<void> {
  await pb
    .collection('cardapio_item_vinculos')
    .create({ item_id: itemId, conta_id: contaId, apresentacao, ativo: true }, { requestKey: null })
}

/** Desvincula: inativa (nunca deleta), com o motivo na observação. A conta fica livre. */
export async function inativarVinculo(vinculoId: string, motivo: string): Promise<void> {
  await pb
    .collection('cardapio_item_vinculos')
    .update(vinculoId, { ativo: false, observacao: motivo.slice(0, 300) }, { requestKey: null })
}

/** Esconde ou volta a mostrar um item em UM cardápio (os outros não mudam). */
export async function alternarOcultoNoCardapio(
  cardapioId: string,
  itemId: string,
  ocultar: boolean,
): Promise<void> {
  await pb
    .collection('cardapios')
    .update(cardapioId, ocultar ? { 'itens_ocultos+': itemId } : { 'itens_ocultos-': itemId }, {
      requestKey: null,
    })
}

/**
 * ÚNICO ponto de leitura de preço do cardápio. Hoje o preço depende só do canal
 * (decisão de 13/12: não varia por filial). Quando houver preço por filial, a
 * filial já chega aqui e só esta função muda.
 */
export function precoNoCardapio(
  v: CardapioVinculo,
  canalId: string,
  filialId?: string,
): CardapioPrecoCanal | undefined {
  void filialId
  return v.precos[canalId]
}

export type SituacaoNoCardapio =
  | {
      entra: true
      nivel: 'ok' | 'aviso' | 'erro'
      texto: string
      preco: string
    }
  | { entra: false; texto: string }

/** Diz se o item entra no cardápio (oculto, filial, canal) e com que preço. */
export function situacaoNoCardapio(
  item: CardapioItemDePara,
  card: CardapioModelo,
  nomeCanal: string,
): SituacaoNoCardapio {
  if (card.itens_ocultos.includes(item.id)) return { entra: false, texto: 'Oculto neste cardápio' }
  if (item.vinculos.length === 0) return { entra: false, texto: 'Sem vínculo' }
  const naFilial = item.vinculos.filter((v) => v.item_vivo?.filiais.includes(card.filial_id))
  if (naFilial.length === 0) {
    const semFilial = item.vinculos.some((v) => v.item_vivo && v.item_vivo.filiais.length === 0)
    return {
      entra: false,
      texto: semFilial
        ? 'Item sem filial marcada no cadastro'
        : `Indisponível em ${card.filial_nome || 'esta filial'}`,
    }
  }
  const ordenados = [...naFilial].sort((a, b) => a.ordem_preco - b.ordem_preco)
  const partes = ordenados.map((v) => {
    const p = precoNoCardapio(v, card.canal_id, card.filial_id)
    return p && p.habilitado && p.preco > 0 ? fmtPreco(p.preco) : null
  })
  if (partes.every((p) => p === null))
    return { entra: false, texto: `Não habilitado em ${nomeCanal}` }
  const preco = partes.map((p) => p ?? '—').join(' / ')
  if (partes.some((p) => p === null))
    return {
      entra: true,
      nivel: 'erro',
      texto: `Apresentação sem preço em ${nomeCanal}`,
      preco,
    }
  const fora = item.vinculos.filter((v) => !naFilial.includes(v))
  if (fora.length > 0)
    return {
      entra: true,
      nivel: 'aviso',
      texto: `${fora.map((v) => v.apresentacao).join(', ')} fora de ${card.filial_nome}`,
      preco,
    }
  return { entra: true, nivel: 'ok', texto: 'Entra', preco }
}

function fmtPreco(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',')
}

/** Confirma uma sugestão: cria o item e um vínculo por conta N4 para cada membro. */
export async function confirmarSugestao(
  sug: SugestaoVinculo,
  nome: string,
  secaoId: string,
): Promise<void> {
  const itemId = await criarItemCardapio(nome, secaoId)
  for (const m of sug.vinculos) {
    await criarVinculo(itemId, m.conta_id, m.apresentacao)
  }
}

/** Texto de preço do jeito que o cardápio imprime: "122 / 87", com "—" na apresentação sem preço. */
export function textoPrecoCanal(
  vinculos: CardapioVinculo[],
  canalId: string,
): { texto: string; completo: boolean; algum: boolean } {
  const ordenados = [...vinculos].sort((a, b) => a.ordem_preco - b.ordem_preco)
  let algum = false
  let completo = true
  const partes = ordenados.map((v) => {
    const p = precoNoCardapio(v, canalId)
    if (p && p.habilitado && p.preco > 0) {
      algum = true
      return fmtPreco(p.preco)
    }
    completo = false
    return '—'
  })
  return { texto: partes.join(' / '), completo: algum && completo, algum }
}
