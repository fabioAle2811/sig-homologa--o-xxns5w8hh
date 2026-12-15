/**
 * Helper compartilhado para detecção de datas atípicas (limiar de 180 dias / ~6 meses).
 *
 * Utilizado de forma idêntica em:
 * 1. Modal LancamentoLote (aviso consultivo no Live Summary Panel e panelValidations)
 * 2. Tabela Lancamentos (badge 'Data atípica' na célula Item)
 * 3. Ação de aprovação de rascunhos (toast informativo consultivo)
 *
 * Regras:
 * - Limiar de 180 dias fixo.
 * - Cálculo NUNCA lança exceção (degrada silenciosamente para { isAtipica: false }).
 * - Lançamentos gerados por serviços, importações automatizadas de NF-e ou séries de recorrência
 *   NÃO são considerados data atípica pelo usuário (avaliar apenas data digitada).
 */

export const LIMIAR_DIAS_DATA_ATIPICA = 180

export interface DataAtipicaResult {
  /** Se a data é válida e está a mais de 180 dias de hoje */
  isAtipica: boolean
  /** Diferença absoluta em dias inteiros (arredondado) */
  diferencaDias: number
  /** Se a data está no passado em relação a hoje */
  isPassado: boolean
  /** Se a data está no futuro em relação a hoje */
  isFuturo: boolean
  /** Data formatada no padrão brasileiro dd/mm/aaaa, ou string vazia se inválida */
  dataBr: string
  /** String ISO normalizada YYYY-MM-DD */
  dataIso: string
}

/**
 * Normaliza qualquer valor de data para string YYYY-MM-DD defensivamente.
 */
export function normalizarIsoDate(dateVal: unknown): string {
  try {
    if (!dateVal) return ''
    if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
      const y = dateVal.getFullYear()
      const m = String(dateVal.getMonth() + 1).padStart(2, '0')
      const d = String(dateVal.getDate()).padStart(2, '0')
      return `${y}-${m}-${d}`
    }
    if (typeof dateVal === 'string') {
      const trimmed = dateVal.trim()
      if (!trimmed) return ''
      // Formato YYYY-MM-DD ou YYYY-MM-DDTHH:mm:ss
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
        return trimmed.slice(0, 10)
      }
      // Formato DD/MM/YYYY
      const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      if (brMatch) {
        const d = String(parseInt(brMatch[1], 10)).padStart(2, '0')
        const m = String(parseInt(brMatch[2], 10)).padStart(2, '0')
        const y = brMatch[3]
        return `${y}-${m}-${d}`
      }
      // Formato DD/MM/YY
      const brShortMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/)
      if (brShortMatch) {
        const d = String(parseInt(brShortMatch[1], 10)).padStart(2, '0')
        const m = String(parseInt(brShortMatch[2], 10)).padStart(2, '0')
        const shortYear = parseInt(brShortMatch[3], 10)
        const y = shortYear <= 49 ? 2000 + shortYear : 1900 + shortYear
        return `${y}-${m}-${d}`
      }
    }
    return ''
  } catch {
    return ''
  }
}

/**
 * Converte data ISO YYYY-MM-DD para formato brasileiro dd/mm/aaaa.
 */
export function formatarDataBr(isoDate: string): string {
  try {
    if (!isoDate || typeof isoDate !== 'string') return ''
    const clean = isoDate.trim().slice(0, 10)
    const parts = clean.split('-')
    if (parts.length === 3) {
      const [y, m, d] = parts
      if (y.length === 4 && m.length === 2 && d.length === 2) {
        return `${d}/${m}/${y}`
      }
    }
    return ''
  } catch {
    return ''
  }
}

/**
 * Avalia se uma data está fora da janela de 180 dias de hoje.
 * Nunca lança exceção.
 *
 * @param dateVal Data a avaliar (string ISO, Date, string BR)
 * @param baseDate Data base opcional (default: meia-noite local de hoje)
 */
export function avaliarDataAtipica(dateVal: unknown, baseDate?: Date): DataAtipicaResult {
  const fallback: DataAtipicaResult = {
    isAtipica: false,
    diferencaDias: 0,
    isPassado: false,
    isFuturo: false,
    dataBr: '',
    dataIso: '',
  }

  try {
    const iso = normalizarIsoDate(dateVal)
    if (!iso || iso.length !== 10) return fallback

    const parts = iso.split('-')
    if (parts.length !== 3) return fallback
    const y = parseInt(parts[0], 10)
    const m = parseInt(parts[1], 10)
    const d = parseInt(parts[2], 10)

    if (isNaN(y) || isNaN(m) || isNaN(d) || m < 1 || m > 12 || d < 1 || d > 31) {
      return fallback
    }

    // Cria datas ancoradas ao meio-dia UTC para evitar distorções de fuso e horário de verão
    const targetUtc = Date.UTC(y, m - 1, d, 12, 0, 0)

    const ref = baseDate instanceof Date && !isNaN(baseDate.getTime()) ? baseDate : new Date()
    const todayUtc = Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate(), 12, 0, 0)

    const MS_POR_DIA = 1000 * 60 * 60 * 24
    const diffMs = targetUtc - todayUtc
    const diferencaDias = Math.round(Math.abs(diffMs) / MS_POR_DIA)

    const isPassado = diffMs < -MS_POR_DIA * 0.5
    const isFuturo = diffMs > MS_POR_DIA * 0.5
    const isAtipica = diferencaDias > LIMIAR_DIAS_DATA_ATIPICA
    const dataBr = formatarDataBr(iso)

    return {
      isAtipica,
      diferencaDias,
      isPassado,
      isFuturo,
      dataBr,
      dataIso: iso,
    }
  } catch {
    return fallback
  }
}

export interface LancamentoContextoOrigem {
  lote_id?: string | null
  origem_importacao?: string | null
  recorrencia_id?: string | null
  aguardando_aprovacao?: boolean | null
  editado?: boolean | null
}

/**
 * Verifica se um lançamento foi gerado automaticamente por serviço, importação ou recorrência,
 * onde o aviso de data atípica NÃO deve ser exibido porque a data não foi digitada pelo usuário.
 *
 * Critérios conservadores (Passo 7):
 * - lote_id começando com auto_rec_ (ex: geração automática de NF-e)
 * - lote_id de serviços automatizados (liq-recebiveis-, dre-vendas-, ifood-, banco-vendas-)
 * - origem_importacao preenchida (ex: 'importacao-automatica-nfe', etc.)
 * - recorrencia_id preenchido (série de recorrência automática "Sempre")
 */
export function isOrigemAutomaticaOuRecorrente(
  item: LancamentoContextoOrigem | null | undefined,
): boolean {
  try {
    if (!item) return false

    const loteId = String(item.lote_id || '')
      .trim()
      .toLowerCase()
    if (loteId) {
      if (loteId.startsWith('auto_rec_')) return true
      if (loteId.startsWith('liq-recebiveis-')) return true
      if (loteId.startsWith('dre-vendas-')) return true
      if (loteId.startsWith('ifood-')) return true
      if (loteId.startsWith('banco-vendas-')) return true
    }

    const origemImp = String(item.origem_importacao || '')
      .trim()
      .toLowerCase()
    if (origemImp) return true

    const recId = String(item.recorrencia_id || '').trim()
    if (recId) return true

    return false
  } catch {
    return false
  }
}

/**
 * Avalia se um lançamento da tabela deve exibir a badge 'Data atípica'.
 * Regra: data fora de 180 dias E não ser de serviço/importação/recorrência.
 */
export function deveExibirBadgeDataAtipica(
  dateVal: unknown,
  item?: LancamentoContextoOrigem | null,
  baseDate?: Date,
): boolean {
  try {
    if (item && isOrigemAutomaticaOuRecorrente(item)) {
      return false
    }
    const res = avaliarDataAtipica(dateVal, baseDate)
    return res.isAtipica
  } catch {
    return false
  }
}
