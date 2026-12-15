/**
 * Regras de sugestão do de-para — o que o histórico já PROVOU.
 *
 * Antes isto vivia dentro de um hook de backend, sem teste. Medição que
 * motivou a reescrita (10/12/2026): 329 de 441 itens chegavam SEM sugestão, e
 * o casamento por palavra solta sugeria "Esponja" para "BACON SUINO".
 *
 * Princípio: só sugere o que o próprio histórico comprova. Melhor silêncio
 * do que chute — sugestão errada aceita por confiança é pior que fila vazia.
 *
 * CAMADAS, em ordem de força:
 *   1) fornecedor + código já resolvido em de-para ativo        -> certo
 *   2) fornecedor + código já vinculado em lançamento anterior  -> certo
 *   3) fornecedor + descrição normalizada idêntica já resolvida -> forte
 *
 * A camada "codigo_xml == skus.codigo" foi DESCARTADA pelo dono com razão
 * aritmética: `codigo_xml` é a chave de acesso da NF-e (44 dígitos) e o código
 * do item tem 7. Nunca coincide por definição.
 */

import { normalizarDescricao } from './conversao-depara'

export interface DeparaConhecido {
  fornecedor: string
  codigo_xml: string
  descricao_xml: string
  sku: string
}

export interface Sugestao {
  sku: string
  camada: 'depara_codigo' | 'historico_codigo' | 'depara_descricao' | 'historico_descricao'
}

/**
 * Resultado da sugestão: um SKU com a camada que o provou, um CONFLITO, ou
 * nenhuma.
 *
 * CONFLITO é o caso em que o mesmo fornecedor tem evidência apontando para
 * SKUs diferentes — o código diz um, a descrição diz outro. Acontece quando o
 * fornecedor reutiliza um código para outro produto. Escolher em silêncio aqui
 * é a mesma falha da divergência nota x cadastro: um número errado entra sem
 * ninguém ver. Vai para a fila sem sugestão, com o motivo visível.
 */
export type ResultadoSugestao =
  | { tipo: 'sugestao'; sugestao: Sugestao }
  | { tipo: 'conflito'; codigo: string; descricao: string }
  | { tipo: 'nenhuma' }

export interface IndicesHistorico {
  /** chave: fornecedor|codigo -> sku (de-para ativo) */
  deparaPorCodigo: Record<string, string>
  /** chave: fornecedor|descricaoNormalizada -> sku (de-para ativo) */
  deparaPorDescricao: Record<string, string>
  /** chave: fornecedor|codigo -> sku (lançamento já vinculado) */
  historicoPorCodigo: Record<string, string>
  /** chave: fornecedor|descricaoNormalizada -> sku (lançamento já vinculado) */
  historicoPorDescricao: Record<string, string>
}

export function montarIndice(
  registros: DeparaConhecido[],
  campo: 'codigo' | 'descricao',
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const r of registros) {
    if (!r.fornecedor || !r.sku) continue
    if (campo === 'codigo') {
      const cod = String(r.codigo_xml || '').trim()
      if (cod) out[`${r.fornecedor}|${cod}`] = r.sku
    } else {
      const desc = normalizarDescricao(r.descricao_xml)
      if (desc) out[`${r.fornecedor}|${desc}`] = r.sku
    }
  }
  return out
}

/**
 * Escolhe a sugestão para um item da fila.
 *
 * A camada 2 (histórico por código) só vale quando o histórico aponta UM
 * único SKU para aquele código E a descrição não aponta para outro: se o
 * fornecedor já mandou o mesmo código com SKUs diferentes, ele trocou o
 * produto e adivinhar seria erro.
 */
export function sugerirSku(
  item: { fornecedor: string; codigo_xml: string; descricao_xml: string },
  idx: IndicesHistorico,
): ResultadoSugestao {
  const forn = item.fornecedor
  const cod = String(item.codigo_xml || '').trim()
  const descNorm = normalizarDescricao(item.descricao_xml)

  const kCod = cod ? `${forn}|${cod}` : ''
  const kDesc = descNorm ? `${forn}|${descNorm}` : ''

  // CAMADA 1 — de-para ativo por código: é decisão humana já tomada.
  if (kCod && idx.deparaPorCodigo[kCod]) {
    return {
      tipo: 'sugestao',
      sugestao: { sku: idx.deparaPorCodigo[kCod], camada: 'depara_codigo' },
    }
  }

  // Evidência por código (histórico) e por descrição (de-para e histórico).
  const porCodigo = kCod ? idx.historicoPorCodigo[kCod] : undefined
  const porDescricao =
    (kDesc && idx.deparaPorDescricao[kDesc]) ||
    (kDesc ? idx.historicoPorDescricao[kDesc] : undefined)

  // CONFLITO: as duas fontes apontam para SKUs diferentes.
  // Não escolhe. Devolve o motivo para a tela mostrar, e o humano decide.
  if (porCodigo && porDescricao && porCodigo !== porDescricao) {
    return { tipo: 'conflito', codigo: porCodigo, descricao: porDescricao }
  }

  // CAMADA 2
  if (porCodigo) {
    return {
      tipo: 'sugestao',
      sugestao: { sku: porCodigo, camada: 'historico_codigo' },
    }
  }

  // CAMADA 3
  if (kDesc) {
    if (idx.deparaPorDescricao[kDesc]) {
      return {
        tipo: 'sugestao',
        sugestao: { sku: idx.deparaPorDescricao[kDesc], camada: 'depara_descricao' },
      }
    }
    if (idx.historicoPorDescricao[kDesc]) {
      return {
        tipo: 'sugestao',
        sugestao: { sku: idx.historicoPorDescricao[kDesc], camada: 'historico_descricao' },
      }
    }
  }

  return { tipo: 'nenhuma' }
}
