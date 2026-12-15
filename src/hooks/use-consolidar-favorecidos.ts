import { useState, useCallback, useRef } from 'react'
import pb from '@/lib/pocketbase/client'
import { similaridadeStrings } from '@/lib/similaridade'
import type { Fornecedor, TipoFavorecido } from '@/types/inventory'
import type {
  GrupoDuplicata,
  ResultadoConsolidacao,
  ConsolidarEstado,
  ConsolidarEtapa,
} from '@/types/consolidarFavorecidos'

/** Limiar de similaridade para agrupar por nome (0..1). */
const LIMIAR_SIMILARIDADE = 0.85

/**
 * Preposições que não carregam identidade e por isso não contam como token
 * de nome ao comparar ("Maria DE Souza" e "Maria Souza" são a mesma coisa).
 */
const STOPWORDS_NOME = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])

/**
 * Prepara o nome para comparação: descarta o sufixo entre parênteses antes de
 * medir similaridade.
 *
 * POR QUE (Fábio, 06/12/2026): o sufixo "(funcionário)", "(func)",
 * "(entregador)" enche a string de bigramas novos e derruba o Dice. Medido:
 *   "Francisco Antonio Ferreira da Nóbrega" × "Francisco Antonio Ferreira (funcionário)"
 *     sem descartar: 0.712 (não agrupa)
 *     descartando:   0.820 (perto, e a contenção abaixo pega)
 *   "Sônia" × "Sônia (funcionária)": 0.400 → 1.000
 *   "Inayan Gomes De Seoane" × "Inayan Gomes De Seone (funci)": 0.809 → 0.927
 * O parênteses é MARCA de que alguém anotou a categoria à mão, não parte do nome.
 */
function nomeParaComparacao(nome: string): string {
  return String(nome || '').replace(/\([^)]*\)/g, ' ')
}

/** Tokens de um nome: normalizado, sem parênteses e sem preposição. */
function tokensNome(nome: string): string[] {
  return nomeParaComparacao(nome)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !STOPWORDS_NOME.has(t))
}

/**
 * Contenção guardada: um nome é o outro mais um pedaço curto.
 *
 * POR QUE: 0.85 de Dice nunca pega "da Nóbrega" × "(funcionário)" porque a
 * diferença é grande em caracteres, mas é pequena em TOKENS. Aqui a pergunta
 * é outra: "todos os tokens do menor estão no maior?".
 *
 * GUARDAS (para não fundir pessoas diferentes):
 *  1. o menor lado precisa ter AO MENOS 3 tokens ("Gustavo" × "Gustavo Ng" não passa)
 *  2. a diferença entre os lados pode ser de no máximo 2 tokens
 * Medido nos 7.431 ativos: acrescenta 12 grupos, todos legítimos
 * (ex.: "Francisco Antonio Ferreira da Nóbrega" × "Francisco Antonio Ferreira (funcionário)").
 */
function ehContencaoGuardada(nomeA: string, nomeB: string): boolean {
  const ta = tokensNome(nomeA)
  const tb = tokensNome(nomeB)
  if (ta.length === 0 || tb.length === 0) return false
  const menor = ta.length <= tb.length ? ta : tb
  const maior = ta.length <= tb.length ? tb : ta
  if (menor.length < 3) return false
  if (maior.length - menor.length > 2) return false
  const setMaior = new Set(maior)
  return menor.every((t) => setMaior.has(t))
}

/**
 * Campos de texto/plano que o merge tenta preencher a partir dos demais
 * registros do grupo quando o destino está vazio. `ativo`, `tipo_favorecido`
 * e `planos_contas` são tratados à parte.
 */
const CAMPOS_MERGE: (keyof Fornecedor)[] = [
  'nome',
  'cnpj',
  'razao_social',
  'codigo_externo',
  'inscricao_estadual',
  'inscricao_municipal',
  'inscricao_suframa',
  'indicador_ie',
  'email',
  'contato',
  'contato2',
  'plano_contas_padrao',
  'documento_padrao',
  'meio_pagamento_padrao',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cidade',
  'estado',
  'cep',
  'chave_pix',
  'tipo_chave_pix',
  'cod_banco',
  'banco',
  'agencia',
  'digito_agencia',
  'conta',
  'digito',
  'registrado_na_empresa',
  'codigo_do_funcionario',
  'regra_de_rateio',
  'observacao',
  'categoria_principal',
  'tempo_entrega_medio',
  'tipo_pessoa',
]

function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || v === ''
}

/** Resolve o tipo_favorecido resultante do merge do grupo. */
function resolverTipoFavorecido(destino: TipoFavorecido, tipos: TipoFavorecido[]): TipoFavorecido {
  const set = new Set(tipos.filter(Boolean) as TipoFavorecido[])
  if (set.has('Ambos')) return 'Ambos'
  if (set.has('Fornecedor') && set.has('Cliente')) return 'Ambos'
  return destino
}

/** União de planos_contas do grupo (case-insensitive), mantendo a versão do destino. */
function unirPlanosContas(
  destinoPlanos: string[] | undefined,
  todos: (string[] | undefined)[],
): string[] {
  const resultado: string[] = []
  const vistos = new Set<string>()

  const add = (item: string) => {
    const key = (item || '').trim().toLowerCase()
    if (!key || vistos.has(key)) return
    vistos.add(key)
    resultado.push(item.trim())
  }

  // preserva primeiro a versão do destino
  for (const p of destinoPlanos ?? []) add(p)
  for (const lista of todos) {
    if (!lista) continue
    for (const p of lista) add(p)
  }
  return resultado
}

/**
 * Calcula o preview do merge de um grupo: campos que serão atualizados,
 * tipo_favorecido e planos_contas resultantes. Não persiste nada.
 */
export function previewMerge(
  grupo: GrupoDuplicata,
  destinoId: string,
): {
  destino: Fornecedor
  atualizacoes: Record<string, unknown>
  camposAlterados: number
  tipoFavorecidoFinal: TipoFavorecido
  planosContasFinal: string[]
} {
  const destino = grupo.registros.find((r) => r.id === destinoId) ?? grupo.registros[0]
  const demais = grupo.registros.filter((r) => r.id !== destino.id)
  const atualizacoes: Record<string, unknown> = {}
  let camposAlterados = 0

  for (const campo of CAMPOS_MERGE) {
    const valDestino = destino[campo]
    if (!isEmpty(valDestino)) continue
    // pega o valor mais completo (string mais longa) entre os demais
    let melhor: unknown = undefined
    let melhorLen = -1
    for (const r of demais) {
      const v = r[campo]
      if (isEmpty(v)) continue
      const len = typeof v === 'string' ? v.length : 1
      if (len > melhorLen) {
        melhor = v
        melhorLen = len
      }
    }
    if (!isEmpty(melhor)) {
      atualizacoes[campo] = melhor
      camposAlterados += 1
    }
  }

  const tipos = grupo.registros.map((r) => r.tipo_favorecido).filter(Boolean) as TipoFavorecido[]
  const tipoFavorecidoFinal = resolverTipoFavorecido(destino.tipo_favorecido, tipos)
  if (tipoFavorecidoFinal !== destino.tipo_favorecido) {
    atualizacoes.tipo_favorecido = tipoFavorecidoFinal
    camposAlterados += 1
  }

  const planosContasFinal = unirPlanosContas(
    destino.planos_contas,
    grupo.registros.map((r) => r.planos_contas),
  )
  const mesmosPlanos =
    (destino.planos_contas ?? []).length === planosContasFinal.length &&
    (destino.planos_contas ?? []).every((p, i) => p === planosContasFinal[i])
  if (!mesmosPlanos) {
    atualizacoes.planos_contas = planosContasFinal
    camposAlterados += 1
  }

  return {
    destino,
    atualizacoes,
    camposAlterados,
    tipoFavorecidoFinal,
    planosContasFinal,
  }
}

/**
 * Determina o id do registro destino padrão do grupo.
 *
 * ORDEM DE PREFERÊNCIA (Fábio, 06/12/2026):
 *  1. ATIVO sempre ganha de inativo. Caso real: "David Silva de Oliveira" existe
 *     duas vezes, um ativo e um inativo. Consolidar no inativo manda as vendas
 *     para um cadastro morto — o oposto do que a consolidação serve para fazer.
 *  2. Mais antigo (menor `created`) — o cadastro original.
 *  3. Mais campos preenchidos.
 */
export function destinoPadrao(grupo: GrupoDuplicata): string {
  const registros = [...grupo.registros]
  registros.sort((a, b) => {
    // 1) ATIVO primeiro — nunca eleger inativo como canônico
    const ativoA = a.ativo === true ? 1 : 0
    const ativoB = b.ativo === true ? 1 : 0
    if (ativoA !== ativoB) return ativoB - ativoA // ativo (1) vem antes de inativo (0)
    // 2) mais antigo
    const ta = a.created ? new Date(a.created).getTime() : 0
    const tb = b.created ? new Date(b.created).getTime() : 0
    if (ta !== tb) return ta - tb
    // 3) mais campos preenchidos
    return contarPreenchidos(b) - contarPreenchidos(a)
  })
  return registros[0].id
}

/**
 * O grupo tem mais de um registro ATIVO com o MESMO nome normalizado?
 * Nesse caso a ferramenta NÃO pode escolher sozinha: são duas fichas da mesma
 * pessoa (ou duas pessoas homônimas) e só o dono do cadastro decide qual fica.
 * A UI deve sinalizar o grupo para revisão manual.
 */
export function precisaEscolhaManual(grupo: GrupoDuplicata): boolean {
  const vistos = new Set<string>()
  for (const r of grupo.registros) {
    if (r.ativo !== true) continue
    const chave = tokensNome(similaresBase(r)).join(' ')
    if (!chave) continue
    if (vistos.has(chave)) return true
    vistos.add(chave)
  }
  return false
}

function contarPreenchidos(f: Fornecedor): number {
  let n = 0
  for (const campo of CAMPOS_MERGE) {
    if (!isEmpty(f[campo])) n += 1
  }
  return n
}

/** Busca todos os favorecidos ativos. */
async function buscarAtivos(): Promise<Fornecedor[]> {
  return await pb.collection('fornecedores').getFullList<Fornecedor>({
    filter: 'ativo = true',
    sort: 'created',
    requestKey: null,
  })
}

/** Aplica as duas estratégias de agrupamento e retorna os grupos de duplicatas. */
function agruparDuplicatas(registros: Fornecedor[]): GrupoDuplicata[] {
  const grupos: GrupoDuplicata[] = []
  const jaAgrupado = new Set<string>()

  // Estratégia A: CNPJ idêntico
  const porCnpj = new Map<string, Fornecedor[]>()
  for (const r of registros) {
    const cnpj = (r.cnpj || '').replace(/\D/g, '')
    if (!cnpj) continue
    const bucket = porCnpj.get(cnpj) ?? []
    bucket.push(r)
    porCnpj.set(cnpj, bucket)
  }
  let grupoNum = 0
  for (const [, bucket] of porCnpj) {
    if (bucket.length < 2) continue
    grupoNum += 1
    const id = `cnpj-${grupoNum}`
    grupos.push({
      id,
      registros: bucket,
      estrategia: 'cnpj',
    })
    for (const r of bucket) jaAgrupado.add(r.id)
  }

  // Estratégia B: similaridade de nome (registros sem CNPJ em grupo A ou com CNPJ diferente)
  const candidatos = registros.filter((r) => !jaAgrupado.has(r.id))
  // agrupamento por similaridade (união simples)
  const gruposNome: Fornecedor[][] = []
  const atribuido = new Set<string>()
  for (let i = 0; i < candidatos.length; i++) {
    if (atribuido.has(candidatos[i].id)) continue
    const cluster: Fornecedor[] = [candidatos[i]]
    atribuido.add(candidatos[i].id)
    const nomeI = similaresBase(candidatos[i])
    for (let j = i + 1; j < candidatos.length; j++) {
      if (atribuido.has(candidatos[j].id)) continue
      const nomeJ = similaresBase(candidatos[j])
      const sim = similaridadeStrings(nomeI, nomeJ)
      // Duas portas para agrupar — a segunda é a que faltava:
      //  (1) semelhança de caracteres (Dice) acima do limiar
      //  (2) contenção de tokens, ignorando o sufixo entre parênteses
      if (sim >= LIMIAR_SIMILARIDADE || ehContencaoGuardada(nomeI, nomeJ)) {
        cluster.push(candidatos[j])
        atribuido.add(candidatos[j].id)
      }
    }
    if (cluster.length >= 2) gruposNome.push(cluster)
  }

  for (const cluster of gruposNome) {
    grupoNum += 1
    const id = `nome-${grupoNum}`
    // similaridade média entre o primeiro e os demais
    const base = similaresBase(cluster[0])
    const sims = cluster.slice(1).map((r) => similaridadeStrings(base, similaresBase(r)))
    const media = sims.length > 0 ? sims.reduce((a, b) => a + b, 0) / sims.length : 1
    grupos.push({
      id,
      registros: cluster,
      estrategia: 'nome',
      similaridade: Math.round(media * 100) / 100,
    })
  }

  return grupos
}

/** Texto-base usado para comparar nomes (usa nome; fallback razao_social). */
function similaresBase(f: Fornecedor): string {
  return f.nome || f.razao_social || ''
}

export interface UseConsolidarFavorecidosResult {
  estado: ConsolidarEstado
  etapa: ConsolidarEtapa
  grupos: GrupoDuplicata[]
  gruposSelecionados: Set<string>
  destinoPorGrupo: Record<string, string>
  progresso: { atual: number; total: number }
  resultado: ResultadoConsolidacao | null
  error: string | null
  analisarDuplicatas: () => Promise<void>
  toggleGrupo: (grupoId: string) => void
  selecionarTodos: () => void
  deselecionarTodos: () => void
  setDestino: (grupoId: string, registroId: string) => void
  executarConsolidacao: () => Promise<void>
  resetar: () => void
}

export function useConsolidarFavorecidos(): UseConsolidarFavorecidosResult {
  const [estado, setEstado] = useState<ConsolidarEstado>('idle')
  const [etapa, setEtapa] = useState<ConsolidarEtapa>(1)
  const [grupos, setGrupos] = useState<GrupoDuplicata[]>([])
  const [gruposSelecionados, setGruposSelecionados] = useState<Set<string>>(new Set())
  const [destinoPorGrupo, setDestinoPorGrupo] = useState<Record<string, string>>({})
  const [progresso, setProgresso] = useState<{ atual: number; total: number }>({
    atual: 0,
    total: 0,
  })
  const [resultado, setResultado] = useState<ResultadoConsolidacao | null>(null)
  const [error, setError] = useState<string | null>(null)
  const runningRef = useRef(false)

  const analisarDuplicatas = useCallback(async () => {
    setEstado('analyzing')
    setEtapa(1)
    setError(null)
    setGrupos([])
    setGruposSelecionados(new Set())
    setDestinoPorGrupo({})
    setResultado(null)
    try {
      const registros = await buscarAtivos()
      const gs = agruparDuplicatas(registros)
      setGrupos(gs)
      // seleção e destino padrão
      const sel = new Set<string>()
      const dest: Record<string, string> = {}
      for (const g of gs) {
        sel.add(g.id)
        dest[g.id] = destinoPadrao(g)
      }
      setGruposSelecionados(sel)
      setDestinoPorGrupo(dest)
      setEstado('review')
      setEtapa(2)
    } catch (e) {
      console.error('Erro ao analisar duplicatas', e)
      setError('Não foi possível analisar os favorecidos. Tente novamente.')
      setEstado('error')
    }
  }, [])

  const toggleGrupo = useCallback((grupoId: string) => {
    setGruposSelecionados((prev) => {
      const next = new Set(prev)
      if (next.has(grupoId)) next.delete(grupoId)
      else next.add(grupoId)
      return next
    })
  }, [])

  const selecionarTodos = useCallback(() => {
    setGruposSelecionados(new Set(grupos.map((g) => g.id)))
  }, [grupos])

  const deselecionarTodos = useCallback(() => {
    setGruposSelecionados(new Set())
  }, [])

  const setDestino = useCallback((grupoId: string, registroId: string) => {
    setDestinoPorGrupo((prev) => ({ ...prev, [grupoId]: registroId }))
  }, [])

  const executarConsolidacao = useCallback(async () => {
    if (runningRef.current) return
    runningRef.current = true
    setEstado('executing')
    setEtapa(3)
    setError(null)

    const selecionados = grupos.filter((g) => gruposSelecionados.has(g.id))
    const erros: ResultadoConsolidacao['erros'] = []
    let processados = 0
    let desativados = 0
    setProgresso({ atual: 0, total: selecionados.length })

    for (const grupo of selecionados) {
      try {
        const destinoId = destinoPorGrupo[grupo.id] ?? destinoPadrao(grupo)
        const { atualizacoes } = previewMerge(grupo, destinoId)
        const destino = grupo.registros.find((r) => r.id === destinoId) ?? grupo.registros[0]

        // GUARDA 1: nunca consolidar em cadastro inativo — as vendas iriam
        // para um registro morto, o oposto do que a consolidação serve para fazer.
        if (destino.ativo !== true) {
          erros.push({
            grupoId: grupo.id,
            motivo: 'Destino inativo — escolha um cadastro ativo antes de consolidar',
          })
          continue
        }

        // 1. atualiza destino
        if (Object.keys(atualizacoes).length > 0) {
          await pb.collection('fornecedores').update(destino.id, atualizacoes)
        }

        // GUARDA 2: dois ATIVOS com o mesmo nome = duas fichas da mesma pessoa
        // (ou dois homônimos). A ferramenta não escolhe sozinha: quem decide é o dono.
        const ativosNoGrupo = grupo.registros.filter((r) => r.ativo === true)
        const nomesAtivos = new Set(
          ativosNoGrupo.map((r) => tokensNome(similaresBase(r)).join(' ')),
        )
        if (ativosNoGrupo.length > 1 && nomesAtivos.size < ativosNoGrupo.length) {
          erros.push({
            grupoId: grupo.id,
            motivo: 'Duas fichas ATIVAS com o mesmo nome — escolha manualmente qual é o canônico',
          })
          continue
        }

        const naoDestino = grupo.registros.filter((r) => r.id !== destino.id)

        // 2. CRIA O ALIAS DE CADA DUPLICADO — é isto que migra as vendas.
        // Sem este passo a consolidação só inativa e deixa a venda órfã:
        // quem reescreve vendas.cliente é o hook clientes_alias_migrar.js.
        for (const r of naoDestino) {
          try {
            await pb.collection('clientes_alias').create({
              alias: (r.nome || '').trim(),
              favorecido: destino.id,
              filial: r.filial || '',
              ativo: true,
              origem: 'consolidacao',
            })
          } catch (eAlias) {
            // alias já existente é esperado em reprocessamento — não é erro
            const msgAlias = eAlias instanceof Error ? eAlias.message : String(eAlias)
            if (!/already|unique|409|já existe/i.test(msgAlias)) {
              console.error(`Erro ao criar alias de ${r.id}`, eAlias)
            }
          }
        }

        // 3. desativa os demais (DEPOIS do alias, para a migração ler o nome antigo)
        for (const r of naoDestino) {
          try {
            await pb.collection('fornecedores').update(r.id, { ativo: false })
            desativados += 1
          } catch (e) {
            // erro ao desativar um registro específico — registra mas segue
            console.error(`Erro ao desativar ${r.id}`, e)
          }
        }
        processados += 1
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Erro desconhecido'
        erros.push({ grupoId: grupo.id, motivo: msg })
      } finally {
        setProgresso((p) => ({ ...p, atual: p.atual + 1 }))
      }
    }

    setResultado({
      gruposProcessados: processados,
      registrosDesativados: desativados,
      erros,
    })
    setEstado('done')
    setEtapa(4)
    runningRef.current = false
  }, [grupos, gruposSelecionados, destinoPorGrupo])

  const resetar = useCallback(() => {
    setEstado('idle')
    setEtapa(1)
    setGrupos([])
    setGruposSelecionados(new Set())
    setDestinoPorGrupo({})
    setProgresso({ atual: 0, total: 0 })
    setResultado(null)
    setError(null)
  }, [])

  return {
    estado,
    etapa,
    grupos,
    gruposSelecionados,
    destinoPorGrupo,
    progresso,
    resultado,
    error,
    analisarDuplicatas,
    toggleGrupo,
    selecionarTodos,
    deselecionarTodos,
    setDestino,
    executarConsolidacao,
    resetar,
  }
}

export default useConsolidarFavorecidos
