import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Loader2, Plus, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { toast } from '@/components/ui/use-toast'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'

/**
 * PARÂMETROS DE REPOSIÇÃO por filial (Lista de Compras, fase 1 — 14/12/2026).
 *
 * Um registro por (item, filial) em `parametros_reposicao`: Mínimo, Dia (consumo diário
 * já com a margem), Econômica (lote mínimo que vale comprar), dias de cobertura e o
 * fornecedor da filial. Tudo na UNIDADE DE CONTAGEM do item. Parâmetro não se apaga:
 * sai de uso com "ativo" desligado. Editar: Admin e Gestor (regra da coleção).
 */

interface Linha {
  id: string
  itemId: string
  nome: string
  codigo: string
  unidade: string
  estoque_minimo: string
  consumo_dia: string
  lote_economico: string
  dias_cobertura: string
  tolerancia_lote: string
  grupo_compra: string
  fornecedor: string
  ativo: boolean
  sujo: boolean
}

interface Opcao {
  id: string
  nome: string
  codigo?: string
}

function txt(n: unknown): string {
  const v = Number(n)
  return Number.isFinite(v) && v !== 0 ? String(v).replace('.', ',') : ''
}

function numero(s: string): number {
  const v = Number(String(s || '').replace(',', '.'))
  return Number.isFinite(v) ? v : 0
}

function semAcento(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function Busca({
  opcoes,
  valor,
  onEscolher,
  placeholder,
  largura = 'w-[220px]',
  disabled,
}: {
  opcoes: Opcao[]
  valor: string
  onEscolher: (id: string) => void
  placeholder: string
  largura?: string
  disabled?: boolean
}) {
  const [aberto, setAberto] = useState(false)
  const [q, setQ] = useState('')
  const atual = opcoes.find((o) => o.id === valor)
  const filtradas = useMemo(() => {
    const t = semAcento(q)
    if (!t) return opcoes.slice(0, 200)
    return opcoes.filter((o) => semAcento(`${o.codigo || ''} ${o.nome}`).includes(t)).slice(0, 200)
  }, [opcoes, q])
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          disabled={disabled}
          className={cn('justify-between px-2 font-normal', largura)}
        >
          <span className="truncate text-xs">
            {atual ? atual.nome : <span className="text-muted-foreground">{placeholder}</span>}
          </span>
          <ChevronsUpDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar..." value={q} onValueChange={setQ} autoFocus />
          <CommandList className="max-h-[300px] overflow-y-auto">
            {filtradas.length === 0 ? (
              <CommandEmpty className="py-4 text-center text-xs">Nada encontrado.</CommandEmpty>
            ) : (
              <CommandGroup>
                {filtradas.map((o) => (
                  <CommandItem
                    key={o.id}
                    value={o.id}
                    onSelect={() => {
                      onEscolher(o.id)
                      setAberto(false)
                      setQ('')
                    }}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="truncate">
                      {o.codigo ? (
                        <span className="text-muted-foreground">{o.codigo} · </span>
                      ) : null}
                      {o.nome}
                    </span>
                    <Check
                      className={cn('h-3.5 w-3.5', o.id === valor ? 'opacity-100' : 'opacity-0')}
                    />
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

export function ParametrosReposicao({
  filialId,
  podeEditar,
}: {
  filialId: string
  podeEditar: boolean
}) {
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [carregando, setCarregando] = useState(false)
  const [salvando, setSalvando] = useState<string>('')
  const [skus, setSkus] = useState<(Opcao & { unidade: string })[]>([])
  const [fornecedores, setFornecedores] = useState<Opcao[]>([])
  const [novoItem, setNovoItem] = useState('')

  useEffect(() => {
    pb.collection('skus')
      .getFullList({
        filter: 'ativo = true && conta_estoque = true',
        sort: 'item',
        fields: 'id,item,codigo,unidade_contagem,unidade_consumo',
        requestKey: null,
      })
      .then((l) =>
        setSkus(
          l.map((s: Record<string, unknown>) => ({
            id: String(s.id),
            nome: String(s.item || ''),
            codigo: String(s.codigo || ''),
            unidade: String(s.unidade_contagem || s.unidade_consumo || ''),
          })),
        ),
      )
      .catch(() => setSkus([]))
    pb.collection('fornecedores')
      .getFullList({
        filter: 'isFornecedor = true',
        sort: 'nome',
        fields: 'id,nome',
        requestKey: null,
      })
      .then((l) =>
        setFornecedores(
          l.map((f: Record<string, unknown>) => ({ id: String(f.id), nome: String(f.nome || '') })),
        ),
      )
      .catch(() => setFornecedores([]))
  }, [])

  const carregar = useCallback(async () => {
    if (!filialId) {
      setLinhas([])
      return
    }
    setCarregando(true)
    try {
      const l = await pb.collection('parametros_reposicao').getFullList({
        filter: `filial = "${filialId}" && item_tipo = "sku"`,
        expand: 'item_sku',
        requestKey: null,
      })
      const mapa = l.map((p: Record<string, unknown>) => {
        const sku = ((p.expand as Record<string, unknown> | undefined)?.item_sku || {}) as Record<
          string,
          unknown
        >
        return {
          id: String(p.id),
          itemId: String(p.item_sku || ''),
          nome: String(sku.item || ''),
          codigo: String(sku.codigo || ''),
          unidade: String(sku.unidade_contagem || sku.unidade_consumo || ''),
          estoque_minimo: txt(p.estoque_minimo),
          consumo_dia: txt(p.consumo_dia),
          lote_economico: txt(p.lote_economico),
          dias_cobertura: txt(p.dias_cobertura) || '6',
          tolerancia_lote: txt(p.tolerancia_lote) || '0,1',
          grupo_compra: String(p.grupo_compra || ''),
          fornecedor: String(p.fornecedor || ''),
          ativo: p.ativo === true,
          sujo: false,
        }
      })
      mapa.sort((a, b) => a.nome.localeCompare(b.nome))
      setLinhas(mapa)
    } catch (err) {
      toast({ title: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setCarregando(false)
    }
  }, [filialId])

  useEffect(() => {
    carregar()
  }, [carregar])

  const mudar = (id: string, campo: keyof Linha, valor: string | boolean) => {
    setLinhas((prev) =>
      prev.map((l) => (l.id === id ? ({ ...l, [campo]: valor, sujo: true } as Linha) : l)),
    )
  }

  const salvar = async (l: Linha) => {
    setSalvando(l.id)
    try {
      await pb.collection('parametros_reposicao').update(l.id, {
        estoque_minimo: numero(l.estoque_minimo),
        consumo_dia: numero(l.consumo_dia),
        lote_economico: numero(l.lote_economico),
        dias_cobertura: numero(l.dias_cobertura) || 6,
        tolerancia_lote: numero(l.tolerancia_lote) || 0.1,
        grupo_compra: l.grupo_compra.trim(),
        fornecedor: l.fornecedor || '',
        ativo: l.ativo,
      })
      setLinhas((prev) => prev.map((x) => (x.id === l.id ? { ...x, sujo: false } : x)))
      toast({ title: `${l.nome}: parâmetros salvos.` })
    } catch (err) {
      toast({ title: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setSalvando('')
    }
  }

  const adicionar = async () => {
    if (!novoItem) return
    if (linhas.some((l) => l.itemId === novoItem)) {
      toast({ title: 'Este item já tem parâmetro nesta filial.', variant: 'destructive' })
      return
    }
    setSalvando('novo')
    try {
      await pb.collection('parametros_reposicao').create({
        item_tipo: 'sku',
        item_sku: novoItem,
        filial: filialId,
        dias_cobertura: 6,
        ativo: true,
        origem: 'manual (tela Lista de Compras)',
      })
      setNovoItem('')
      await carregar()
    } catch (err) {
      toast({ title: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setSalvando('')
    }
  }

  const disponiveis = useMemo(
    () => skus.filter((s) => !linhas.some((l) => l.itemId === s.id)),
    [skus, linhas],
  )

  if (!filialId) {
    return <p className="text-xs text-muted-foreground">Escolha a filial.</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {podeEditar ? (
        <div className="flex flex-wrap items-end gap-2">
          <Busca
            opcoes={disponiveis}
            valor={novoItem}
            onEscolher={setNovoItem}
            placeholder="Adicionar insumo..."
            largura="w-[300px]"
          />
          <Button variant="outline" onClick={adicionar} disabled={!novoItem || salvando === 'novo'}>
            {salvando === 'novo' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Adicionar
          </Button>
          <span className="text-[11px] text-muted-foreground">
            Valores na unidade de contagem do item. Parâmetro não se apaga: desligue "Ativo".
          </span>
        </div>
      ) : null}

      {carregando ? (
        <div className="flex justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : linhas.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          Nenhum parâmetro nesta filial ainda.
        </p>
      ) : (
        <div className="max-h-[62vh] overflow-auto rounded-md border">
          <Table className="table-fixed w-full">
            <TableHeader className="sticky top-0 z-10">
              <TableRow>
                <TableHead className="w-[20%]">Item</TableHead>
                <TableHead className="w-[6%]">Unid</TableHead>
                <TableHead className="w-[8%] text-right">Mínimo</TableHead>
                <TableHead className="w-[8%] text-right">Dia</TableHead>
                <TableHead className="w-[8%] text-right">Econômica</TableHead>
                <TableHead className="w-[6%] text-right">Dias</TableHead>
                <TableHead
                  className="w-[6%] text-right"
                  title="Tolerância: abaixo de tol × Econômica não se compra"
                >
                  Tol.
                </TableHead>
                <TableHead className="w-[13%]">Grupo de compra</TableHead>
                <TableHead className="w-[13%]">Fornecedor</TableHead>
                <TableHead className="w-[6%]">Ativo</TableHead>
                <TableHead className="w-[6%]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((l) => (
                <TableRow key={l.id} className={cn(!l.ativo && 'opacity-50')}>
                  <TableCell className="truncate" title={`${l.codigo} · ${l.nome}`}>
                    {l.nome}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{l.unidade}</TableCell>
                  {(
                    [
                      'estoque_minimo',
                      'consumo_dia',
                      'lote_economico',
                      'dias_cobertura',
                      'tolerancia_lote',
                    ] as const
                  ).map((c) => (
                    <TableCell key={c}>
                      <Input
                        inputMode="decimal"
                        value={l[c]}
                        disabled={!podeEditar}
                        onChange={(e) => mudar(l.id, c, e.target.value.replace(/[^0-9.,]/g, ''))}
                        className="h-8 text-right text-xs"
                      />
                    </TableCell>
                  ))}
                  <TableCell>
                    <Input
                      value={l.grupo_compra}
                      disabled={!podeEditar}
                      onChange={(e) => mudar(l.id, 'grupo_compra', e.target.value)}
                      className="h-8 text-xs"
                      placeholder="ex.: Atacadistas"
                    />
                  </TableCell>
                  <TableCell>
                    <Busca
                      opcoes={fornecedores}
                      valor={l.fornecedor}
                      onEscolher={(id) => mudar(l.id, 'fornecedor', id)}
                      placeholder="do cadastro do item"
                      largura="w-full"
                      disabled={!podeEditar}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={l.ativo}
                      disabled={!podeEditar}
                      onCheckedChange={(v) => mudar(l.id, 'ativo', v)}
                    />
                  </TableCell>
                  <TableCell>
                    {podeEditar && l.sujo ? (
                      <Button
                        size="sm"
                        onClick={() => salvar(l)}
                        disabled={salvando === l.id}
                        className="bg-foreground text-background hover:bg-foreground"
                      >
                        {salvando === l.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
