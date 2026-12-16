import React, { useEffect, useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { listarContasVenda, type ContaVenda } from '@/services/cardapio'

/**
 * Escolha da conta N4 pelo NOME (ou pelo código). A pessoa escolhe; o que se
 * grava é o código da conta. Só contas ativas com "Destinado a venda" e ainda
 * sem vínculo ativo. Cada opção mostra código e conta-pai para separar nomes
 * parecidos (Guaraná 350ml, Guaraná Lata, Guaraná Zero).
 */

function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

let cache: Promise<ContaVenda[]> | null = null
export function limparCacheContasVenda() {
  cache = null
}

export function ContaVendaCombobox({
  value,
  onChange,
  codigosVinculados,
  reservados = [],
  ariaLabel = 'Item do sistema',
}: {
  value: ContaVenda | null
  onChange: (c: ContaVenda | null) => void
  /** códigos já com vínculo ativo em algum item (não aparecem) */
  codigosVinculados: Set<number>
  /** códigos já escolhidos em outra linha deste mesmo formulário */
  reservados?: number[]
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [busca, setBusca] = useState('')
  const [contas, setContas] = useState<ContaVenda[] | null>(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    if (!open || contas) return
    if (!cache) cache = listarContasVenda()
    cache
      .then((l) => setContas(l))
      .catch(() => {
        cache = null
        setErro(true)
      })
  }, [open, contas])

  const opcoes = useMemo(() => {
    if (!contas) return []
    const livres = contas.filter(
      (c) => !codigosVinculados.has(c.codigo) && !reservados.includes(c.codigo),
    )
    const tokens = normalizar(busca).split(/\s+/).filter(Boolean)
    const achados = tokens.length
      ? livres.filter((c) => {
          const alvo = normalizar(`${c.nome} ${c.codigo} ${c.conta_pai_nome}`)
          return tokens.every((t) => alvo.includes(t))
        })
      : livres
    return achados.slice(0, 60)
  }, [contas, busca, codigosVinculados, reservados])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn(
            'w-full justify-between font-normal text-left',
            !value && 'text-muted-foreground',
          )}
        >
          {value ? (
            <span className="truncate text-sm text-foreground">
              {value.nome} <span className="font-mono text-xs">· {value.codigo}</span>
            </span>
          ) : (
            <span className="truncate text-sm">Buscar pelo nome ou código</span>
          )}
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-[420px] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Ex.: guarana, caprese, 3003411"
            value={busca}
            onValueChange={setBusca}
            autoFocus
          />
          <CommandList className="max-h-72 overflow-y-auto p-1">
            {!contas && !erro && (
              <div className="py-6 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Carregando contas de
                venda…
              </div>
            )}
            {erro && (
              <p className="py-4 text-center text-xs text-destructive">
                Não foi possível carregar as contas de venda.
              </p>
            )}
            {contas && opcoes.length === 0 && (
              <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                Nenhuma conta Destinado a venda livre com esse nome. Já vinculada a outro item?
                Desvincule lá. Sem a marcação? Marque no Plano Gerencial de Contas.
              </CommandEmpty>
            )}
            {opcoes.length > 0 && (
              <CommandGroup>
                {opcoes.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.id}
                    onSelect={() => {
                      onChange(c)
                      setOpen(false)
                      setBusca('')
                    }}
                    className="flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm">{c.nome}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        <span className="font-mono">{c.codigo}</span>
                        {c.conta_pai_nome ? ` · ${c.conta_pai_nome}` : ''}
                      </div>
                    </div>
                    {value?.id === c.id && (
                      <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
