/**
 * Utilitários de similaridade de strings usados pela ferramenta de
 * consolidação de favorecidos.
 *
 * Exporta:
 *  - normalizarTexto(s): padroniza um texto para comparação.
 *  - similaridadeStrings(a, b): coeficiente de Dice sobre bigramas (0..1).
 */

/** Termos societários removidos durante a normalização. */
const TERMOS_SOCIETARIOS = [
  'LTDA ME',
  'LTDA EPP',
  'LTDA',
  'ME',
  'EPP',
  'EIRELI',
  'SA',
  'S A',
  'S/A',
  'SS',
  'LTDA.',
]

/**
 * Normaliza um texto para comparação de similaridade:
 * lowercase, remove acentos, trim, remove pontuação e termos societários.
 */
export function normalizarTexto(s: string): string {
  if (!s) return ''
  let out = s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove acentos
    .trim()

  // remove termos societários (palavras inteiras)
  for (const termo of TERMOS_SOCIETARIOS) {
    // \b não funciona bem com "/"; usa boundary customizada
    const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`(^|[\\s/.-])${escaped}(?=[\\s/.-]|$)`, 'g'), ' ')
  }

  // remove pontuação e espaços extras
  out = out
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return out
}

/** Gera os bigramas (pares de caracteres) de uma string normalizada. */
function bigramas(s: string): string[] {
  if (s.length < 2) return s.length === 1 ? [s] : []
  const grams: string[] = []
  for (let i = 0; i < s.length - 1; i++) {
    grams.push(s.slice(i, i + 2))
  }
  return grams
}

/**
 * Coeficiente de Dice sobre bigramas: 2 * |A ∩ B| / (|A| + |B|).
 * Retorna um valor entre 0 (completamente diferente) e 1 (idêntico).
 */
export function similaridadeStrings(a: string, b: string): number {
  const na = normalizarTexto(a)
  const nb = normalizarTexto(b)
  if (na === nb) return 1
  if (na.length === 0 || nb.length === 0) return 0

  const ga = bigramas(na)
  const gb = bigramas(nb)
  if (ga.length === 0 || gb.length === 0) {
    // fallback para strings de 1 caractere
    return na === nb ? 1 : 0
  }

  // conta interseção
  const mapA = new Map<string, number>()
  for (const g of ga) mapA.set(g, (mapA.get(g) ?? 0) + 1)
  let intersecao = 0
  for (const g of gb) {
    const c = mapA.get(g)
    if (c && c > 0) {
      intersecao += 1
      mapA.set(g, c - 1)
    }
  }

  return (2 * intersecao) / (ga.length + gb.length)
}

export default similaridadeStrings
