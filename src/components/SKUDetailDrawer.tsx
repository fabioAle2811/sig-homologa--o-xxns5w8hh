import React, { useState, useEffect, useMemo } from 'react'
import {
  X,
  Edit2,
  Trash2,
  Save,
  Loader2,
  AlertCircle,
  Plus,
  ChevronDown,
  Check,
} from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useToast } from '@/hooks/use-toast'
import { createSKU, updateSKU, deleteSKU, getNextAvailableCodeForGroup } from '@/services/skus'
import { fetchSubgruposCadastros } from '@/services/subgrupos-cadastros'
import { extractFieldErrors } from '@/lib/pocketbase/errors'
import type { SKU, Grupo } from '@/types/inventory'
import type { SubgrupoCadastros } from '@/types/cadastros'

interface SKUDetailDrawerProps {
  sku: SKU | null
  isOpen: boolean
  isCreating: boolean
  grupos: Grupo[]
  onClose: () => void
  onSuccess: () => void
}

export default function SKUDetailDrawer({
  sku,
  isOpen,
  isCreating,
  grupos,
  onClose,
  onSuccess,
}: SKUDetailDrawerProps) {
  const { toast } = useToast()

  const [isEditing, setIsEditing] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [submitting, setLoadingSubmitting] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)

  // Form fields
  const [codChave, setCodChave] = useState<number | ''>('')
  const [chave, setChave] = useState('')
  const [codGrupo, setCodGrupo] = useState<number | ''>('')
  const [grupoName, setGrupoName] = useState('')
  const [subgrupoName, setSubgrupoName] = useState('')
  const [codigo, setCodigo] = useState<number | ''>('')
  const [item, setItem] = useState('')

  // Subgrupos lookup e combobox
  const [subgruposCad, setSubgruposCad] = useState<SubgrupoCadastros[]>([])
  const [grupoComboboxOpen, setGrupoComboboxOpen] = useState(false)

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Fetch subgrupos
  useEffect(() => {
    fetchSubgruposCadastros()
      .then((data) => setSubgruposCad(data))
      .catch((e) => console.error('Erro ao buscar subgrupos:', e))
  }, [])

  // Subgrupos filtrados cascata pelo Grupo selecionado
  const filteredSubgrupos = useMemo(() => {
    if (!grupoName.trim()) return []
    const matchedGrupoObj = grupos.find(
      (g) => g.grupo.trim().toLowerCase() === grupoName.trim().toLowerCase(),
    )
    return subgruposCad.filter((sg) => {
      if (sg.grupo_id && matchedGrupoObj) {
        return sg.grupo_id === matchedGrupoObj.id
      }
      if (sg.expand?.grupo_id?.nome) {
        return sg.expand.grupo_id.nome.trim().toLowerCase() === grupoName.trim().toLowerCase()
      }
      return false
    })
  }, [grupoName, grupos, subgruposCad])

  useEffect(() => {
    if (isCreating) {
      setIsEditing(true)
      setCodChave(3000)
      setChave('CUSTOS VARIAVEIS')
      if (grupos.length > 0) {
        const first = grupos[0]
        setCodGrupo(first.cod_grupo)
        setGrupoName(first.grupo)
        setCodChave(first.cod_chave || 3000)
        setChave(first.chave || 'CUSTOS VARIAVEIS')
        autoPrefillCode(first.cod_grupo, first.grupo)
      } else {
        setCodGrupo('')
        setGrupoName('')
        setCodigo('')
      }
      setItem('')
      setFieldErrors({})
    } else if (sku) {
      setIsEditing(false)
      setCodChave(sku.cod_chave)
      setChave(sku.chave)
      setCodGrupo(sku.cod_grupo)
      setGrupoName(sku.grupo)
      setSubgrupoName(sku.subgrupo || '')
      setCodigo(sku.codigo)
      setItem(sku.item)
      setFieldErrors({})
    }
  }, [sku, isCreating, isOpen, grupos])

  const autoPrefillCode = async (gCode: number, gName: string) => {
    const nextCode = await getNextAvailableCodeForGroup(gCode, gName)
    if (nextCode) {
      setCodigo(nextCode)
    }
  }

  const handleGrupoSelectName = (selectedGrupoName: string) => {
    const gObj = grupos.find((g) => g.grupo === selectedGrupoName)
    setGrupoName(selectedGrupoName)
    setSubgrupoName('') // Reseta o subgrupo ao trocar de grupo
    if (gObj) {
      setCodGrupo(gObj.cod_grupo)
      setCodChave(gObj.cod_chave || 3000)
      setChave(gObj.chave || 'CUSTOS VARIAVEIS')
      autoPrefillCode(gObj.cod_grupo, gObj.grupo)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setFieldErrors({})

    if (!codigo) {
      setFieldErrors({ codigo: 'O código do insumo é obrigatório.' })
      return
    }
    if (!item.trim()) {
      setFieldErrors({ item: 'O nome do insumo é obrigatório.' })
      return
    }

    setLoadingSubmitting(true)
    try {
      const payload = {
        cod_chave: Number(codChave) || 3000,
        chave: chave || 'CUSTOS VARIAVEIS',
        cod_grupo: Number(codGrupo) || 0,
        grupo: grupoName || 'Geral',
        subgrupo: subgrupoName.trim(),
        codigo: Number(codigo),
        item: item.trim(),
      }

      if (isCreating) {
        await createSKU(payload)
        toast({ title: 'Insumo criado com sucesso!' })
      } else if (sku) {
        await updateSKU(sku.id, payload)
        toast({ title: 'Insumo atualizado com sucesso!' })
      }

      onSuccess()
      onClose()
    } catch (err) {
      const errors = extractFieldErrors(err)
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors)
      } else {
        toast({
          title: 'Erro ao salvar insumo',
          description: 'Verifique se o código informado já está em uso.',
          variant: 'destructive',
        })
      }
    } finally {
      setLoadingSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!sku) return
    setIsDeleting(true)
    try {
      await deleteSKU(sku.id)
      toast({ title: 'Insumo excluído com sucesso!' })
      onSuccess()
      onClose()
    } catch (_) {
      toast({
        title: 'Erro ao excluir insumo',
        description: 'Não foi possível excluir o item selecionado.',
        variant: 'destructive',
      })
    } finally {
      setIsDeleting(false)
      setDeleteConfirmOpen(false)
    }
  }

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="w-full sm:max-w-md bg-white border-l border-[#a7c5c9] p-0 flex flex-col shadow-xl">
          {/* Sheet Header */}
          <SheetHeader className="p-6 border-b border-[#a7c5c9] bg-[#f6f1ea] flex flex-row items-center justify-between space-y-0">
            <div>
              <SheetTitle className="text-lg font-bold text-[#6a1228]">
                {isCreating ? 'Novo Insumo' : isEditing ? 'Editar Insumo' : 'Detalhes do Insumo'}
              </SheetTitle>
              <SheetDescription className="text-xs text-[#2e6073] mt-0.5">
                {isCreating
                  ? 'Preencha os dados do novo item de estoque'
                  : `Código ${sku?.codigo || ''}`}
              </SheetDescription>
            </div>
          </SheetHeader>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {!isEditing && sku ? (
              // READ ONLY VIEW
              <div className="space-y-5">
                <div className="p-4 rounded-xl bg-[#f6f1ea] border border-[#a7c5c9] space-y-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2e6073] block">
                      Nome do Item
                    </span>
                    <span className="text-base font-bold text-[#6a1228] mt-0.5 block leading-tight">
                      {sku.item}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#a7c5c9]">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2e6073] block">
                        Código
                      </span>
                      <span className="text-sm font-mono font-bold text-primary tabular-nums">
                        {sku.codigo}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2e6073] block">
                        CODGrupo
                      </span>
                      <span className="text-sm font-mono text-[#6a1228] tabular-nums">
                        {sku.cod_grupo}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between py-2 border-b border-[#a7c5c9]">
                    <span className="text-xs text-[#2e6073]">Grupo</span>
                    <span className="text-xs font-semibold text-[#6a1228]">{sku.grupo}</span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-[#a7c5c9]">
                    <span className="text-xs text-[#2e6073]">Subgrupo</span>
                    <span className="text-xs font-semibold text-[#6a1228]">
                      {sku.subgrupo || '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-[#a7c5c9]">
                    <span className="text-xs text-[#2e6073]">CODChave</span>
                    <span className="text-xs font-mono font-semibold text-[#6a1228]">
                      {sku.cod_chave}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-2 border-b border-[#a7c5c9]">
                    <span className="text-xs text-[#2e6073]">Chave</span>
                    <span className="text-xs font-semibold text-[#6a1228]">{sku.chave}</span>
                  </div>
                </div>
              </div>
            ) : (
              // EDIT / CREATE FORM
              <form id="sku-form" onSubmit={handleSave} className="space-y-4">
                {/* Grupo Combobox */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-[#2e6073]">
                    Grupo de Insumos *
                  </Label>
                  <Popover open={grupoComboboxOpen} onOpenChange={setGrupoComboboxOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={grupoComboboxOpen}
                        className="w-full justify-between bg-[#f6f1ea] border-[#a7c5c9] text-left font-normal"
                      >
                        <span className="truncate">
                          {grupoName ? grupoName : 'Selecione ou busque um grupo...'}
                        </span>
                        <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[320px] p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Buscar grupo..." className="h-9" />
                        <CommandList>
                          <CommandEmpty>Nenhum grupo encontrado.</CommandEmpty>
                          <CommandGroup className="max-h-60 overflow-y-auto">
                            {grupos.map((g) => (
                              <CommandItem
                                key={g.id}
                                value={g.grupo}
                                onSelect={() => {
                                  handleGrupoSelectName(g.grupo)
                                  setGrupoComboboxOpen(false)
                                }}
                                className="cursor-pointer"
                              >
                                <Check
                                  className={`mr-2 h-4 w-4 ${
                                    grupoName === g.grupo ? 'opacity-100' : 'opacity-0'
                                  }`}
                                />
                                {g.grupo}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Subgrupo Selector (Filtro cascata e desabilitado sem Grupo selecionado) */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase tracking-wider text-[#2e6073]">
                    Subgrupo
                  </Label>
                  <Select
                    value={subgrupoName}
                    onValueChange={setSubgrupoName}
                    disabled={!grupoName.trim()}
                  >
                    <SelectTrigger className="bg-[#f6f1ea] border-[#a7c5c9] disabled:opacity-50 disabled:cursor-not-allowed">
                      <SelectValue
                        placeholder={
                          !grupoName.trim()
                            ? 'Selecione um grupo primeiro'
                            : filteredSubgrupos.length === 0
                              ? 'Nenhum subgrupo disponível'
                              : 'Selecione um subgrupo'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      {filteredSubgrupos.map((sg) => (
                        <SelectItem key={sg.id} value={sg.nome}>
                          {sg.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Código */}
                <div className="space-y-1.5">
                  <Label
                    htmlFor="codigo"
                    className="text-xs font-semibold uppercase tracking-wider text-[#2e6073]"
                  >
                    Código do Item *
                  </Label>
                  <Input
                    id="codigo"
                    type="number"
                    required
                    readOnly
                    value={codigo}
                    className="bg-[#f6f1ea] border-[#a7c5c9] font-mono text-[#2e6073] cursor-not-allowed"
                    placeholder="Gerado automaticamente"
                  />
                  {fieldErrors.codigo && (
                    <p className="text-xs text-[#DC2626] font-medium flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {fieldErrors.codigo}
                    </p>
                  )}
                </div>

                {/* Item Name */}
                <div className="space-y-1.5">
                  <Label
                    htmlFor="item"
                    className="text-xs font-semibold uppercase tracking-wider text-[#2e6073]"
                  >
                    Nome do Item (Insumo) *
                  </Label>
                  <Input
                    id="item"
                    type="text"
                    required
                    value={item}
                    onChange={(e) => setItem(e.target.value)}
                    className="bg-[#f6f1ea] border-[#a7c5c9]"
                    placeholder="Ex: Queijo Muçarela Especial"
                  />
                  {fieldErrors.item && (
                    <p className="text-xs text-[#DC2626] font-medium flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" /> {fieldErrors.item}
                    </p>
                  )}
                </div>

                {/* Readonly Chave/CODChave indicators */}
                <div className="grid grid-cols-2 gap-3 pt-2 bg-[#f6f1ea] p-3 rounded-lg border border-[#a7c5c9]">
                  <div>
                    <span className="text-[10px] text-[#2e6073] uppercase block font-semibold">
                      CODChave
                    </span>
                    <span className="text-xs font-mono font-bold text-[#6a1228]">
                      {codChave || 3000}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#2e6073] uppercase block font-semibold">
                      Chave
                    </span>
                    <span className="text-xs font-semibold text-[#6a1228] truncate block">
                      {chave || 'CUSTOS VARIAVEIS'}
                    </span>
                  </div>
                </div>
              </form>
            )}
          </div>

          {/* Footer Actions */}
          <div className="p-4 border-t border-[#a7c5c9] bg-[#f6f1ea] flex items-center justify-between gap-3">
            {!isEditing && sku ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => setDeleteConfirmOpen(true)}
                  className="border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEE2E2]"
                >
                  <Trash2 className="w-4 h-4 mr-2" /> Excluir
                </Button>
                <Button
                  onClick={() => setIsEditing(true)}
                  className="bg-primary hover:bg-[#731e34] text-primary-foreground"
                >
                  <Edit2 className="w-4 h-4 mr-2" /> Editar
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (isCreating) onClose()
                    else setIsEditing(false)
                  }}
                  className="text-[#2e6073]"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  form="sku-form"
                  disabled={submitting}
                  className="bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Salvando…
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Save className="w-4 h-4" /> Salvar Insumo
                    </span>
                  )}
                </Button>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Delete confirmation dialog */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="bg-white border border-[#a7c5c9]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-[#6a1228]">
              Confirmar exclusão
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-[#2e6073]">
              Tem certeza que deseja excluir o insumo{' '}
              <strong className="text-[#6a1228]">{sku?.item}</strong> (código{' '}
              <span className="font-mono">{sku?.codigo}</span>)? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-[#a7c5c9] text-[#2e6073]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isDeleting}
              className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
            >
              {isDeleting ? 'Excluindo…' : 'Sim, Excluir Insumo'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
