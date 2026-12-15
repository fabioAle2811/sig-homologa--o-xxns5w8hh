/**
 * Regras de consolidação do fechamento de estoque valorizado.
 * Extraídas para possibilitar testes unitários estritos das regras de negócio:
 * - Resolução de status_custo (Sem custo, Parcial, Calculado)
 * - Contagem de componentes sem custo em fichas técnicas
 * - Agregações (valor_total, cobertura_percentual)
 * - Filtros de pertencimento a filial e flags opcionais (apenas_positivos)
 */

export interface ComponenteFicha {
  item_tipo: 'sku' | 'produto'
  sku_id?: string
  produto_componente_id?: string
  custo: number
}

export interface ItemSnapshotBase {
  item_tipo: 'sku' | 'produto'
  id: string
  codigo: string
  nome: string
  unidade: string
  quantidade: number
  custo_unitario: number
  componentes?: ComponenteFicha[]
}

export interface LinhaSnapshotCalculada {
  item_tipo: 'sku' | 'produto'
  sku_id?: string
  produto_id?: string
  codigo: string
  nome: string
  unidade: string
  quantidade: number
  custo_unitario: number
  valor_total: number
  origem_quantidade: 'saldo_atual'
  status_custo: 'Calculado' | 'Parcial' | 'Sem custo'
  componentes_sem_custo: number
}

export interface TotaisSnapshot {
  valor_total: number
  itens_total: number
  itens_calculados: number
  itens_parciais: number
  itens_sem_custo: number
  cobertura_percentual: number
}

/**
 * Avalia o status de custo de um item conforme os requisitos:
 * - Sku: custo <= 0 -> 'Sem custo'; custo > 0 -> 'Calculado' (sku não tem noção de componente)
 * - Produto:
 *     custo <= 0 -> 'Sem custo'
 *     custo > 0 mas ficha tem pelo menos 1 componente com custo <= 0 -> 'Parcial'
 *     custo > 0 e todos componentes com custo > 0 -> 'Calculado'
 */
export function avaliarStatusCusto(item: ItemSnapshotBase): {
  status_custo: 'Calculado' | 'Parcial' | 'Sem custo'
  componentes_sem_custo: number
} {
  const custo = item.custo_unitario || 0

  if (item.item_tipo === 'sku') {
    return {
      status_custo: custo > 0 ? 'Calculado' : 'Sem custo',
      componentes_sem_custo: 0,
    }
  }

  // Produto Producao / Composto
  const componentes = item.componentes || []
  let compSemCusto = 0
  for (const c of componentes) {
    if ((c.custo || 0) <= 0) {
      compSemCusto++
    }
  }

  if (custo <= 0) {
    return {
      status_custo: 'Sem custo',
      componentes_sem_custo: compSemCusto,
    }
  }

  if (componentes.length > 0 && compSemCusto > 0) {
    return {
      status_custo: 'Parcial',
      componentes_sem_custo: compSemCusto,
    }
  }

  return {
    status_custo: 'Calculado',
    componentes_sem_custo: 0,
  }
}

/**
 * Calcula a linha do snapshot congelando valores, status e totais
 */
export function calcularLinhaSnapshot(item: ItemSnapshotBase): LinhaSnapshotCalculada {
  const avaliacao = avaliarStatusCusto(item)
  const valorTotal = Math.round(item.quantidade * item.custo_unitario * 100) / 100

  return {
    item_tipo: item.item_tipo,
    sku_id: item.item_tipo === 'sku' ? item.id : undefined,
    produto_id: item.item_tipo === 'produto' ? item.id : undefined,
    codigo: item.codigo,
    nome: item.nome,
    unidade: item.unidade,
    quantidade: item.quantidade,
    custo_unitario: item.custo_unitario,
    valor_total: valorTotal,
    origem_quantidade: 'saldo_atual',
    status_custo: avaliacao.status_custo,
    componentes_sem_custo: avaliacao.componentes_sem_custo,
  }
}

/**
 * Agrega os totais do snapshot
 */
export function calcularTotaisSnapshot(linhas: LinhaSnapshotCalculada[]): TotaisSnapshot {
  let valorTotal = 0
  let itensCalculados = 0
  let itensParciais = 0
  let itensSemCusto = 0

  for (const l of linhas) {
    valorTotal += l.valor_total
    if (l.status_custo === 'Calculado') itensCalculados++
    else if (l.status_custo === 'Parcial') itensParciais++
    else itensSemCusto++
  }

  valorTotal = Math.round(valorTotal * 100) / 100
  const itensTotal = linhas.length
  const coberturaPercentual =
    itensTotal > 0 ? Math.round((itensCalculados / itensTotal) * 1000) / 10 : 0

  return {
    valor_total: valorTotal,
    itens_total: itensTotal,
    itens_calculados: itensCalculados,
    itens_parciais: itensParciais,
    itens_sem_custo: itensSemCusto,
    cobertura_percentual: coberturaPercentual,
  }
}

/**
 * Validação de pertencimento de item a uma filial
 */
export function pertenceAFilial(rawDestino: unknown, alvoId: string, alvoNome: string): boolean {
  if (!rawDestino) return false
  let destArr: string[] = []
  if (Array.isArray(rawDestino)) {
    destArr = rawDestino.map(String)
  } else {
    const str = String(rawDestino).trim()
    if (str.startsWith('[')) {
      try {
        const parsed = JSON.parse(str)
        if (Array.isArray(parsed)) destArr = parsed.map(String)
        else destArr = [str]
      } catch (_) {
        destArr = [str]
      }
    } else if (str) {
      destArr = [str]
    }
  }

  const alvoIdUpper = (alvoId || '').trim().toUpperCase()
  const alvoNomeUpper = (alvoNome || '').trim().toUpperCase()

  for (const d of destArr) {
    const itemDest = String(d || '')
      .trim()
      .toUpperCase()
    if (!itemDest) continue
    if (itemDest === 'TODAS' || itemDest === 'AMBAS') return true
    if (alvoIdUpper && itemDest === alvoIdUpper) return true
    if (alvoNomeUpper && itemDest === alvoNomeUpper) return true
    if (
      alvoNomeUpper &&
      (itemDest.startsWith(alvoNomeUpper) || alvoNomeUpper.startsWith(itemDest))
    ) {
      return true
    }
  }
  return false
}
