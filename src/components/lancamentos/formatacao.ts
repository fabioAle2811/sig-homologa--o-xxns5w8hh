// formatacao — paginação, cores de lote e formatação de moeda/data da tela /lancamentos
// (Onda 2d, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo código; estado e ações continuam na página.

export const PAGE_SIZE_OPTIONS = [75, 150, 300] as const

// Paleta suave e elegante de 8 cores para marcação visual determinística de lotes
// Tons dessaturados que combinam perfeitamente com o tema stone/terracotta do app:
// 1. Azul acinzentado / Slate blue
// 2. Verde sálvia / Sage green
// 3. Âmbar suave / Warm amber
// 4. Terracota suave / Warm terracotta
// 5. Roxo acinzentado / Muted mauve
// 6. Teal suave / Soft teal
// 7. Oliva suave / Soft olive
// 8. Coral rosa acinzentado / Dusty rose
export interface LoteColorConfig {
  borderColor: string
  bgTint: string
  hoverBgTint: string
}

/* PADRAO GRAFITE (18/11/2026): a tabela NAO se colore por lote.
   Antes eram 8 cores pasteis sorteadas por hash do lote tingindo a linha
   inteira (verde, ambar, terracota, malva, teal, oliva, rosa) — era o maior
   sinal de amadorismo da tela. Agora a linha fica neutra e o agrupamento
   por lote aparece so como uma barra vertical de 2px a esquerda: a mesma
   informacao, sem ruido de cor. */
const LOTE_PALETTE: readonly LoteColorConfig[] = [
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  // As entradas seguintes existem apenas para satisfazer o indice do hash;
  // todas apontam para o mesmo marcador neutro.
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
]

const NEUTRO: LoteColorConfig = {
  borderColor: 'rgba(17, 20, 24, 0.35)',
  bgTint: 'transparent',
  hoverBgTint: 'transparent',
}

// Algoritmo DJB2 para hash estável e determinístico de string -> índice na paleta
export function getLoteColor(loteId: unknown): LoteColorConfig | null {
  if (typeof loteId !== 'string') {
    return NEUTRO
  }
  const trimmed = loteId.trim()
  if (!trimmed) {
    return NEUTRO
  }

  let hash = 5381
  for (let i = 0; i < trimmed.length; i++) {
    hash = ((hash << 5) + hash + trimmed.charCodeAt(i)) | 0
  }
  const index = Math.abs(hash) % LOTE_PALETTE.length
  return LOTE_PALETTE[index]
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function formatCurrency(val: number): string {
  return currencyFormatter.format(val || 0)
}

// Defensive date normalizer helper
export function safeNormalizeDateString(val: unknown): string {
  if (typeof val === 'string') {
    return val.trim()
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    try {
      return val.toISOString().slice(0, 10)
    } catch {
      return ''
    }
  }
  return ''
}

export function formatDate(dateStr: unknown): string {
  try {
    const str = safeNormalizeDateString(dateStr)
    if (!str || typeof str !== 'string' || str.length < 10) return '-'
    const isoDatePart = typeof str.slice === 'function' ? str.slice(0, 10) : ''
    if (!isoDatePart || typeof isoDatePart.split !== 'function') return '-'
    const parts = isoDatePart.split('-')
    if (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[0] === 'string' &&
      parts[0].length === 4
    ) {
      const [year, month, day] = parts
      return `${day}/${month}/${year}`
    }
    return str
  } catch {
    return '-'
  }
}

export function formatDateShortYear(dateStr: unknown): string {
  try {
    const str = safeNormalizeDateString(dateStr)
    if (!str || typeof str !== 'string' || str.length < 10) return '-'
    const isoDatePart = typeof str.slice === 'function' ? str.slice(0, 10) : ''
    if (!isoDatePart || typeof isoDatePart.split !== 'function') return '-'
    const parts = isoDatePart.split('-')
    if (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[0] === 'string' &&
      parts[0].length === 4
    ) {
      const [year, month, day] = parts
      const shortYear =
        typeof year === 'string' && typeof year.slice === 'function' ? year.slice(-2) : year
      return `${day}/${month}/${shortYear}`
    }
    return str
  } catch {
    return '-'
  }
}
