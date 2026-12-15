import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Loader2,
  Link2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ArrowLeftRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import {
  salvarDepara,
  descreverConversao,
  type DeparaDecisaoDivergencia,
  type DeparaDirecao,
  type SalvarDeparaResult,
} from '@/services/depara'

/**
 * Fila de de-para — o INVERSO do CRUD de /de-para.
 *
 * A tela /de-para exige que você saiba o que digitar. Esta mostra o que está
 * CHEGANDO sem vínculo: todo item de NF-e sem sku, agrupado por fornecedor,
 * com sugestão automática. Vincular aqui cria o de-para e as próximas notas
 * daquele fornecedor já entram vinculadas.
 *
 * O aprendizado acontece NO VÍNCULO (decisão do Fábio, 12/12/2026): o aceite
 * vive fora do SIG hoje e não pode virar gargalo.
 *
 * v2.2 — A CONTA VISÍVEL.
 * O sistema não mostra mais só "fator 15": mostra "1 CX × 15 = 15 UN". E quando
 * a nota discorda do que já está cadastrado, ele NÃO escolhe sozinho — abre as
 * duas contas lado a lado e pergunta qual vale. Escolher em silêncio entre duas
 * fontes que discordam é como o erro entra no custo médio e ninguém percebe.
 *
 * v2.2.1 — DE-PARA ANTIGO SEM UNIDADE.
 * Registros criados antes da migration 0493 não têm `unidade_estoque`, e a
 * conta do cadastro saía como "12 ?" — era a "Unid não identificada". O
 * backend agora completa a unidade com a do SKU (que é o destino real da
 * conversão) e avisa na tela quando fez isso, para não parecer dado gravado.
 */

interface DeparaExistente {
  id: string
  fator: number
  direcao: string
  unidade_xml: string
  unidade_estoque: string
  /** Unidade de estoque veio do SKU (de-para antigo, sem o campo gravado). */
  unidade_inferida?: string
  fator_origem: string
}

interface ItemPendente {
  chave: string
  fornecedor: string
  fornecedor_nome: string
  codigo_xml: string
  descricao_xml: string
  ocorrencias: number
  valor_total: number
  qtd_total: number
  ultima_data: string
  unidades: string[]
  lancamento_exemplo: string
  sugestao_sku_id: string
  sugestao_sku_nome: string
  sugestao_confianca: string
  /** Fator que a NF-e declarou (qTrib/qCom). 0 = a nota não declarou. */
  fator_sugerido?: number
  direcao_sugerida?: string
  unidade_estoque?: string
  unidade_compra?: string
  quantidade_compra?: number
  quantidade_tributavel?: number
  depara_existente?: DeparaExistente | null
}

interface FornecedorResumo {
  fornecedor: string
  nome: string
  itens: number
  valor: number
}

interface SkuOpcao {
  id: string
  codigo: number
  item: string
}

interface DivergenciaAberta {
  item: ItemPendente
  skuId: string
  skuNome: string
  resposta: SalvarDeparaResult
}

const fmtBRL = (v: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

const fmtNum = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { maximumFractionDigits: 4 })

function confiancaLabel(c: string): { texto: string; classe: string } {
  if (c === 'codigo' || c === 'depara_codigo')
    return {
      texto: 'código do fornecedor',
      classe: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    }
  if (c === 'historico_codigo')
    return {
      texto: 'histórico do código',
      classe: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    }
  if (c === 'descricao_forte' || c === 'depara_descricao')
    return { texto: 'descrição', classe: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
  if (c === 'historico_descricao' || c === 'descricao_media')
    return { texto: 'descrição média', classe: 'bg-amber-50 text-amber-800 border-amber-200' }
  if (c === 'descricao_fraca')
    return { texto: 'descrição fraca', classe: 'bg-stone-100 text-stone-600 border-stone-200' }
  return { texto: 'sem sugestão', classe: 'bg-stone-100 text-stone-500 border-stone-200' }
}

export default function DeparaPendentes() {
  const [itens, setItens] = useState<ItemPendente[]>([])
  const [fornecedores, setFornecedores] = useState<FornecedorResumo[]>([])
  const [valorTotal, setValorTotal] = useState(0)
  const [totalItens, setTotalItens] = useState(0)
  const [loading, setLoading] = useState(true)
  const [fornecedorFiltro, setFornecedorFiltro] = useState('todos')
  const [salvando, setSalvando] = useState<Record<string, boolean>>({})
  const [vinculados, setVinculados] = useState<Record<string, boolean>>({})
  const [buscaSku, setBuscaSku] = useState<Record<string, string>>({})
  const [opcoesSku, setOpcoesSku] = useState<Record<string, SkuOpcao[]>>({})
  const [carregandoSku, setCarregandoSku] = useState<Record<string, boolean>>({})
  const [divergencia, setDivergencia] = useState<DivergenciaAberta | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const res = await pb.send('/backend/v1/depara/pendentes', {
        method: 'POST',
        body: { fornecedor: fornecedorFiltro === 'todos' ? '' : fornecedorFiltro, limite: 800 },
      })
      setItens(Array.isArray(res?.itens) ? res.itens : [])
      setFornecedores(Array.isArray(res?.fornecedores) ? res.fornecedores : [])
      setValorTotal(Number(res?.valor_total) || 0)
      setTotalItens(Number(res?.total_itens_distintos) || 0)
      setVinculados({})
    } catch (err) {
      console.error('[DeparaPendentes] erro ao carregar:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar a fila',
        description: 'Tente novamente em instantes.',
      })
    } finally {
      setLoading(false)
    }
  }, [fornecedorFiltro])

  useEffect(() => {
    carregar()
  }, [carregar])

  const buscarSkus = useCallback(async (chave: string, fornecedorId: string, termo: string) => {
    setCarregandoSku((p) => ({ ...p, [chave]: true }))
    try {
      const partes: string[] = ['(ativo = null || ativo = true)']
      if (fornecedorId) partes.push(`fornecedor ~ "${fornecedorId.replace(/"/g, '\\"')}"`)
      const t = termo.trim()
      if (t) {
        const esc = t.replace(/"/g, '\\"')
        const num = !isNaN(Number(esc))
        partes.push(num ? `(item ~ "${esc}" || codigo = ${Number(esc)})` : `item ~ "${esc}"`)
      }
      const res = await pb.collection('skus').getList<SkuOpcao>(1, 30, {
        filter: partes.join(' && '),
        sort: 'item',
        fields: 'id,codigo,item',
        requestKey: null,
      })
      setOpcoesSku((p) => ({ ...p, [chave]: res.items || [] }))
    } catch (err) {
      console.warn('[DeparaPendentes] erro ao buscar SKUs:', err)
    } finally {
      setCarregandoSku((p) => ({ ...p, [chave]: false }))
    }
  }, [])

  /** Monta o payload a partir do item + SKU escolhido. */
  const montarPayload = useCallback((item: ItemPendente, skuId: string) => {
    const fatorSugerido = Number(item.fator_sugerido) || 0
    const direcaoSugerida: DeparaDirecao =
      item.direcao_sugerida === 'dividir' ? 'dividir' : 'multiplicar'
    const unidadeXml = item.unidades && item.unidades.length > 0 ? item.unidades[0] : ''

    return {
      fornecedorId: item.fornecedor,
      skuId,
      codigo_xml: item.codigo_xml || '',
      descricao_xml: item.descricao_xml || '',
      unidade_xml: unidadeXml,
      unidade_estoque: item.unidade_estoque || '',
      // O fator só é enviado quando a NOTA o declarou (qTrib/qCom).
      // Enviar 1 "no chute" sobrescreveria uma conversão real no cadastro.
      ...(fatorSugerido > 0
        ? {
            fator_conversao: fatorSugerido,
            direcao: direcaoSugerida,
            fator_origem: 'nota' as const,
          }
        : {}),
      confianca: 'manual' as const,
      lancamento_ref: item.lancamento_exemplo || '',
    }
  }, [])

  const finalizarVinculo = useCallback((item: ItemPendente) => {
    setVinculados((p) => ({ ...p, [item.chave]: true }))
    toast({
      title: 'De-para salvo',
      description: `${item.descricao_xml.slice(
        0,
        60,
      )} — as próximas notas deste fornecedor entram resolvidas.`,
    })
  }, [])

  const vincular = useCallback(
    async (item: ItemPendente, skuId: string, decisao?: DeparaDecisaoDivergencia) => {
      if (!skuId) return
      setSalvando((p) => ({ ...p, [item.chave]: true }))
      try {
        const payload = montarPayload(item, skuId)
        const res = await salvarDepara({
          ...payload,
          ...(decisao ? { decisao_divergencia: decisao } : {}),
        })

        // A nota discorda do cadastro: NADA foi gravado. Mostra as duas contas
        // e pergunta. Não escolhemos pelo dono.
        if (res && res.requer_decisao) {
          const skuNome =
            opcoesSku[item.chave]?.find((s) => s.id === skuId)?.item ||
            item.sugestao_sku_nome ||
            'SKU'
          setDivergencia({ item, skuId, skuNome, resposta: res })
          return
        }

        if (res && res.decisao_divergencia === 'cadastro') {
          toast({
            title: 'Cadastro mantido',
            description: `A conversão cadastrada foi preservada. O valor da nota (${fmtNum(
              res.divergencia_anterior || 0,
            )}) ficou registrado para revisão.`,
          })
        } else if (res && res.divergencia_anterior != null) {
          toast({
            title: 'Conversão atualizada pela nota',
            description: `De ${fmtNum(res.divergencia_anterior)} para ${fmtNum(
              res.fator_conversao || 0,
            )}. Ficou registrado para conferência.`,
          })
        }

        finalizarVinculo(item)
      } catch (err) {
        console.error('[DeparaPendentes] erro ao salvar de-para:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível salvar o de-para',
          description: 'Verifique o vínculo e tente novamente.',
        })
      } finally {
        setSalvando((p) => ({ ...p, [item.chave]: false }))
      }
    },
    [opcoesSku, montarPayload, finalizarVinculo],
  )

  const decidirDivergencia = useCallback(
    async (decisao: DeparaDecisaoDivergencia) => {
      if (!divergencia) return
      const { item, skuId } = divergencia
      setDivergencia(null)
      await vincular(item, skuId, decisao)
    },
    [divergencia, vincular],
  )

  const comSugestao = useMemo(
    () => itens.filter((i) => Boolean(i.sugestao_sku_id) && !vinculados[i.chave]).length,
    [itens, vinculados],
  )
  const semSugestao = useMemo(
    () => itens.filter((i) => !i.sugestao_sku_id && !vinculados[i.chave]).length,
    [itens, vinculados],
  )

  return (
    <div className="container mx-auto py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Fila de de-para</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Itens de NF-e que chegaram sem vínculo com o catálogo. Vincular aqui faz as próximas
            notas do mesmo fornecedor entrarem já resolvidas.
          </p>
        </div>
        <Button variant="outline" onClick={carregar} disabled={loading} className="gap-2">
          <RefreshCw className={loading ? 'w-4 h-4 animate-spin' : 'w-4 h-4'} />
          Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Itens sem vínculo
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-stone-900">{totalItens}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Valor envolvido
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-stone-900">{fmtBRL(valorTotal)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Com sugestão
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">{comSugestao}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Sem sugestão
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-700">{semSugestao}</div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Select value={fornecedorFiltro} onValueChange={setFornecedorFiltro}>
          <SelectTrigger className="w-[280px]">
            <SelectValue placeholder="Fornecedor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os fornecedores</SelectItem>
            {fornecedores.map((f) => (
              <SelectItem key={f.fornecedor} value={f.fornecedor}>
                {f.nome} ({f.itens})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
          <Loader2 className="w-5 h-5 animate-spin" />
          Carregando a fila...
        </div>
      ) : itens.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
            <p className="font-medium text-stone-900">Nenhum item pendente</p>
            <p className="text-sm text-muted-foreground mt-1">
              Toda nota importada chegou com vínculo resolvido.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fornecedor</TableHead>
                  <TableHead>Item na nota</TableHead>
                  <TableHead className="text-right">Ocorr.</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Conversão</TableHead>
                  <TableHead>Sugestão</TableHead>
                  <TableHead className="w-[300px]">Vincular a</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itens.map((item) => {
                  const c = confiancaLabel(item.sugestao_confianca)
                  const feito = vinculados[item.chave]
                  const fatorNota = Number(item.fator_sugerido) || 0
                  const contaNota =
                    fatorNota > 0
                      ? descreverConversao({
                          fator: fatorNota,
                          direcao: item.direcao_sugerida === 'dividir' ? 'dividir' : 'multiplicar',
                          unidadeOrigem: item.unidade_compra,
                          unidadeDestino: item.unidade_estoque,
                          quantidadeOrigem: item.quantidade_compra,
                          quantidadeDestino: item.quantidade_tributavel,
                        })
                      : ''
                  const dep = item.depara_existente
                  const contaCadastro =
                    dep && dep.fator > 0
                      ? descreverConversao({
                          fator: dep.fator,
                          direcao: dep.direcao === 'dividir' ? 'dividir' : 'multiplicar',
                          unidadeOrigem: dep.unidade_xml || item.unidade_compra,
                          unidadeDestino: dep.unidade_estoque || item.unidade_estoque,
                        })
                      : ''

                  return (
                    <TableRow key={item.chave} className={feito ? 'opacity-50' : undefined}>
                      <TableCell className="text-xs">{item.fornecedor_nome}</TableCell>
                      <TableCell>
                        <div className="text-xs font-medium">{item.descricao_xml}</div>
                        {item.codigo_xml ? (
                          <div className="text-[11px] text-muted-foreground">
                            cód. {item.codigo_xml}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {item.ocorrencias}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {fmtBRL(item.valor_total)}
                      </TableCell>
                      <TableCell>
                        {contaNota ? (
                          <div className="space-y-1">
                            <Badge
                              variant="outline"
                              className="font-mono text-[11px] bg-sky-50 text-sky-800 border-sky-200"
                            >
                              nota: {contaNota}
                            </Badge>
                            {contaCadastro ? (
                              <div className="text-[11px] font-mono text-muted-foreground">
                                cadastro: {contaCadastro}
                              </div>
                            ) : null}
                            {dep && dep.unidade_inferida ? (
                              <div className="text-[10px] text-amber-700 leading-tight">
                                unidade do SKU — o cadastro antigo não gravava a unidade
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">sem dado</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {feito ? (
                          <Badge variant="outline" className="gap-1">
                            <CheckCircle2 className="w-3 h-3" /> vinculado
                          </Badge>
                        ) : item.sugestao_sku_id ? (
                          <div className="space-y-1">
                            <div className="text-xs">{item.sugestao_sku_nome}</div>
                            <Badge variant="outline" className={c.classe}>
                              {c.texto}
                            </Badge>
                          </div>
                        ) : (
                          <Badge variant="outline" className={c.classe}>
                            {c.texto}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Select
                            value=""
                            onValueChange={(v) => vincular(item, v)}
                            disabled={Boolean(salvando[item.chave]) || feito}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue
                                placeholder={
                                  item.sugestao_sku_nome
                                    ? `Aceitar: ${item.sugestao_sku_nome.slice(0, 26)}`
                                    : 'Escolher SKU'
                                }
                              />
                            </SelectTrigger>
                            <SelectContent>
                              {(opcoesSku[item.chave] || []).map((s) => (
                                <SelectItem key={s.id} value={s.id}>
                                  {s.item}
                                </SelectItem>
                              ))}
                              {(opcoesSku[item.chave] || []).length === 0 ? (
                                <div className="px-2 py-3 text-xs text-muted-foreground">
                                  Digite abaixo para buscar
                                </div>
                              ) : null}
                            </SelectContent>
                          </Select>
                          <div className="flex gap-1">
                            <Input
                              className="h-8 text-xs"
                              placeholder="buscar SKU..."
                              value={buscaSku[item.chave] || ''}
                              onChange={(e) =>
                                setBuscaSku((p) => ({ ...p, [item.chave]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  buscarSkus(
                                    item.chave,
                                    item.fornecedor,
                                    buscaSku[item.chave] || '',
                                  )
                                }
                              }}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2"
                              onClick={() =>
                                buscarSkus(item.chave, item.fornecedor, buscaSku[item.chave] || '')
                              }
                              disabled={Boolean(carregandoSku[item.chave])}
                            >
                              {carregandoSku[item.chave] ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </Button>
                          </div>
                          {item.sugestao_sku_id && !feito ? (
                            <Button
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={() => vincular(item, item.sugestao_sku_id)}
                              disabled={Boolean(salvando[item.chave])}
                            >
                              <Link2 className="w-3 h-3" />
                              Aceitar sugestão
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {itens.length > 0 && !loading ? (
        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          A conversão é sempre de quantidade, nunca de custo. Quando a nota discorda do cadastro, o
          sistema pergunta qual vale em vez de escolher sozinho.
        </p>
      ) : null}

      {/* DIVERGÊNCIA: as duas contas lado a lado, e a decisão é do dono. */}
      <Dialog
        open={Boolean(divergencia)}
        onOpenChange={(aberto) => {
          if (!aberto) setDivergencia(null)
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-amber-600" />
              Nota e cadastro discordam
            </DialogTitle>
            <DialogDescription>
              {divergencia ? `"${divergencia.item.descricao_xml}"` : ''} →{' '}
              {divergencia?.skuNome || ''}
              <br />
              Nenhum dos dois foi gravado ainda. Escolher em silêncio é como um custo médio errado
              entra sem ninguém perceber.
            </DialogDescription>
          </DialogHeader>

          {divergencia?.resposta ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
              <div className="rounded-lg border border-stone-200 p-3 space-y-1">
                <div className="text-xs font-medium text-muted-foreground">Cadastrado hoje</div>
                <div className="font-mono text-sm text-stone-900">
                  {descreverConversao({
                    fator: divergencia.resposta.cadastro_atual?.fator_conversao || 0,
                    direcao:
                      divergencia.resposta.cadastro_atual?.direcao === 'dividir'
                        ? 'dividir'
                        : 'multiplicar',
                    unidadeOrigem: divergencia.item.unidade_compra,
                    unidadeDestino:
                      divergencia.resposta.cadastro_atual?.unidade_estoque ||
                      divergencia.item.unidade_estoque,
                  }) || 'sem dado'}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  origem: {divergencia.resposta.cadastro_atual?.fator_origem || 'não registrada'}
                </div>
              </div>

              <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-3 space-y-1">
                <div className="text-xs font-medium text-muted-foreground">A nota diz</div>
                <div className="font-mono text-sm text-stone-900">
                  {descreverConversao({
                    fator: divergencia.resposta.nota_atual?.fator_conversao || 0,
                    direcao:
                      divergencia.resposta.nota_atual?.direcao === 'dividir'
                        ? 'dividir'
                        : 'multiplicar',
                    unidadeOrigem:
                      divergencia.resposta.nota_atual?.unidade_xml ||
                      divergencia.item.unidade_compra,
                    unidadeDestino:
                      divergencia.resposta.nota_atual?.unidade_estoque ||
                      divergencia.item.unidade_estoque,
                  }) || 'sem dado'}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  declarado pela própria NF-e (uTrib/qTrib)
                </div>
              </div>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => decidirDivergencia('cadastro')}>
              Manter o cadastro
            </Button>
            <Button onClick={() => decidirDivergencia('nota')}>Usar o valor da nota</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
