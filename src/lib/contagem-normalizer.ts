import type { ContagemItem, Contagem, PublicContagemItem } from '@/types/contagens'

/**
 * Converte de forma segura qualquer valor (array, string JSON, número, string numérica)
 * em um array de números para `contagem_parciais`.
 * Nunca lança exceção. Em caso de dado inválido ou vazio, retorna fallback (null ou []).
 */
export function normalizeContagemParciais(
  val: unknown,
  fallbackToPhysical?: number | null,
): number[] | null {
  try {
    if (val === null || val === undefined) {
      if (typeof fallbackToPhysical === 'number' && !isNaN(fallbackToPhysical)) {
        return [fallbackToPhysical]
      }
      return null
    }

    // Se já é um array
    if (Array.isArray(val)) {
      const nums = val
        .map((x) => (typeof x === 'number' ? x : parseFloat(String(x).replace(',', '.'))))
        .filter((n) => typeof n === 'number' && !isNaN(n))
      return nums
    }

    // Se veio como string (ex: JSON string do PocketBase ou input)
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
        return typeof fallbackToPhysical === 'number' && !isNaN(fallbackToPhysical)
          ? [fallbackToPhysical]
          : null
      }

      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
          const parsed = JSON.parse(trimmed)
          if (Array.isArray(parsed)) {
            const nums = parsed
              .map((x) => (typeof x === 'number' ? x : parseFloat(String(x).replace(',', '.'))))
              .filter((n) => typeof n === 'number' && !isNaN(n))
            return nums
          }
        } catch {
          // falha de parse JSON tratada abaixo
        }
      }

      // Se for uma string numérica única (ex: "10" ou "10.5")
      const parsedNum = parseFloat(trimmed.replace(',', '.'))
      if (!isNaN(parsedNum)) {
        return [parsedNum]
      }
    }

    // Se veio como número único
    if (typeof val === 'number' && !isNaN(val)) {
      return [val]
    }

    if (typeof fallbackToPhysical === 'number' && !isNaN(fallbackToPhysical)) {
      return [fallbackToPhysical]
    }

    return null
  } catch (err) {
    console.warn('[normalizers] Erro ao normalizar contagem_parciais:', err)
    return typeof fallbackToPhysical === 'number' && !isNaN(fallbackToPhysical)
      ? [fallbackToPhysical]
      : null
  }
}

/**
 * Coerção defensiva para número ou null. Nunca lança exceção.
 */
export function coerceNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number') return isNaN(val) ? null : val
  const parsed = parseFloat(String(val).replace(',', '.'))
  return isNaN(parsed) ? null : parsed
}

/**
 * Coerção defensiva para número (com fallback numérico padrão, ex: 0).
 */
export function coerceNumber(val: unknown, fallback: number = 0): number {
  const coerced = coerceNumberOrNull(val)
  return coerced === null ? fallback : coerced
}

/**
 * Normaliza um registro de ContagemItem vindo de fetch ou evento realtime.
 * Preserva o item local como base em caso de merge de update, mantendo relations
 * expand e garantindo integridade de tipos.
 */
export function normalizeContagemItem(
  incoming: unknown,
  existingLocal?: ContagemItem,
): ContagemItem {
  if (!incoming || typeof incoming !== 'object') {
    if (existingLocal) return existingLocal
    throw new Error('Registro de ContagemItem inválido.')
  }

  const raw = incoming as Record<string, unknown>
  const base = existingLocal || ({} as Partial<ContagemItem>)

  const estoque_fisico =
    raw.estoque_fisico !== undefined
      ? coerceNumberOrNull(raw.estoque_fisico)
      : (base.estoque_fisico ?? null)

  const estoque_sistema =
    raw.estoque_sistema !== undefined
      ? coerceNumberOrNull(raw.estoque_sistema)
      : (base.estoque_sistema ?? null)

  const processado =
    raw.processado !== undefined ? coerceNumberOrNull(raw.processado) : (base.processado ?? null)

  const divergencia =
    raw.divergencia !== undefined
      ? coerceNumberOrNull(raw.divergencia)
      : estoque_fisico !== null && estoque_sistema !== null
        ? estoque_fisico - estoque_sistema
        : (base.divergencia ?? null)

  const rawParciais =
    raw.contagem_parciais !== undefined ? raw.contagem_parciais : base.contagem_parciais

  const parciais = normalizeContagemParciais(rawParciais, estoque_fisico)

  const ordem =
    raw.ordem !== undefined ? coerceNumber(raw.ordem, base.ordem ?? 0) : (base.ordem ?? 0)

  const conferido = raw.conferido !== undefined ? Boolean(raw.conferido) : Boolean(base.conferido)

  // Expand: preserva o expand existente se o payload do realtime não trouxer expand
  const incomingExpand = (raw.expand as ContagemItem['expand']) || undefined
  const mergedExpand = incomingExpand || base.expand

  return {
    ...base,
    ...raw,
    id: String(raw.id || base.id || ''),
    contagem: String(raw.contagem || base.contagem || ''),
    sku: String(raw.sku || base.sku || ''),
    codigo: String(raw.codigo ?? base.codigo ?? ''),
    item: String(raw.item ?? base.item ?? ''),
    categoria: String(raw.categoria ?? base.categoria ?? ''),
    unidade_medida: String(raw.unidade_medida ?? base.unidade_medida ?? ''),
    observacao: String(raw.observacao ?? base.observacao ?? ''),
    ambienteId: (raw.ambienteId as string | null | undefined) ?? base.ambienteId ?? null,
    estoque_sistema,
    processado,
    estoque_fisico,
    contagem_parciais: parciais,
    divergencia,
    ordem,
    conferido,
    expand: mergedExpand,
    created: String(raw.created || base.created || ''),
    updated: String(raw.updated || base.updated || ''),
    collectionId: String(raw.collectionId || base.collectionId || ''),
    collectionName: String(raw.collectionName || base.collectionName || ''),
  } as ContagemItem
}

/**
 * Normaliza um registro de Contagem pública vindo de fetch ou save.
 */
export function normalizePublicContagemItem(
  incoming: unknown,
  existingLocal?: PublicContagemItem,
): PublicContagemItem {
  if (!incoming || typeof incoming !== 'object') {
    if (existingLocal) return existingLocal
    throw new Error('Registro de PublicContagemItem inválido.')
  }

  const raw = incoming as Record<string, unknown>
  const base = existingLocal || ({} as Partial<PublicContagemItem>)

  const estoque_fisico =
    raw.estoque_fisico !== undefined
      ? coerceNumberOrNull(raw.estoque_fisico)
      : (base.estoque_fisico ?? null)

  const estoque_sistema =
    raw.estoque_sistema !== undefined
      ? coerceNumberOrNull(raw.estoque_sistema)
      : (base.estoque_sistema ?? null)

  const divergencia =
    raw.divergencia !== undefined
      ? coerceNumberOrNull(raw.divergencia)
      : estoque_fisico !== null && estoque_sistema !== null
        ? estoque_fisico - estoque_sistema
        : (base.divergencia ?? null)

  const rawParciais =
    raw.contagem_parciais !== undefined ? raw.contagem_parciais : base.contagem_parciais

  const parciais = normalizeContagemParciais(rawParciais, estoque_fisico)

  const ordem =
    raw.ordem !== undefined ? coerceNumber(raw.ordem, base.ordem ?? 0) : (base.ordem ?? 0)

  const conferido = raw.conferido !== undefined ? Boolean(raw.conferido) : Boolean(base.conferido)

  return {
    ...base,
    ...raw,
    id: String(raw.id || base.id || ''),
    contagem: String(raw.contagem || base.contagem || ''),
    sku: String(raw.sku || base.sku || ''),
    codigo: String(raw.codigo ?? base.codigo ?? ''),
    item: String(raw.item ?? base.item ?? ''),
    categoria: String(raw.categoria ?? base.categoria ?? ''),
    unidade_medida: String(raw.unidade_medida ?? base.unidade_medida ?? ''),
    ambienteId: (raw.ambienteId as string | null | undefined) ?? base.ambienteId ?? null,
    ambienteNome: String(
      raw.ambienteNome ?? base.ambienteNome ?? (raw.ambienteId ? 'Ambiente' : 'Sem ambiente'),
    ),
    estoque_sistema,
    estoque_fisico,
    contagem_parciais: parciais,
    divergencia,
    ordem,
    conferido,
  } as PublicContagemItem
}

/**
 * Normaliza um registro de Contagem vindo de fetch ou evento realtime.
 */
export function normalizeContagem(incoming: unknown, existingLocal?: Contagem): Contagem {
  if (!incoming || typeof incoming !== 'object') {
    if (existingLocal) return existingLocal
    throw new Error('Registro de Contagem inválido.')
  }

  const raw = incoming as Record<string, unknown>
  const base = existingLocal || ({} as Partial<Contagem>)

  const total_itens =
    raw.total_itens !== undefined
      ? coerceNumber(raw.total_itens, base.total_itens ?? 0)
      : (base.total_itens ?? 0)

  const itens_conferidos =
    raw.itens_conferidos !== undefined
      ? coerceNumber(raw.itens_conferidos, base.itens_conferidos ?? 0)
      : (base.itens_conferidos ?? 0)

  const incomingExpand = (raw.expand as Contagem['expand']) || undefined
  const mergedExpand = incomingExpand || base.expand

  return {
    ...base,
    ...raw,
    id: String(raw.id || base.id || ''),
    data: String(raw.data || base.data || ''),
    unidade: (raw.unidade || base.unidade || 'Santo Disco') as Contagem['unidade'],
    tipo: (raw.tipo || base.tipo || 'Semanal') as Contagem['tipo'],
    status: (raw.status || base.status || 'Em andamento') as Contagem['status'],
    responsavel: String(raw.responsavel ?? base.responsavel ?? ''),
    total_itens,
    itens_conferidos,
    expand: mergedExpand,
    created: String(raw.created || base.created || ''),
    updated: String(raw.updated || base.updated || ''),
    collectionId: String(raw.collectionId || base.collectionId || ''),
    collectionName: String(raw.collectionName || base.collectionName || ''),
  } as Contagem
}
