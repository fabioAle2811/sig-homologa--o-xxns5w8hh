import { useEffect, useMemo, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { buscarBancoPorCodigo, buscarBancosPorTermo, type Banco } from '@/lib/bancos-brasil'

interface CodBancoBancoInputsProps {
  codBanco: string
  banco: string
  onCodBancoChange: (value: string) => void
  onBancoChange: (value: string) => void
  disabled?: boolean
  inputCls?: string
  labelCls?: string
}

/**
 * Par Cod. Banco + Banco do cadastro de favorecidos, com autocomplete da lista
 * BACEN embutida (src/lib/bancos-brasil.ts):
 * - Digitar o código preenche o nome automaticamente quando o código existe.
 * - Código inexistente não altera o nome (ficará editável livremente).
 * - Digitar no campo Banco abre autocomplete por nome OU código; selecionar
 *   preenche os dois campos.
 *
 * Componente controlado: o dono do estado continua sendo o formulário pai.
 */
export function CodBancoBancoInputs({
  codBanco,
  banco,
  onCodBancoChange,
  onBancoChange,
  disabled = false,
  inputCls = '',
  labelCls = '',
}: CodBancoBancoInputsProps) {
  const [sugestoes, setSugestoes] = useState<Banco[]>([])
  const [aberta, setAberta] = useState(false)
  const [destaque, setDestaque] = useState(0)
  const bancoRef = useRef<HTMLDivElement>(null)
  const selecaoManualRef = useRef(false)

  // Fecha o dropdown ao clicar fora
  useEffect(() => {
    if (!aberta) return
    const onPointerDown = (e: PointerEvent) => {
      if (bancoRef.current && !bancoRef.current.contains(e.target as Node)) {
        setAberta(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [aberta])

  // Digitação no código: se existir banco com esse código, preenche o nome.
  // Código inexistente NÃO altera o nome (usuário pode digitar banco exótico).
  const handleCodBancoChange = (value: string) => {
    onCodBancoChange(value)
    const match = buscarBancoPorCodigo(value)
    if (match) {
      setAberta(false)
      onBancoChange(match.nome)
    }
  }

  // Digitação no campo Banco: abre autocomplete por nome OU código.
  const handleBancoChange = (value: string) => {
    onBancoChange(value)
    selecaoManualRef.current = false
    if (!value.trim()) {
      setSugestoes([])
      setAberta(false)
      return
    }
    const resultados = buscarBancosPorTermo(value, 8)
    setSugestoes(resultados)
    setDestaque(0)
    setAberta(resultados.length > 0)
  }

  const selecionar = (b: Banco) => {
    selecaoManualRef.current = true
    onCodBancoChange(b.codigo)
    onBancoChange(b.nome)
    setAberta(false)
    setSugestoes([])
  }

  const onKeyDownBanco = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!aberta || sugestoes.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setDestaque((d) => (d + 1) % sugestoes.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setDestaque((d) => (d - 1 + sugestoes.length) % sugestoes.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      selecionar(sugestoes[destaque])
    } else if (e.key === 'Escape') {
      setAberta(false)
    }
  }

  const lista = useMemo(() => (aberta ? sugestoes : []), [aberta, sugestoes])

  return (
    <>
      <div className="space-y-0.5 col-span-1 sm:col-span-2 md:col-span-2">
        <label htmlFor="b-codbanco" className={labelCls}>
          Cod. Banco
        </label>
        <Input
          id="b-codbanco"
          value={codBanco}
          onChange={(e) => handleCodBancoChange(e.target.value)}
          disabled={disabled}
          className={inputCls}
          placeholder="Ex: 341"
          autoComplete="off"
        />
      </div>
      <div className="relative space-y-0.5 col-span-1 sm:col-span-2 md:col-span-4" ref={bancoRef}>
        <label htmlFor="b-banco" className={labelCls}>
          Banco
        </label>
        <Input
          id="b-banco"
          value={banco}
          onChange={(e) => handleBancoChange(e.target.value)}
          onKeyDown={onKeyDownBanco}
          disabled={disabled}
          className={inputCls}
          placeholder="Ex: Itau"
          autoComplete="off"
          role="combobox"
          aria-expanded={aberta}
          aria-controls="banco-autocomplete"
        />
        {aberta && lista.length > 0 && (
          <ul
            id="banco-autocomplete"
            role="listbox"
            className="absolute z-50 top-full left-0 right-0 mt-0.5 max-h-52 overflow-y-auto rounded-md border border-border bg-popover shadow-md text-xs"
          >
            {lista.map((b, idx) => (
              <li key={`${b.codigo}-${b.nome}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={idx === destaque}
                  onMouseDown={(e) => {
                    // mousedown para rodar antes do blur do input
                    e.preventDefault()
                    selecionar(b)
                  }}
                  onMouseEnter={() => setDestaque(idx)}
                  className={`flex w-full items-center gap-2 px-2 py-1.5 text-left ${
                    idx === destaque ? 'bg-accent' : ''
                  }`}
                >
                  <span className="font-mono w-9 shrink-0 text-muted-foreground">{b.codigo}</span>
                  <span className="truncate">{b.nome}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!aberta && !banco.trim() && (
          <p className="text-[10px] text-muted-foreground/45 dark:text-muted-foreground/40">
            Digite o código ao lado para preencher automaticamente
          </p>
        )}
      </div>
    </>
  )
}
