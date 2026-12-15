/* Command Palette global (Ctrl/Cmd + K) - navegação rápida entre as rotas do app.
 *
 * Só navega: não altera dados. A lista recebida já vem filtrada por permissão
 * de módulo pelo Layout, então o que aparece aqui é exatamente o que o usuário
 * pode abrir no menu lateral.
 */
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'

export interface CommandPaletteItem {
  title: string
  href: string
  icon: React.ElementType
}

interface CommandPaletteProps {
  items: CommandPaletteItem[]
}

export function CommandPalette({ items }: CommandPaletteProps) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Ctrl+K (Windows/Linux) ou Cmd+K (macOS)
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((prev) => !prev)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleSelect = useCallback(
    (href: string) => {
      setOpen(false)
      navigate(href)
    },
    [navigate],
  )

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Ir para uma tela..." />
      <CommandList>
        <CommandEmpty>Nenhuma tela encontrada.</CommandEmpty>
        <CommandGroup heading="Telas">
          {items.map((item) => {
            const Icon = item.icon
            return (
              <CommandItem
                key={item.href}
                value={`${item.title} ${item.href}`}
                onSelect={() => handleSelect(item.href)}
              >
                <Icon className="mr-2 h-4 w-4" />
                <span>{item.title}</span>
                <span className="ml-auto text-[11px] text-muted-foreground">{item.href}</span>
              </CommandItem>
            )
          })}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
