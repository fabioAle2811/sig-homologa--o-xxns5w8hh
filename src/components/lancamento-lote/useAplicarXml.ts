// useAplicarXml — importação de XML/NF-e no lançamento em lote (preenche cabeçalho e
// grade a partir do resultado do parser). Onda 3c-1, 18/12/2026: extraído de
// src/components/LancamentoLote.tsx SEM mudança de comportamento — o corpo é o do
// useCallback `applyXmlData` original, com as MESMAS dependências; o estado continua no
// LancamentoLote e chega por parâmetro.
import type { ComboboxOption, GridLine, HeaderState } from './tipos'
import {
  calcularPesoConvertido,
  calculateValorKg,
  createEmptyGridLine,
  daysBetween,
  formatCurrency,
  formatWeightBR,
  isoToBRDate,
  isoToBRDateShort,
  matchFilialByMaskedCnpj,
} from './utilitarios'
import { toast } from '@/hooks/use-toast'
import { favorecidoFilialCache } from '@/lib/favorecido-cache'
import pb from '@/lib/pocketbase/client'
import type { FormaPgto } from '@/types/cadastros'
import type { LancamentoFiliais } from '@/types/lancamentos'
import React from 'react'
import { useCallback } from 'react'

async function fetchLastFilialByFavorecido(favorecidoId: string): Promise<string | null> {
  if (!favorecidoId) return null
  if (favorecidoFilialCache.has(favorecidoId)) {
    return favorecidoFilialCache.get(favorecidoId) ?? null
  }
  try {
    const res = await pb.collection('lancamentos').getList(1, 1, {
      filter: `favorecido = "${favorecidoId}" && filial != ""`,
      sort: '-created',
      requestKey: null,
    })
    const filial = res.items[0]?.filial ? String(res.items[0].filial).trim() : null
    favorecidoFilialCache.set(favorecidoId, filial)
    return filial
  } catch {
    return null
  }
}

/**
 * Regra 4: Fallback de filial por histórico buscando termos do favorecido na descrição de lançamentos.
 * Deriva os termos do favorecido resolvido (nome e/ou razao_social, primeiros tokens significativos >= 4 letras).
 * Executa UMA consulta em lancamentos com filtro OR (~), sort -created, pegando o primeiro com filial preenchida.
 */
async function fetchLastFilialByFavorecidoDescricao(
  favorecidoRecord: { nome?: string; razao_social?: string } | null,
): Promise<string | null> {
  if (!favorecidoRecord) return null
  const stopwords = new Set([
    'LTDA',
    'EIRELI',
    'S.A.',
    'S/A',
    'SA',
    'ME',
    'EPP',
    'DISTRIBUICAO',
    'DISTRIBUIDORA',
    'SERVICOS',
    'COMERCIO',
    'BRASIL',
    'METROPOLITANA',
    'PAULO',
    'SAO',
    'CIA',
    'COMPANHIA',
  ])

  const rawFull = `${favorecidoRecord.nome || ''} ${favorecidoRecord.razao_social || ''}`
  const tokens = rawFull
    .split(/[^A-Za-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !stopwords.has(t.toUpperCase()))

  // Pega os primeiros tokens únicos significativos (máximo 3 para não estourar filtro)
  const uniqueTokens: string[] = []
  for (const t of tokens) {
    const tNorm = t.toLowerCase()
    if (!uniqueTokens.some((u) => u.toLowerCase() === tNorm)) {
      uniqueTokens.push(t)
    }
    if (uniqueTokens.length >= 3) break
  }

  if (uniqueTokens.length === 0) return null

  const orFilters = uniqueTokens.map((t) => `descricao ~ "${t.replace(/"/g, '\\"')}"`).join(' || ')
  const finalFilter = `filial != "" && (${orFilters})`

  try {
    const res = await pb.collection('lancamentos').getList(1, 1, {
      filter: finalFilter,
      sort: '-created',
      requestKey: null,
    })
    return res.items[0]?.filial ? String(res.items[0].filial).trim() : null
  } catch (err) {
    console.warn('[LancamentoLote] Erro ao buscar filial por termos na descrição:', err)
    return null
  }
}

// XML NFe Response Type
export interface NFeImportResult {
  tipoDocumento?: 'nfe' | 'consumo' | 'fgts' | string
  tipoConsumo?: 'telefonia' | 'internet' | 'energia' | 'agua' | 'outro' | string
  origemCache?: string
  hash_documento?: string
  chave_acesso: string
  numero_nf: string
  serie: string
  data_emissao: string
  natureza_operacao: string
  emitente_cnpj: string
  emitente_nome: string
  fornecedor_id?: string
  destinatario_cnpj: string
  destinatario_nome: string
  codigo_barras?: string | null
  texto_extraido?: string | null
  plano_contas_sugerido_id?: string | null
  plano_contas_sugerido_codigo?: number | string | null
  itens: Array<{
    numero_item: number
    codigo_produto: string
    descricao: string
    descricao_xml?: string
    ncm: string
    quantidade: number
    unidade: string
    valor_unitario: number
    valor_total: number
  }>
  valor_total_nf: number
  vencimento: string | null
  parcelas?: Array<{
    numero: string
    vencimento: string
    valor: number
  }>
  pagamento_codigo: string | null
  pagamento_nome_sugerido: string | null
  pagamento_valor: number | null
  informacoes_complementares: string | null
}
export interface DeparaResolveItemResult {
  codigo_produto: string
  descricao: string
  matched: boolean
  skuId: string | null
  skuLabel: string | null
  fator_conversao: number
  confianca: 'auto' | 'manual' | null
  conta?: string | null
  conta_resolvida?: string | null
}

export interface DeparaResolveResponse {
  results: DeparaResolveItemResult[]
}

// Mapeamento fixo de Favorecido para guias tributárias (das, dare, darf, inss, iss)
export const TAX_GUIDE_FAVORECIDO_MAP: Record<string, string> = {
  das: 'RECEITA FEDERAL',
  dare: 'SECRETARIA DA FAZENDA SP',
  darf: 'DARF',
  inss: 'INSS',
  iss: 'ISS',
}

export interface UseAplicarXmlParams {
  dialogScrollContainerRef: React.RefObject<HTMLDivElement>
  editFetchCancelledRef: React.RefObject<boolean>
  formasPgto: FormaPgto[]
  formasPgtoError: boolean
  header: HeaderState
  importedEnvelopeRef: React.RefObject<NFeImportResult>
  planoContasMap: Map<
    string,
    {
      nome: string
      codigo: number
      unidade_padrao?: string
      unidade_padrao_sigla?: string
      unidade_padrao_nome?: string
      secao?: string
      origem_tipo?: string
      origem_id?: string
      habilita_recorrencia: boolean
      habilita_lancamentos?: boolean
      apura_custo_medio?: boolean
      comportamento_item?: string
    }
  >
  planoContasOptions: ComboboxOption[]
  rawContasPagamento: {
    id: string
    nome: string
    tipo: string
    dia_vencimento?: number
    dia_fechamento?: number
    filiais?: string[]
  }[]
  rawFiliais: { id: string; nome: string; conta_padrao?: string; cor_identificacao?: string }[]
  setChaveAcessoLote: React.Dispatch<React.SetStateAction<string>>
  setExtraContaPagamentoOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setExtraFavorecidoOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setHeader: React.Dispatch<React.SetStateAction<HeaderState>>
  setInformacoesComplementaresLote: React.Dispatch<React.SetStateAction<string>>
  setIsBottomFiscalExpanded: React.Dispatch<React.SetStateAction<boolean>>
  setIsTopFiscalExpanded: React.Dispatch<React.SetStateAction<boolean>>
  setLines: React.Dispatch<React.SetStateAction<GridLine[]>>
  setXmlInformacoesComplementares: React.Dispatch<React.SetStateAction<string>>
  unidadesMedidaOptions: ComboboxOption[]
  userInteractedFilialRef: React.RefObject<boolean>
}

export function useAplicarXml({
  dialogScrollContainerRef,
  editFetchCancelledRef,
  formasPgto,
  formasPgtoError,
  header,
  importedEnvelopeRef,
  planoContasMap,
  planoContasOptions,
  rawContasPagamento,
  rawFiliais,
  setChaveAcessoLote,
  setExtraContaPagamentoOption,
  setExtraFavorecidoOption,
  setHeader,
  setInformacoesComplementaresLote,
  setIsBottomFiscalExpanded,
  setIsTopFiscalExpanded,
  setLines,
  setXmlInformacoesComplementares,
  unidadesMedidaOptions,
  userInteractedFilialRef,
}: UseAplicarXmlParams) {
  return useCallback(
    async (parsed: NFeImportResult) => {
      // CHANGE 2: Invalidar qualquer fetchEditLote em voo para que não sobrescreva a importação de XML
      editFetchCancelledRef.current = true
      // DEBUG LOG
      console.log('[LancamentoLote] applyXmlData received:', {
        parsedCodigoBarras: (parsed as any)?.codigo_barras,
        tipoDocumento: (parsed as any)?.tipo_documento,
      })
      importedEnvelopeRef.current = parsed
      try {
        console.log('[xml-import] applyXmlData called with:', JSON.stringify(parsed, null, 2))
        console.log(
          '[xml-import] itens count:',
          parsed.itens ? parsed.itens.length : 'undefined or null',
        )

        const tipoDoc = String(parsed.tipoDocumento || '').toLowerCase()
        const isTaxGuide = Boolean(TAX_GUIDE_FAVORECIDO_MAP[tipoDoc])

        // 1. Filial por CNPJ: se tipoDocumento for das/darf/inss/iss, casar emitente_cnpj; demais destinatario_cnpj
        let resolvedFilial: LancamentoFiliais | '' = ''
        let resolvedFilialId = ''
        let resolvedFilialRecord: any = null
        let filiaisAtivasList: any[] = []
        try {
          filiaisAtivasList = await pb.collection('filiais').getFullList({
            filter: 'ativa = true',
            requestKey: null,
          })
        } catch (_) {
          console.warn(
            '[xml-import] Failed to fetch active branches, falling back to rawFiliais state',
            _,
          )
          filiaisAtivasList = Array.isArray(rawFiliais) ? rawFiliais : []
        }

        const cnpjFilialTarget = isTaxGuide
          ? parsed.emitente_cnpj || ''
          : parsed.destinatario_cnpj || ''
        const cnpjFilialClean = cnpjFilialTarget.replace(/\D/g, '')

        // 1.1 Match exato por CNPJ completo (14 dígitos)
        if (cnpjFilialClean && cnpjFilialClean.length === 14) {
          const matchedFilial = filiaisAtivasList.find((f) => {
            const fCnpj = String(f.cnpj || '').replace(/\D/g, '')
            return fCnpj && fCnpj === cnpjFilialClean
          })
          if (matchedFilial && matchedFilial.nome) {
            resolvedFilial = String(matchedFilial.nome) as LancamentoFiliais
            resolvedFilialId = matchedFilial.id
            resolvedFilialRecord = matchedFilial
          }
        }

        // 1.2 Regra 1: CNPJ Mascarado (se destinatario_cnpj contiver '*' ou tiver < 14 dígitos)
        if (!resolvedFilial && cnpjFilialTarget) {
          const matchedMasked = matchFilialByMaskedCnpj(cnpjFilialTarget, filiaisAtivasList)
          if (matchedMasked && matchedMasked.nome) {
            resolvedFilial = String(matchedMasked.nome) as LancamentoFiliais
            resolvedFilialId = matchedMasked.id
            resolvedFilialRecord = matchedMasked
          }
        }

        // 1.3 (removida 15/12/2026): casar filial pelo NOME do destinatário é proibido
        // (Hades: filial sempre pelo id). Sem CNPJ que case, a filial fica vazia e o
        // usuário escolhe no cabeçalho.
        // 2. Favorecido: se tipoDocumento for das/darf/inss/iss, consultar memória aprendida ou mapa fixo
        let resolvedFavorecidoId = ''
        const emitCnpjClean = (parsed.emitente_cnpj || '').replace(/\D/g, '')
        const isNfe = tipoDoc === 'nfe' || (!tipoDoc && Boolean(parsed.chave_acesso))
        const isConsumo = tipoDoc === 'consumo'
        const isFgts = tipoDoc === 'fgts'
        const isSingleLineDoc = !isNfe

        if (isTaxGuide) {
          let memoryFavorecidoId = ''
          let memoryFavorecidoNome = ''
          const memoryOriginKey =
            tipoDoc === 'iss' ? cnpjFilialClean || resolvedFilialId || '' : emitCnpjClean || ''

          if (memoryOriginKey) {
            try {
              const learned = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
                filter: `tipo_documento = "${tipoDoc}" && chave_origem = "${memoryOriginKey}"`,
                sort: '-uso_count,-updated',
                requestKey: null,
              })
              if (learned.items.length > 0) {
                const item = learned.items[0]
                memoryFavorecidoNome = String(item.favorecido || '').trim()
                memoryFavorecidoId = String(item.favorecido_id || item.favorecido || '').trim()
              }
            } catch (_) {
              // Fallback silencioso para mapa fixo
            }
          }

          let targetFavorecidoNome = ''
          let targetFavorecidoId = ''

          if (memoryFavorecidoNome || memoryFavorecidoId) {
            targetFavorecidoNome = memoryFavorecidoNome
            targetFavorecidoId = memoryFavorecidoId
          } else {
            // Mapa fixo por tipo de guia tributária (Item 1)
            // - dare: "SECRETARIA DA FAZENDA SP" (id 851taygabevaxvp)
            // - das / inss: "RECEITA FEDERAL" (id 70evg73hrzlwu79)
            // - darf: se emissor contendo FAZENDA ou CNPJ da Fazenda SP (46.377.222/0001-29) -> "SECRETARIA DA FAZENDA SP" (id 851taygabevaxvp); senão -> "RECEITA FEDERAL"
            // - iss: pela filial destinatária -> Santo Disco (CNPJ 23.875.111/0001-47) -> "PREFEITURA SAO BERNARDO DO CAMPO" (id k401r4ppvx3355w); Spazio (26.894.096/0001-72) -> "SANTO ANDRE GABINETE DO PREFEITO" (id pdexgx8elfo3zvx)
            if (tipoDoc === 'dare') {
              targetFavorecidoNome = 'SECRETARIA DA FAZENDA SP'
              targetFavorecidoId = '851taygabevaxvp'
            } else if (tipoDoc === 'das' || tipoDoc === 'inss') {
              targetFavorecidoNome = 'RECEITA FEDERAL'
              targetFavorecidoId = '70evg73hrzlwu79'
            } else if (tipoDoc === 'darf') {
              const emissorUpper = String(
                parsed.emitente_nome || parsed.natureza_operacao || '',
              ).toUpperCase()
              const itensDescUpper = Array.isArray(parsed.itens)
                ? parsed.itens
                    .map((it) => it.descricao || '')
                    .join(' ')
                    .toUpperCase()
                : ''
              const textContentUpper = (
                String(parsed.texto_extraido || '') +
                ' ' +
                String(parsed.natureza_operacao || '') +
                ' ' +
                String(parsed.informacoes_complementares || '') +
                ' ' +
                itensDescUpper
              ).toUpperCase()

              const isPlanoContaIcms =
                parsed.plano_contas_sugerido_id === 'qqspjislyfm1b0b' ||
                String(parsed.plano_contas_sugerido_codigo || '') === '4700001'

              const isDareOrIcmsText =
                textContentUpper.includes('DARE') ||
                textContentUpper.includes('ICMS') ||
                isPlanoContaIcms
              const isFazendaSP =
                emitCnpjClean === '46377222000129' ||
                emissorUpper.includes('FAZENDA') ||
                isDareOrIcmsText

              if (isFazendaSP) {
                targetFavorecidoNome = 'SECRETARIA DA FAZENDA SP'
                targetFavorecidoId = '851taygabevaxvp'
              } else {
                targetFavorecidoNome = 'RECEITA FEDERAL'
                targetFavorecidoId = '70evg73hrzlwu79'
              }
            } else if (tipoDoc === 'iss') {
              // ISS pela filial destinatária: Santo Disco (23.875.111/0001-47) -> PREFEITURA SAO BERNARDO DO CAMPO
              // Spazio (26.894.096/0001-72) -> SANTO ANDRE GABINETE DO PREFEITO
              const filialTargetClean = cnpjFilialClean
              const filialNomeNorm = String(resolvedFilial || '').toLowerCase()
              if (filialTargetClean === '26894096000172' || filialNomeNorm.includes('spazio')) {
                targetFavorecidoNome = 'SANTO ANDRE GABINETE DO PREFEITO'
                targetFavorecidoId = 'pdexgx8elfo3zvx'
              } else {
                targetFavorecidoNome = 'PREFEITURA SAO BERNARDO DO CAMPO'
                targetFavorecidoId = 'k401r4ppvx3355w'
              }
            } else {
              targetFavorecidoNome = 'RECEITA FEDERAL'
              targetFavorecidoId = '70evg73hrzlwu79'
            }
          }

          // Casar com registro real de fornecedores na base se targetFavorecidoId não for um id válido
          let matchedSupplier: { id: string; nome: string; cnpj?: string } | null = null
          try {
            if (targetFavorecidoId) {
              const directSupp = await pb
                .collection('fornecedores')
                .getOne(targetFavorecidoId, { requestKey: null })
              if (directSupp) {
                matchedSupplier = {
                  id: directSupp.id,
                  nome: directSupp.nome || targetFavorecidoNome,
                  cnpj: directSupp.cnpj,
                }
              }
            }
          } catch {
            /* intentionally ignored */
          }

          if (!matchedSupplier && targetFavorecidoNome) {
            try {
              const searchSupp = await pb.collection('fornecedores').getList(1, 1, {
                filter: `nome = "${targetFavorecidoNome}" || razao_social = "${targetFavorecidoNome}"`,
                requestKey: null,
              })
              if (searchSupp.items.length > 0) {
                matchedSupplier = {
                  id: searchSupp.items[0].id,
                  nome: searchSupp.items[0].nome || targetFavorecidoNome,
                  cnpj: searchSupp.items[0].cnpj,
                }
              }
            } catch {
              /* intentionally ignored */
            }
          }

          const effectiveId = matchedSupplier?.id || targetFavorecidoId || targetFavorecidoNome
          const effectiveLabel = matchedSupplier?.nome || targetFavorecidoNome
          resolvedFavorecidoId = effectiveId

          setExtraFavorecidoOption({
            value: effectiveId,
            label: effectiveLabel,
            sublabel: matchedSupplier?.cnpj || undefined,
            searchText: `${effectiveLabel} ${matchedSupplier?.cnpj || ''}`.trim(),
          })
        } else if (emitCnpjClean) {
          try {
            const fornecedoresList = await pb.collection('fornecedores').getFullList({
              filter: 'ativo = true',
              sort: 'nome',
              fields: 'id,nome,cnpj',
              requestKey: null,
            })
            const matches = fornecedoresList.filter((f) => {
              const fCnpjClean = String(f.cnpj || '').replace(/\D/g, '')
              return fCnpjClean && fCnpjClean === emitCnpjClean
            })

            if (isSingleLineDoc) {
              // Regra de resolução de Favorecido para documentos não-NFe (consumo, FGTS, boletos, etc.):
              // quando exatamente um registro bater, preenche automaticamente;
              // quando zero ou mais de um match, deixa vazio para seleção manual sem auto-criar
              if (matches.length === 1) {
                const favRecord = matches[0]
                resolvedFavorecidoId = favRecord.id
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                setExtraFavorecidoOption({
                  value: favRecord.id,
                  label: fNome,
                  sublabel: fCnpj || undefined,
                  searchText: `${fNome} ${fCnpj}`.trim(),
                })
              }
            } else {
              // Fluxo padrão NF-e / XML
              if (matches.length > 0) {
                const favRecord = matches[0]
                resolvedFavorecidoId = favRecord.id
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                setExtraFavorecidoOption({
                  value: favRecord.id,
                  label: fNome,
                  sublabel: fCnpj || undefined,
                  searchText: `${fNome} ${fCnpj}`.trim(),
                })
              }
            }
          } catch (_) {
            // Fallback silencioso
          }
        }
        // Capturar fornecedorId para integração de-para (Mudança 1)
        const fornecedorId: string | null = resolvedFavorecidoId || parsed.fornecedor_id || null
        if (!resolvedFavorecidoId) {
          console.warn('[xml-import] Favorecido não encontrado para CNPJ:', parsed.emitente_cnpj)
          toast({
            title: 'Fornecedor',
            description: isSingleLineDoc
              ? 'Favorecido não encontrado ou ambíguo. Selecione o favorecido manualmente.'
              : 'Fornecedor não encontrado. Cadastre o fornecedor ou selecione manualmente.',
          })
        }

        // Fallback de Filial via histórico do favorecido (regra 3) ou descrição (regra 4) quando CNPJ e Nome não resolverem
        if (!resolvedFilial) {
          let fallbackFilial: string | null = null
          let fallbackSource: 'favorecido' | 'descricao' | null = null

          if (resolvedFavorecidoId) {
            // Regra 3: Histórico por favorecido (id)
            fallbackFilial = await fetchLastFilialByFavorecido(resolvedFavorecidoId)
            if (fallbackFilial) {
              fallbackSource = 'favorecido'
            } else {
              // Regra 4: Histórico por descrição com termos do favorecido
              let favRecordForTerms: { nome?: string; razao_social?: string } | null = null
              try {
                favRecordForTerms = await pb
                  .collection('fornecedores')
                  .getOne(resolvedFavorecidoId, {
                    fields: 'nome,razao_social',
                    requestKey: null,
                  })
              } catch (_) {
                favRecordForTerms = {
                  nome: parsed.emitente_nome || '',
                  razao_social: '',
                }
              }

              fallbackFilial = await fetchLastFilialByFavorecidoDescricao(favRecordForTerms)
              if (fallbackFilial) {
                fallbackSource = 'descricao'
              }
            }
          } else if (parsed.emitente_nome) {
            // Regra 4 (fallback quando favorecido não foi resolvido mas emitente_nome existe)
            fallbackFilial = await fetchLastFilialByFavorecidoDescricao({
              nome: parsed.emitente_nome,
              razao_social: '',
            })
            if (fallbackFilial) {
              fallbackSource = 'descricao'
            }
          }

          if (fallbackFilial && !userInteractedFilialRef.current) {
            const matchedFallback = Array.isArray(rawFiliais)
              ? rawFiliais.find(
                  (f) =>
                    f.id === fallbackFilial ||
                    f.nome === fallbackFilial ||
                    (f.nome && f.nome.toLowerCase().trim() === fallbackFilial.toLowerCase().trim()),
                )
              : null
            if (matchedFallback) {
              resolvedFilial = (matchedFallback.nome || fallbackFilial) as LancamentoFiliais
              resolvedFilialId = matchedFallback.id
              resolvedFilialRecord = matchedFallback
            } else {
              resolvedFilial = fallbackFilial as LancamentoFiliais
            }
            toast({
              title: 'Filial',
              description: 'Filial pré-selecionada com base no histórico do favorecido',
            })
          } else if (fallbackFilial && userInteractedFilialRef.current) {
            // Usuário já interagiu manualmente, não mexer
          } else {
            console.warn(
              '[xml-import] Filial não encontrada para CNPJ/Nome/Histórico:',
              cnpjFilialTarget,
            )
            toast({
              title: 'Filial',
              description: 'Filial não encontrada para o CNPJ informado. Selecione manualmente.',
            })
          }
        }

        // 3. Forma de Pgto por nome case-insensitive = pagamento_nome_sugerido em formas_pgto
        // Se tipoDocumento for "boleto" ou guia tributária ("das", "dare", "darf", "inss", "iss"), definir Forma de Pgto como "Boleto"
        let resolvedFormaPgto = ''
        const isBoletoOrTaxGuide =
          tipoDoc === 'boleto' ||
          tipoDoc === 'das' ||
          tipoDoc === 'dare' ||
          tipoDoc === 'darf' ||
          tipoDoc === 'inss' ||
          tipoDoc === 'iss'
        if (isBoletoOrTaxGuide) {
          const matchedBoleto = formasPgto.find(
            (f) =>
              String(f.nome || '')
                .trim()
                .toLowerCase() === 'boleto',
          )
          resolvedFormaPgto = matchedBoleto ? matchedBoleto.nome : 'Boleto'
        } else if (parsed.pagamento_nome_sugerido && formasPgto.length > 0) {
          const sugeridoNorm = parsed.pagamento_nome_sugerido
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          const matchedForma = formasPgto.find((f) => {
            const fNorm = String(f.nome || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            return fNorm === sugeridoNorm || fNorm.includes(sugeridoNorm)
          })
          if (matchedForma && matchedForma.nome) {
            resolvedFormaPgto = matchedForma.nome
          }
        }
        if (!resolvedFormaPgto) {
          console.warn(
            '[xml-import] Forma de pagamento não encontrada para:',
            parsed.pagamento_nome_sugerido,
          )
        }

        // 4. Data de Vencimento
        const resolvedVenc = parsed.vencimento ? parsed.vencimento.slice(0, 10) : ''
        const resolvedVencDisplay = resolvedVenc ? isoToBRDate(resolvedVenc) : ''

        console.log(
          '[xml-import] filial resolved:',
          resolvedFilial || 'NOT FOUND',
          'favorecido resolved:',
          resolvedFavorecidoId || 'NOT FOUND',
          'forma pgto resolved:',
          resolvedFormaPgto || 'NOT FOUND',
          'vencimento:',
          resolvedVenc || 'NONE',
        )

        // 4b. Buscar Conta de Pagamento padrão da filial resolvida (via relação conta_padrao)
        let resolvedContaPagamentoId = ''
        const candidateContaId = resolvedFilialRecord?.conta_padrao
        if (!header.conta_pagamento && candidateContaId) {
          // Resolver allowedContaIds para a forma de pagamento resolvida
          const effectiveFormaNome = (resolvedFormaPgto || header.tipo || '').trim()
          let allowedContaIds: string[] | null = null

          if (effectiveFormaNome && Array.isArray(formasPgto) && formasPgto.length > 0) {
            const matchedForma = formasPgto.find((f) => {
              if (!f || !f.nome) return false
              const fNome = String(f.nome)
              return (
                fNome.toLowerCase() === effectiveFormaNome.toLowerCase() ||
                fNome
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '') ===
                  effectiveFormaNome
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
              )
            })

            if (
              matchedForma &&
              Array.isArray(matchedForma.contas_compativeis) &&
              matchedForma.contas_compativeis.length > 0
            ) {
              allowedContaIds = matchedForma.contas_compativeis
            }
          } else if (formasPgtoError && effectiveFormaNome) {
            const tipoLower = effectiveFormaNome.toLowerCase()
            let fallbackFilter:
              | ((conta: { id: string; nome: string; tipo: string }) => boolean)
              | null = null
            if (tipoLower.includes('pix')) {
              fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'pix'
            } else if (tipoLower.includes('dinheiro')) {
              fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'dinheiro'
            } else if (tipoLower.includes('credito') || tipoLower.includes('crédito')) {
              fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao credito'
            } else if (tipoLower.includes('debito') || tipoLower.includes('débito')) {
              fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao debito'
            } else if (tipoLower.includes('boleto')) {
              fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'conta corrente'
            }
            if (fallbackFilter) {
              allowedContaIds = (Array.isArray(rawContasPagamento) ? rawContasPagamento : [])
                .filter(fallbackFilter)
                .map((c) => c.id)
            }
          }

          const isAllowed = allowedContaIds === null || allowedContaIds.includes(candidateContaId)
          if (isAllowed) {
            resolvedContaPagamentoId = candidateContaId
            // Garantir que a opção esteja presente no combobox se necessário
            const foundAccount = (Array.isArray(rawContasPagamento) ? rawContasPagamento : []).find(
              (c) => c.id === candidateContaId,
            )
            if (foundAccount) {
              const cNome = String(foundAccount.nome || '').trim()
              const cTipo = String(foundAccount.tipo || '').trim()
              setExtraContaPagamentoOption({
                value: candidateContaId,
                label: cNome,
                sublabel: cTipo || undefined,
                searchText: `${cNome} ${cTipo}`.trim(),
              })
            }
          }
        }

        // 5. Aplicar ao Cabeçalho
        const parcelasCount = Array.isArray(parsed.parcelas) ? parsed.parcelas.length : 0
        const hasParcelasXml = parcelasCount > 0

        let parcelasPrimeiroVenc = header.primeiro_vencimento
        let parcelasIntervaloDias = header.intervalo_dias
        if (hasParcelasXml) {
          const firstVenc = parsed.parcelas![0]?.vencimento
          if (firstVenc) {
            parcelasPrimeiroVenc = firstVenc.slice(0, 10)
          }
          if (parcelasCount >= 2) {
            const secondVenc = parsed.parcelas![1]?.vencimento
            if (firstVenc && secondVenc) {
              const diff = daysBetween(firstVenc, secondVenc)
              if (diff > 0) {
                parcelasIntervaloDias = String(diff)
              }
            }
          }
        }

        const rawBarcode = parsed.codigo_barras
          ? String(parsed.codigo_barras).replace(/\D/g, '').slice(0, 60)
          : ''

        const effectiveVencimentoLote = resolvedVenc || header.vencimento_lote
        const newHeaderObject = {
          filial: (resolvedFilialId as LancamentoFiliais) || header.filial,
          favorecido: resolvedFavorecidoId || header.favorecido,
          data: parsed.data_emissao ? parsed.data_emissao.slice(0, 10) : header.data,
          data_display: isoToBRDateShort(
            parsed.data_emissao ? parsed.data_emissao.slice(0, 10) : header.data,
          ),
          documento: parsed.numero_nf || '',
          tipo: resolvedFormaPgto || header.tipo,
          conta_pagamento: resolvedContaPagamentoId || header.conta_pagamento,
          vencimento_lote: effectiveVencimentoLote,
          vencimento_lote_display: resolvedVencDisplay || header.vencimento_lote_display,
          primeiro_vencimento: hasParcelasXml
            ? parcelasPrimeiroVenc
            : effectiveVencimentoLote
              ? effectiveVencimentoLote.slice(0, 10)
              : header.primeiro_vencimento,
          codigo_barras: rawBarcode,
          ...(hasParcelasXml
            ? {
                parcelas_xml: parsed.parcelas,
                recorrencia: (parcelasCount > 1 ? 'Mais de uma vez' : 'Nao se repete') as
                  | 'Mais de uma vez'
                  | 'Nao se repete',
                num_parcelas: String(parcelasCount),
                ...(parcelasCount > 1 ? { intervalo_dias: parcelasIntervaloDias } : {}),
              }
            : {}),
        }
        console.log('[xml-import] setting header with:', JSON.stringify(newHeaderObject, null, 2))
        setHeader((prev) => ({
          ...prev,
          ...newHeaderObject,
        }))

        // Guardar chave_acesso e informacoes_complementares
        setChaveAcessoLote(parsed.chave_acesso ? String(parsed.chave_acesso).trim() : null)
        setInformacoesComplementaresLote(
          parsed.informacoes_complementares
            ? String(parsed.informacoes_complementares).trim()
            : null,
        )
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)
        // 6. Grade: buscar correspondências para cada item ou ramo de consumo
        const newLines: GridLine[] = []
        const rawItens = parsed.itens
        if (!Array.isArray(rawItens) || rawItens.length === 0) {
          console.warn('[xml-import] NO ITEMS in parsed response')
          toast({
            title: 'Aviso',
            description: 'Documento importado mas sem itens',
          })
        }
        const itemsList = Array.isArray(rawItens) ? rawItens : []

        if (isSingleLineDoc) {
          // Ramo unificado para qualquer documento de despesa / guia / consumo (não NF-e)
          // Forçar quantidade a 1, valor total como valor da linha, tipo_mov como 'Nao Gera XML'
          const item = itemsList[0] || {
            descricao: isFgts
              ? 'FGTS'
              : isConsumo
                ? 'Conta de Consumo'
                : parsed.natureza_operacao || 'Despesa',
            quantidade: 1,
            valor_total: parsed.valor_total_nf || 0,
            unidade: 'UN',
            codigo_produto: parsed.numero_nf || '',
          }

          const valorTotalNum = Number(item.valor_total) || Number(parsed.valor_total_nf) || 0
          const formattedTotal = formatCurrency(valorTotalNum)

          const findContaByCodigoOrName = (
            targetCodigo: number | string,
            targetName: string,
          ): string => {
            const codigoStr = String(targetCodigo || '').trim()
            const codigoNum = Number(codigoStr)

            // Primeiro busca no planoContasOptions por badge (codigo)
            if (codigoStr) {
              const byCodigo = planoContasOptions.find(
                (o) =>
                  o.badge === codigoStr ||
                  (codigoNum > 0 && o.badge === String(codigoNum)) ||
                  o.searchText?.includes(codigoStr),
              )
              if (byCodigo?.value) return byCodigo.value
            }

            // Busca no planoContasMap
            if (codigoNum > 0) {
              for (const [id, itemInfo] of planoContasMap.entries()) {
                if (itemInfo.codigo === codigoNum) return id
              }
            }

            // Fallback por nome exato case-insensitive no planoContasOptions
            if (targetName && targetName.trim()) {
              const targetNorm = targetName
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              const byName = planoContasOptions.find((o) => {
                const lNorm = (o.label || '')
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                return lNorm === targetNorm
              })
              if (byName?.value) return byName.value
            }

            return ''
          }

          // Item 3: Sugestão aprendida de item/unidade por tipo_documento + chave_origem
          let learnedContaId = ''
          let learnedUnidadeId = ''

          const guideOriginKey =
            tipoDoc === 'iss'
              ? cnpjFilialClean || resolvedFilialId || ''
              : emitCnpjClean || parsed.chave_acesso || parsed.numero_nf || ''

          if (guideOriginKey && tipoDoc) {
            try {
              const learnedRes = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
                filter: `tipo_documento = "${tipoDoc}" && chave_origem = "${guideOriginKey}"`,
                sort: '-uso_count,-updated',
                requestKey: null,
              })
              if (learnedRes.items.length > 0) {
                const learnedItem = learnedRes.items[0]
                const lContaId = String(learnedItem.conta_id || '').trim()
                const lContaNome = String(learnedItem.conta_nome || '').trim()
                const lUnidade = String(learnedItem.unidade_medida || '').trim()

                if (lContaId) {
                  // Verificar se existe nas opções de plano de contas
                  const opt = planoContasOptions.find((o) => o.value === lContaId)
                  if (opt) {
                    learnedContaId = lContaId
                  } else if (lContaNome) {
                    learnedContaId = findContaByCodigoOrName('', lContaNome)
                  }
                } else if (lContaNome) {
                  learnedContaId = findContaByCodigoOrName('', lContaNome)
                }

                if (lUnidade) {
                  const uNorm = lUnidade
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .trim()
                  const foundU = unidadesMedidaOptions.find((u) => {
                    const optNorm = (u.label || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    return optNorm === uNorm || u.value === lUnidade
                  })
                  learnedUnidadeId = foundU ? foundU.value : lUnidade
                }
              }
            } catch (learnedQueryErr) {
              console.warn(
                '[xml-import] Falha ao consultar aprendizado de item/unidade:',
                learnedQueryErr,
              )
            }
          }

          // PART 5: Resolver chave de mapeamento na coleção tipo_documento_conta:
          // para tipoDocumento "consumo" -> usa tipoConsumo (telefonia, internet, energia, agua, outro) como chave;
          // para fgts, das, darf, inss, iss, boleto, cupom, outro -> usa o valor de tipoDocumento como chave.
          let mappingKey = tipoDoc
          if (isConsumo) {
            mappingKey =
              String(parsed.tipoConsumo || 'outro')
                .toLowerCase()
                .trim() || 'outro'
          } else {
            mappingKey = tipoDoc
          }

          let suggestedContaId = learnedContaId
          if (!suggestedContaId) {
            try {
              const mappingRecords = await pb.collection('tipo_documento_conta').getFullList({
                requestKey: null,
              })
              const matchedMapping = mappingRecords.find(
                (r) =>
                  String(r.tipoDocumento || '')
                    .toLowerCase()
                    .trim() === mappingKey,
              )
              const cCodigo = matchedMapping ? String(matchedMapping.conta_codigo || '').trim() : ''
              const cNome = matchedMapping ? String(matchedMapping.conta_nome || '').trim() : ''

              if (!suggestedContaId && (cCodigo || cNome)) {
                suggestedContaId = findContaByCodigoOrName(cCodigo, cNome)
              }
            } catch (errMapping) {
              console.warn(
                '[xml-import] Falha ao consultar mapeamento tipo_documento_conta:',
                errMapping,
              )
            }
          }

          // Fallback generalizado quando camada 1 (aprendidos) e camada 2 (tipo_documento_conta) não produziram conta
          if (!suggestedContaId && resolvedFavorecidoId) {
            try {
              const favRecord = await pb.collection('fornecedores').getOne(resolvedFavorecidoId, {
                fields: 'id,plano_contas_padrao,planos_contas',
                requestKey: null,
              })
              const padrao = favRecord.plano_contas_padrao
                ? String(favRecord.plano_contas_padrao).trim()
                : ''
              const planosArray: string[] = Array.isArray(favRecord.planos_contas)
                ? favRecord.planos_contas.map((p: any) => String(p).trim())
                : []
              if (padrao && planosArray.includes(padrao)) {
                suggestedContaId = padrao
              }
            } catch (_) {
              // Falha na busca = silencioso (conta vazia)
            }
          }

          // Unidade: aprendida se houver; senão padrão UN
          let matchedUnidId = learnedUnidadeId
          if (!matchedUnidId) {
            const foundUnid = unidadesMedidaOptions.find(
              (u) =>
                (u.label || '').toUpperCase() === 'UN' || (u.label || '').toUpperCase() === 'UND',
            )
            if (foundUnid) {
              matchedUnidId = foundUnid.value
            }
          }

          const fallbackDesc = isFgts
            ? 'FGTS'
            : isConsumo
              ? 'Conta de Consumo'
              : parsed.natureza_operacao || 'Despesa'

          const pesoBoletoNum = isBoletoOrTaxGuide ? 1 : 0
          const pesoBoletoStr = isBoletoOrTaxGuide ? formatWeightBR(1) : ''

          newLines.push({
            id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
            conta: suggestedContaId,
            qtd: '1',
            unidade_medida: matchedUnidId || 'UN',
            peso_total: pesoBoletoStr,
            peso_total_num: pesoBoletoNum,
            valor_total: formattedTotal,
            valor_total_num: valorTotalNum,
            valor_peso_kg_num: calculateValorKg(valorTotalNum, pesoBoletoNum, 1),
            vencimento: resolvedVenc,
            vencimento_display: resolvedVencDisplay,
            vencimento_auto: false,
            manualEdited: Boolean(resolvedVenc),
            tipo_mov: 'Nao Gera XML',
            destino: resolvedFilial || header.filial || '',
            descricao:
              item.descricao || parsed.informacoes_complementares?.slice(0, 200) || fallbackDesc,
            codigo_xml: item.codigo_produto || parsed.numero_nf || '',
            descricao_xml: item.descricao || '',
            fornecedor_id: fornecedorId || undefined,
            unidade_xml: item.unidade || 'UN',
          })
        } else {
          // Ramo original de DANFE / NF-e
          for (let index = 0; index < itemsList.length; index++) {
            const item = itemsList[index]
            console.log(
              '[xml-import] processing item ' + index + ':',
              item.descricao,
              item.quantidade,
              item.unidade,
              item.valor_total,
            )

            // Unidade por sigla case-insensitive em unidadesMedidaOptions
            let matchedUnidId = ''
            let matchedUnid: ComboboxOption | undefined
            const itemUnidNorm = (item.unidade || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .trim()
            if (itemUnidNorm) {
              matchedUnid = unidadesMedidaOptions.find((u) => {
                const uNorm = (u.label || '')
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .trim()
                return uNorm === itemUnidNorm
              })
              if (matchedUnid) {
                matchedUnidId = matchedUnid.value
              }
            }

            console.log(
              '[xml-import] item match:',
              'NO MATCH',
              'unid match:',
              matchedUnid ? matchedUnid.label : 'NO MATCH',
            )

            const valorTotalNum = Number(item.valor_total) || 0
            const formattedTotal = formatCurrency(valorTotalNum)

            const pesoCalculadoNum = calcularPesoConvertido(item.quantidade, 1)
            const pesoCalculadoStr = formatWeightBR(pesoCalculadoNum)

            const xProdItem = item.descricao_xml || item.descricao || ''
            newLines.push({
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              conta: '',
              qtd: '1',
              unidade_medida: matchedUnidId || item.unidade || '',
              peso_total: pesoCalculadoStr,
              peso_total_num: pesoCalculadoNum,
              valor_total: formattedTotal,
              valor_total_num: valorTotalNum,
              valor_peso_kg_num: calculateValorKg(valorTotalNum, pesoCalculadoNum, 1),
              vencimento: resolvedVenc,
              vencimento_display: resolvedVencDisplay,
              vencimento_auto: false,
              manualEdited: Boolean(resolvedVenc),
              tipo_mov: 'Nao Gera XML',
              destino: resolvedFilial || header.filial || '',
              descricao: xProdItem,
              codigo_xml: item.codigo_produto || '',
              descricao_xml: xProdItem,
              fornecedor_id: fornecedorId || undefined,
              unidade_xml: item.unidade || '',
            })
          }
        }

        setXmlInformacoesComplementares(parsed.informacoes_complementares || '')
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)

        console.log('[xml-import] setting grid lines:', newLines.length, 'lines')
        setLines(newLines.length > 0 ? newLines : [createEmptyGridLine()])

        // MUDANÇAS 2, 3 e 5: Resolução assíncrona do de-para em background sem bloquear a importação
        // (Apenas para NF-e/produtos, não aplicável para contas de consumo nem FGTS)
        if (!isConsumo && !isFgts && fornecedorId && itemsList.length > 0) {
          ;(async () => {
            try {
              const resolvePayload = {
                fornecedorId,
                itens: itemsList.map((it) => ({
                  codigo_produto: it.codigo_produto || '',
                  descricao: it.descricao || '',
                })),
              }
              const deparaRes = await pb.send<DeparaResolveResponse>('/backend/v1/depara/resolve', {
                method: 'POST',
                body: resolvePayload,
              })

              const results = deparaRes?.results
              if (!Array.isArray(results) || results.length === 0) return

              // Verificar se algum item deu match com skuId
              const hasMatches = results.some((r) => r.matched && r.skuId)
              if (!hasMatches) return

              // Buscar SKUs do fornecedor uma única vez e montar lookup por id
              let skusMap = new Map<string, Record<string, unknown>>()
              try {
                const skusList = await pb.collection('skus').getFullList({
                  filter: `fornecedor ~ "${fornecedorId}"`,
                  requestKey: null,
                })
                for (const sku of skusList) {
                  skusMap.set(sku.id, sku as unknown as Record<string, unknown>)
                }
              } catch (errSkus) {
                console.warn('[depara] Falha ao consultar SKUs do fornecedor:', errSkus)
              }

              // Atualizar as linhas casadas no lugar
              setLines((currentLines) => {
                return currentLines.map((line, idx) => {
                  const matchRes = results[idx]
                  const xmlItem = itemsList[idx]
                  const xmlQtd = xmlItem?.quantidade

                  if (!matchRes || !matchRes.matched || !matchRes.skuId) {
                    const pesoSemMatchNum = calcularPesoConvertido(xmlQtd, 1)
                    const pesoSemMatchStr = formatWeightBR(pesoSemMatchNum)
                    return {
                      ...line,
                      peso_total: pesoSemMatchStr,
                      peso_total_num: pesoSemMatchNum,
                      valor_peso_kg_num: calculateValorKg(line.valor_total_num, pesoSemMatchNum, 1),
                    }
                  }

                  const skuRecord = skusMap.get(matchRes.skuId)

                  const learnedConta = (matchRes.conta_resolvida || matchRes.conta || '').trim()
                  // conta analítica espelho do SKU (nunca a sintética plano_conta_pai)
                  let skuAnalyticalConta = ''
                  for (const [pId, pInfo] of planoContasMap.entries()) {
                    if (pInfo.origem_tipo === 'insumo' && pInfo.origem_id === matchRes.skuId) {
                      skuAnalyticalConta = pId
                      break
                    }
                  }

                  // Fallback: se nenhum espelho casa por origem_tipo+origem_id, buscar sob o plano_conta_pai do SKU
                  if (!skuAnalyticalConta && skuRecord?.plano_conta_pai) {
                    const paiId = String(skuRecord.plano_conta_pai).trim()
                    const skuNome = String(skuRecord.nome || '')
                      .trim()
                      .toLowerCase()
                    const candidatesUnderPai: Array<{ id: string; nome: string; codigo: number }> =
                      []

                    for (const [pId, pInfo] of planoContasMap.entries()) {
                      if (pInfo.secao === paiId) {
                        candidatesUnderPai.push({
                          id: pId,
                          nome: pInfo.nome || '',
                          codigo: pInfo.codigo || 0,
                        })
                      }
                    }

                    // 1. Preferir N4 ativo cujo nome limpo seja IGUAL ao nome do item
                    const matchByName = candidatesUnderPai.find(
                      (c) =>
                        c.nome.trim().toLowerCase() === skuNome ||
                        c.nome
                          .replace(/\s*\((Insumo|Produto)\)$/i, '')
                          .trim()
                          .toLowerCase() === skuNome,
                    )

                    if (matchByName) {
                      skuAnalyticalConta = matchByName.id
                    } else if (candidatesUnderPai.length > 0) {
                      // 2. Só quando nada casar por nome, o N4 ativo mais antigo (menor código) sob aquele pai
                      candidatesUnderPai.sort((a, b) => a.codigo - b.codigo)
                      skuAnalyticalConta = candidatesUnderPai[0].id
                    }
                  }
                  const finalConta = learnedConta || skuAnalyticalConta

                  // Fator de conversão: prefere de-para > SKU > 1
                  const rawFatorDepara = matchRes.fator_conversao
                  const rawFatorSku = skuRecord?.fator_conversao_compra

                  const fatorDeparaValido =
                    typeof rawFatorDepara === 'number' &&
                    !isNaN(rawFatorDepara) &&
                    rawFatorDepara > 0
                      ? rawFatorDepara
                      : null
                  const fatorSkuValido =
                    typeof rawFatorSku === 'number' && !isNaN(rawFatorSku) && rawFatorSku > 0
                      ? rawFatorSku
                      : null

                  const fatorEfetivo = fatorDeparaValido ?? fatorSkuValido ?? 1

                  const novoPesoTotalNum = calcularPesoConvertido(xmlQtd, fatorEfetivo)
                  const novoPesoTotalStr = formatWeightBR(novoPesoTotalNum)

                  // Se não há conta aprendida nem espelho analítica associado, não sobrescreve a conta mas atualiza o peso calculado
                  if (!finalConta) {
                    return {
                      ...line,
                      peso_total: novoPesoTotalStr,
                      peso_total_num: novoPesoTotalNum,
                      valor_peso_kg_num: calculateValorKg(
                        line.valor_total_num,
                        novoPesoTotalNum,
                        1,
                      ),
                    }
                  }

                  // Resolver unidade de consumo se disponível
                  let novaUnidade = line.unidade_medida
                  const unidadeConsumo = skuRecord?.unidade_consumo
                    ? String(skuRecord.unidade_consumo).trim()
                    : ''
                  if (unidadeConsumo) {
                    const uNorm = unidadeConsumo
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                    const foundUnid = unidadesMedidaOptions.find((u) => {
                      const optNorm = (u.label || '')
                        .toLowerCase()
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .trim()
                      return optNorm === uNorm || u.value === unidadeConsumo
                    })
                    novaUnidade = foundUnid ? foundUnid.value : unidadeConsumo
                  }

                  // Recalcular $/Kg sobre o peso derivado (valor ÷ peso)
                  const totalNum = line.valor_total_num
                  const novoValorKg = calculateValorKg(totalNum, novoPesoTotalNum, 1)

                  return {
                    ...line,
                    conta: finalConta,
                    conta_aprendida: Boolean(learnedConta),
                    qtd: '1',
                    unidade_medida: novaUnidade,
                    peso_total: novoPesoTotalStr,
                    peso_total_num: novoPesoTotalNum,
                    valor_peso_kg_num: novoValorKg,
                  }
                })
              })
            } catch (errResolve) {
              console.warn('[depara] Falha ao resolver mapeamento de-para:', errResolve)
            }
          })()
        }

        // Rolar diálogo ao topo
        if (dialogScrollContainerRef.current) {
          dialogScrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' })
        }

        toast({
          title: 'Sucesso',
          description: 'Arquivo importado com sucesso.',
        })
      } catch (error: any) {
        console.error('[xml-import] ERROR in applyXmlData:', error?.message, error?.stack)
        toast({
          variant: 'destructive',
          title: 'Erro ao preencher dados: ' + (error?.message || 'Erro desconhecido'),
        })
      }
    },
    [
      formasPgto,
      header.filial,
      header.data,
      header.tipo,
      planoContasOptions,
      unidadesMedidaOptions,
    ],
  )
}
