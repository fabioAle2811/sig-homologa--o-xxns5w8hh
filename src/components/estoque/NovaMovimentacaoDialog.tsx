import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import type { Filial } from '@/types/inventory'
import type { ItemElegivelMovimento } from '@/services/movimentacoes-estoque'
import { createMovimentacaoEstoque } from '@/services/movimentacoes-estoque'

interface NovaMovimentacaoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  filiais: Filial[]
  itens: ItemElegivelMovimento[]
  itensLoading: boolean
  onSuccess: () => void
}

export function NovaMovimentacaoDialog({
  open,
  onOpenChange,
  filiais,
  itens,
  itensLoading,
  onSuccess,
}: NovaMovimentacaoDialogProps) {
  const { toast } = useToast()
  const [openCombobox, setOpenCombobox] = useState(false)
  const [selectedItemKey, setSelectedItemKey] = useState('') // "sku:id" ou "produto:id"
  const [tipo, setTipo] = useState<'baixa' | 'estorno'>('baixa')
  const [quantidade, setQuantidade] = useState<string>('')
  const [filialId, setFilialId] = useState<string>('')
  const [data, setData] = useState<string>(() => {
    const today = new Date()
    return today.toISOString().slice(0, 10)
  })
  const [observacao, setObservacao] = useState<string>('')
  const [salvando, setSalvando] = useState(false)

  const selectedItem = itens.find((item) => `${item.tipo}:${item.id}` === selectedItemKey)

  const handleReset = () => {
    setSelectedItemKey('')
    setTipo('baixa')
    setQuantidade('')
    setFilialId('')
    setData(new Date().toISOString().slice(0, 10))
    setObservacao('')
    setSalvando(false)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!selectedItem) {
      toast({
        title: 'Selecione um item',
        description: 'É necessário selecionar um insumo ou produto para a movimentação.',
        variant: 'destructive',
      })
      return
    }

    const qtdNum = Number(quantidade.replace(',', '.'))
    if (!qtdNum || qtdNum <= 0) {
      toast({
        title: 'Quantidade inválida',
        description: 'Informe uma quantidade positiva maior que zero.',
        variant: 'destructive',
      })
      return
    }

    if (!filialId) {
      toast({
        title: 'Filial obrigatória',
        description: 'Selecione a filial em que a movimentação ocorreu.',
        variant: 'destructive',
      })
      return
    }

    if (!data) {
      toast({
        title: 'Data obrigatória',
        description: 'Informe a data da movimentação.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSalvando(true)

      await createMovimentacaoEstoque({
        item_tipo: selectedItem.tipo,
        item_sku: selectedItem.tipo === 'sku' ? selectedItem.id : undefined,
        item_produto: selectedItem.tipo === 'produto' ? selectedItem.id : undefined,
        tipo,
        quantidade: qtdNum,
        unidade: selectedItem.unidade,
        filial: filialId,
        data,
        origem: 'manual',
        observacao: observacao.trim() || undefined,
      })

      toast({
        title: 'Movimentação realizada com sucesso',
        description: `${tipo === 'baixa' ? 'Baixa' : 'Estorno'} de ${qtdNum} ${selectedItem.unidade || 'UN'} gravada no estoque.`,
      })

      handleReset()
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível gravar a movimentação. Verifique os dados e tente novamente.'
      toast({
        title: 'Erro ao salvar movimentação',
        description: msg.includes('400')
          ? 'Dados inválidos. Verifique os campos preenchidos.'
          : 'Ocorreu um erro ao processar a movimentação. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!salvando) {
          if (!v) handleReset()
          onOpenChange(v)
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova Movimentação de Estoque</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-4 py-2">
          {/* Item combobox */}
          <div className="space-y-1.5">
            <Label>Item (Insumo ou Revenda) *</Label>
            <Popover open={openCombobox} onOpenChange={setOpenCombobox}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={openCombobox}
                  className="w-full justify-between font-normal"
                  disabled={salvando || itensLoading}
                >
                  {selectedItem ? (
                    <span className="truncate">
                      [{selectedItem.tipo === 'sku' ? 'Insumo' : 'Revenda'}] {selectedItem.nome}{' '}
                      {selectedItem.unidade ? `(${selectedItem.unidade})` : ''}
                    </span>
                  ) : itensLoading ? (
                    'Carregando itens...'
                  ) : (
                    'Buscar insumo ou produto...'
                  )}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar por nome do item..." />
                  <CommandList className="max-h-64">
                    <CommandEmpty>Nenhum item com controle de estoque encontrado.</CommandEmpty>
                    <CommandGroup heading="Insumos e Produtos de Revenda">
                      {itens.map((item) => {
                        const key = `${item.tipo}:${item.id}`
                        const isSelected = selectedItemKey === key
                        return (
                          <CommandItem
                            key={key}
                            value={`${item.nome} ${item.codigo || ''}`}
                            onSelect={() => {
                              setSelectedItemKey(key)
                              setOpenCombobox(false)
                            }}
                          >
                            <Check
                              className={cn(
                                'mr-2 h-4 w-4',
                                isSelected ? 'opacity-100' : 'opacity-0',
                              )}
                            />
                            <div className="flex flex-col text-sm">
                              <span>
                                <span className="font-medium">
                                  [{item.tipo === 'sku' ? 'Insumo' : 'Revenda'}]
                                </span>{' '}
                                {item.nome}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Saldo: {item.saldoAtual ?? 0} {item.unidade || 'UN'}
                              </span>
                            </div>
                          </CommandItem>
                        )
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {/* Tipo e Quantidade */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Tipo de Movimento *</Label>
              <Select
                value={tipo}
                onValueChange={(val: 'baixa' | 'estorno') => setTipo(val)}
                disabled={salvando}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="baixa">Baixa (Saída)</SelectItem>
                  <SelectItem value="estorno">Estorno (Entrada)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Quantidade *</Label>
              <div className="relative">
                <Input
                  type="number"
                  step="0.001"
                  min="0.001"
                  placeholder="0,000"
                  value={quantidade}
                  onChange={(e) => setQuantidade(e.target.value)}
                  disabled={salvando}
                  required
                />
                {selectedItem?.unidade && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground uppercase">
                    {selectedItem.unidade}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Filial e Data */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Filial *</Label>
              <Select value={filialId} onValueChange={setFilialId} disabled={salvando}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a filial" />
                </SelectTrigger>
                <SelectContent>
                  {filiais.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Data *</Label>
              <Input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                disabled={salvando}
                required
              />
            </div>
          </div>

          {/* Observação */}
          <div className="space-y-1.5">
            <Label>Observação</Label>
            <Input
              placeholder="Motivo da movimentação (opcional)"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              disabled={salvando}
              maxLength={250}
            />
          </div>

          <DialogFooter className="pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={salvando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando || !selectedItem || !filialId || !quantidade}>
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {salvando ? 'Salvando...' : 'Salvar Movimentação'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
