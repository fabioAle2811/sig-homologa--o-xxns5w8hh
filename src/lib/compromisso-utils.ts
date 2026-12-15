import { differenceInCalendarDays, parseISO, format, isValid } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type { StatusCompromisso, TipoCompromisso } from '@/types/compromissos'

export interface ComputedStatus {
  status: StatusCompromisso
  label: string
  badgeClass: string
  daysText: string
}

/**
 * Calcula dinamicamente o status e o texto de dias restantes
 * Regras:
 * - Se storedStatus === "Renovado" → Azul independente da data.
 * - Se storedStatus === "Arquivado" → Cinza independente da data.
 * - Se data_vencimento no passado → "Vencido" em vermelho.
 * - Se hoje está dentro de dias_alerta dias antes do vencimento → "Atenção" em âmbar.
 * - Senão → "Vigente" em verde.
 *
 * Texto de dias restantes:
 * - Futuro: "X dias restantes" (ou "1 dia restante")
 * - Passado: "Vencido há X dias" (ou "Vencido há 1 dia")
 * - Hoje: "Vence hoje"
 */
export function computeCompromissoStatus(
  dataVencimentoStr: string,
  diasAlerta: number,
  storedStatus?: StatusCompromisso,
): ComputedStatus {
  // Tratamento de data
  const vencimentoDate = parseISO(dataVencimentoStr.split('T')[0])
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  let diffDays = 0
  if (isValid(vencimentoDate)) {
    vencimentoDate.setHours(0, 0, 0, 0)
    diffDays = differenceInCalendarDays(vencimentoDate, today)
  }

  let daysText = 'Vence hoje'
  if (diffDays > 1) {
    daysText = `${diffDays} dias restantes`
  } else if (diffDays === 1) {
    daysText = '1 dia restante'
  } else if (diffDays === 0) {
    daysText = 'Vence hoje'
  } else if (diffDays === -1) {
    daysText = 'Vencido há 1 dia'
  } else {
    daysText = `Vencido há ${Math.abs(diffDays)} dias`
  }

  if (storedStatus === 'Renovado') {
    return {
      status: 'Renovado',
      label: 'Renovado',
      badgeClass:
        'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
      daysText,
    }
  }

  if (storedStatus === 'Arquivado') {
    return {
      status: 'Arquivado',
      label: 'Arquivado',
      badgeClass:
        'bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700',
      daysText,
    }
  }

  // Se a data de vencimento está no passado
  if (diffDays < 0) {
    return {
      status: 'Vencido',
      label: 'Vencido',
      badgeClass:
        'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
      daysText,
    }
  }

  // Se está dentro de dias_alerta
  if (diffDays <= diasAlerta) {
    return {
      status: 'Atenção',
      label: 'Atenção',
      badgeClass:
        'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      daysText,
    }
  }

  return {
    status: 'Vigente',
    label: 'Vigente',
    badgeClass:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    daysText,
  }
}

/**
 * Formata datas ISO (YYYY-MM-DD ou com time) para DD/MM/YYYY
 */
export function formatDataVencimento(dataStr: string | null | undefined): string {
  if (!dataStr) return '—'
  try {
    const raw = dataStr.split('T')[0]
    const d = parseISO(raw)
    if (!isValid(d)) return dataStr
    return format(d, 'dd/MM/yyyy', { locale: ptBR })
  } catch {
    return dataStr
  }
}

/**
 * Retorna classe de cor para badge do tipo de compromisso
 */
export function getTipoBadgeClass(tipo: TipoCompromisso): string {
  switch (tipo) {
    case 'Licença':
      return 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800'
    case 'Certificado':
      return 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
    case 'Contrato':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800'
    case 'Seguro':
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800'
    case 'Alvará':
      return 'bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
    case 'Outro':
    default:
      return 'bg-stone-100 text-stone-800 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700'
  }
}
