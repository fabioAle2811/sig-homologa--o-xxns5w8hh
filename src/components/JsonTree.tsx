import { useState, useCallback } from 'react'
import { ChevronRight, ChevronDown } from 'lucide-react'

/**
 * Visualizador de JSON recursivo com syntax highlighting, colapsar/expandir
 * de objetos e arrays, e contagem de itens. Sem dependências externas.
 *
 * Cores:
 *  - chaves/objetos: cor primária (verde do projeto)
 *  - strings: verde
 *  - números: laranja
 *  - booleanos: roxo
 *  - null: cinza
 */

const PRIMARY = 'hsl(152 62% 38%)'

type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue }

interface JsonNodeProps {
  /** Rótulo da chave quando este nó é valor de uma propriedade. */
  keyName?: string
  value: JsonValue
  /** Indica se é o nó raiz (não mostra vírgula final nem chave). */
  isRoot?: boolean
  /** Se deve renderizar a vírgula ao final (quando há irmão seguinte). */
  isLast: boolean
}

function isCollapsible(value: JsonValue): boolean {
  if (value === null) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'object') return Object.keys(value).length > 0
  return false
}

function primitiveClass(value: string | number | boolean | null): string {
  if (value === null) return 'text-muted-foreground'
  if (typeof value === 'string') return 'text-green-600'
  if (typeof value === 'number') return 'text-orange-600'
  if (typeof value === 'boolean') return 'text-purple-600'
  return 'text-foreground'
}

function primitiveText(value: string | number | boolean | null): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  return String(value)
}

function summary(value: JsonValue): string {
  if (Array.isArray(value)) return `Array(${value.length})`
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value)
    return `{${keys.length}}`
  }
  return ''
}

function JsonNode({ keyName, value, isRoot = false, isLast }: JsonNodeProps) {
  const collapsible = isCollapsible(value)
  const [collapsed, setCollapsed] = useState(false)

  const toggle = useCallback(
    (e: React.MouseEvent | React.KeyboardEvent) => {
      if (!collapsible) return
      e.stopPropagation()
      setCollapsed((c) => !c)
    },
    [collapsible],
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!collapsible) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggle(e)
      }
    },
    [collapsible, toggle],
  )

  // Primitivos (string, number, boolean, null)
  if (!collapsible) {
    return (
      <div className="flex items-start gap-1 font-mono text-xs leading-relaxed">
        {!isRoot && keyName !== undefined && (
          <>
            <span className="font-semibold" style={{ color: PRIMARY }}>
              "{keyName}"
            </span>
            <span className="text-muted-foreground">: </span>
          </>
        )}
        <span className={primitiveClass(value as string | number | boolean | null)}>
          {primitiveText(value as string | number | boolean | null)}
        </span>
        {!isRoot && !isLast && <span className="text-muted-foreground">,</span>}
      </div>
    )
  }

  const isArray = Array.isArray(value)
  const entries: [string, JsonValue][] = isArray
    ? (value as JsonValue[]).map((v, i) => [String(i), v])
    : Object.entries(value as { [k: string]: JsonValue })

  const openBracket = isArray ? '[' : '{'
  const closeBracket = isArray ? ']' : '}'

  // Nó colapsado: mostra apenas a chave + resumo
  if (collapsed) {
    return (
      <div className="flex items-start gap-1 font-mono text-xs leading-relaxed">
        {!isRoot && keyName !== undefined && (
          <>
            <span className="font-semibold" style={{ color: PRIMARY }}>
              "{keyName}"
            </span>
            <span className="text-muted-foreground">: </span>
          </>
        )}
        <button
          type="button"
          onClick={toggle}
          onKeyDown={handleKeyDown}
          aria-label={
            isArray
              ? `Expandir array com ${entries.length} itens`
              : `Expandir objeto com ${entries.length} propriedades`
          }
          aria-expanded={false}
          className="inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 min-h-[20px]"
        >
          <ChevronRight className="w-3 h-3 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-muted-foreground">{openBracket}</span>
          <span className="text-muted-foreground/80 italic">{summary(value)}</span>
          <span className="text-muted-foreground">{closeBracket}</span>
        </button>
        {!isRoot && !isLast && <span className="text-muted-foreground">,</span>}
      </div>
    )
  }

  // Nó expandido
  return (
    <div className="font-mono text-xs leading-relaxed">
      <div className="flex items-start gap-1">
        {!isRoot && keyName !== undefined && (
          <>
            <span className="font-semibold" style={{ color: PRIMARY }}>
              "{keyName}"
            </span>
            <span className="text-muted-foreground">: </span>
          </>
        )}
        {collapsible ? (
          <button
            type="button"
            onClick={toggle}
            onKeyDown={handleKeyDown}
            aria-label={
              isArray
                ? `Recolher array com ${entries.length} itens`
                : `Recolher objeto com ${entries.length} propriedades`
            }
            aria-expanded={true}
            className="inline-flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 min-h-[20px]"
          >
            <ChevronDown className="w-3 h-3 shrink-0 text-muted-foreground" aria-hidden />
            <span className="text-muted-foreground">{openBracket}</span>
          </button>
        ) : (
          <span className="text-muted-foreground">{openBracket}</span>
        )}
      </div>
      <div className="pl-4 border-l border-border/60 ml-1.5">
        {entries.map(([k, v], idx) => (
          <JsonNode key={k} keyName={k} value={v} isLast={idx === entries.length - 1} />
        ))}
      </div>
      <div className="flex items-start gap-1">
        <span className="text-muted-foreground">{closeBracket}</span>
        {!isRoot && !isLast && <span className="text-muted-foreground">,</span>}
      </div>
    </div>
  )
}

export interface JsonTreeProps {
  data: unknown
  className?: string
}

export default function JsonTree({ data, className }: JsonTreeProps) {
  // Garante um valor JSON válido
  const value = (data === undefined ? null : data) as JsonValue
  return (
    <div className={className}>
      <JsonNode value={value} isRoot isLast />
    </div>
  )
}
