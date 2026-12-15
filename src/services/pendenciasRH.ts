import pb from '@/lib/pocketbase/client'
import { normalizarNomeCliente } from '@/services/clientesAlias'

/**
 * Serviço das Pendências de RH.
 *
 * POR QUE EXISTE (Fábio, 06/12/2026):
 * A aba "Revisar Duplicatas" varre a base inteira e devolve 292 pares, dos quais
 * 96,6% são ruído e os 10 de "confiança alta" são TODOS falsos (mesmo telefone
 * + sobrenome diferente = casal/família). Mistura dois públicos diferentes.
 *
 * Esta aba trata SÓ o que bloqueia folha e consumo: grafia que o import trouxe,
 * sem alias, que impede a venda de apontar para uma PESSOA.
 *
 * MEDIÇÃO QUE GUIOU O DESENHO (06/12, base real — 38 grafias, 546 vendas):
 *   A) 13 grafias / 199 vendas — a grafia É o nome exato de um cadastro ATIVO.
 *      Não é pendência: a venda já aponta para a pessoa certa. É cosmético.
 *   B)  8 grafias /  92 vendas — existe cadastro com esse nome, mas INATIVO.
 *   C) 17 grafias / 317 vendas — NÃO existe cadastro. É cadastro a criar.
 */

export type SituacaoRH = 'sem-canonico' | 'canonico-inativo' | 'resolver'

export type PendenciaRH = {
  id: string
  pessoaId: string
  pessoaNome: string
  pessoaAtiva: boolean
  isFuncionario: boolean
  grafias: Array<{ grafia: string; vendas: number }>
  totalVendas: number
  situacao: SituacaoRH
  sugestao?: { id: string; nome: string; ativo: boolean }
}

export type PendenciaRHResultado = {
  pendencias: PendenciaRH[]
  totalVendas: number
  totalGrafias: number
  cosmeticas: { grafias: number; vendas: number }
}

/**
 * Remove SÓ o parêntese de categoria — "(Func)", "(funcionário)", "(entregador)".
 *
 * NÃO remover qualquer parêntese: `Brenda (Henrique Santos Borges)` usa o
 * parêntese para carregar o SOBRENOME. Removendo tudo, ela vira "Brenda" e
 * casa com o primeiro "Brenda" da base — vínculo inventado, 2 vendas de uma
 * pessoa qualquer atribuídas a outra. Medido em 07/12 antes de aplicar.
 */
function semParenteses(nome: string): string {
  return String(nome || '')
    .replace(/\((funci|func|funcion|entreg)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function chaveNome(nome: string): string {
  return normalizarNomeCliente(semParenteses(nome))
}

function ehGrafiaDeCadastro(nome: string): boolean {
  return /\((funci|func|funcion|entreg)/i.test(nome)
}

export async function listarPendenciasRH(): Promise<PendenciaRHResultado> {
  const [favorecidos, vendas, aliases] = await Promise.all([
    pb.collection('fornecedores').getFullList<{
      id: string
      nome: string
      ativo: boolean
      isFuncionario?: boolean
    }>({ fields: 'id,nome,ativo,isFuncionario', requestKey: null }),
    pb.collection('vendas').getFullList<{ cliente: string }>({
      filter: 'cliente ~ "(Funci" || cliente ~ "(Func" || cliente ~ "(func" || cliente ~ "(entreg"',
      fields: 'cliente',
      requestKey: null,
    }),
    pb.collection('clientes_alias').getFullList<{ alias: string }>({
      filter: 'ativo = true',
      fields: 'alias',
      requestKey: null,
    }),
  ])

  const comAlias = new Set(aliases.map((a) => String(a.alias || '').trim()))

  const porChave = new Map<string, typeof favorecidos>()
  for (const f of favorecidos) {
    const k = chaveNome(f.nome)
    if (!k) continue
    const arr = porChave.get(k) || []
    arr.push(f)
    porChave.set(k, arr)
  }

  const nomesAtivos = new Set(
    favorecidos.filter((f) => f.ativo === true).map((f) => String(f.nome || '').trim()),
  )

  const vendasPorGrafia = new Map<string, number>()
  for (const v of vendas) {
    const g = String(v.cliente || '').trim()
    if (!g || comAlias.has(g)) continue
    vendasPorGrafia.set(g, (vendasPorGrafia.get(g) || 0) + 1)
  }

  const agrupado = new Map<string, PendenciaRH>()
  let cosmeticasGrafias = 0
  let cosmeticasVendas = 0

  for (const [grafia, qtd] of vendasPorGrafia) {
    if (!ehGrafiaDeCadastro(grafia)) continue

    // A) a grafia é o nome exato de um cadastro ativo → não é pendência
    if (nomesAtivos.has(grafia)) {
      cosmeticasGrafias += 1
      cosmeticasVendas += qtd
      continue
    }

    const k = chaveNome(grafia)
    if (!k) continue
    const fichas = porChave.get(k) || []
    const ativas = fichas.filter((f) => f.ativo === true)

    let situacao: SituacaoRH = 'resolver'
    if (fichas.length === 0) situacao = 'sem-canonico'
    else if (ativas.length === 0) situacao = 'canonico-inativo'

    const pessoa = ativas[0] || fichas[0]

    const existente = agrupado.get(k)
    if (existente) {
      existente.grafias.push({ grafia, vendas: qtd })
      existente.totalVendas += qtd
      continue
    }

    const p: PendenciaRH = {
      id: k,
      pessoaId: pessoa?.id || '',
      pessoaNome: semParenteses(pessoa?.nome || grafia),
      pessoaAtiva: pessoa?.ativo === true,
      isFuncionario: pessoa?.isFuncionario === true,
      grafias: [{ grafia, vendas: qtd }],
      totalVendas: qtd,
      situacao,
    }

    // Sugestão: quando a grafia não tem cadastro ATIVO, procurar um cadastro
    // ativo com os mesmos dois primeiros nomes. É SÓ sugestão — a tela manda
    // confirmar e nunca liga sozinho.
    if (situacao === 'sem-canonico' || situacao === 'canonico-inativo') {
      const toks = k.split(' ')
      if (toks.length >= 2) {
        const sugestao = favorecidos.find((f) => {
          if (f.ativo !== true) return false
          const ft = chaveNome(f.nome).split(' ')
          return ft.length >= 2 && ft[0] === toks[0] && ft[1] === toks[1]
        })
        if (sugestao && sugestao.id !== pessoa?.id) {
          p.sugestao = { id: sugestao.id, nome: sugestao.nome, ativo: true }
        }
      }
    }

    agrupado.set(k, p)
  }

  const ordem: Record<SituacaoRH, number> = {
    'sem-canonico': 0,
    'canonico-inativo': 1,
    resolver: 2,
  }

  const pendencias = Array.from(agrupado.values())
    .map((p) => ({ ...p, grafias: [...p.grafias].sort((a, b) => b.vendas - a.vendas) }))
    .sort((a, b) => {
      const d = ordem[a.situacao] - ordem[b.situacao]
      return d !== 0 ? d : b.totalVendas - a.totalVendas
    })

  return {
    pendencias,
    totalVendas: pendencias.reduce((s, p) => s + p.totalVendas, 0),
    totalGrafias: pendencias.reduce((s, p) => s + p.grafias.length, 0),
    cosmeticas: { grafias: cosmeticasGrafias, vendas: cosmeticasVendas },
  }
}

/**
 * Resolve UMA pendência criando o alias das grafias para o canônico escolhido.
 * O alias é o gatilho: `clientes_alias_migrar.js` roda no after-create e
 * reescreve vendas.cliente e lançamentos.favorecido. Não reimplementamos nada.
 */
export async function resolverPendenciaRH(
  pendencia: PendenciaRH,
  canonicoId?: string,
): Promise<{ aliasesCriados: number; falhas: string[] }> {
  const destino = canonicoId || pendencia.pessoaId
  if (!destino) {
    return { aliasesCriados: 0, falhas: ['Nenhum cadastro canônico definido'] }
  }

  const falhas: string[] = []
  let criados = 0

  for (const g of pendencia.grafias) {
    try {
      await pb.collection('clientes_alias').create({
        alias: g.grafia.trim(),
        alias_norm: normalizarNomeCliente(g.grafia),
        favorecido: destino,
        filial: '',
        origem: 'pendencia-rh',
        ativo: true,
      })
      criados += 1
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!/already|unique|409|já existe/i.test(msg)) falhas.push(`${g.grafia}: ${msg}`)
    }
  }

  return { aliasesCriados: criados, falhas }
}

/** Cadastros ativos para o seletor de canônico. */
export async function buscarCanonicosAtivos(
  termo: string,
): Promise<Array<{ id: string; nome: string; isFuncionario: boolean }>> {
  const t = termo.trim()
  if (t.length < 2) return []
  const filtro = `ativo = true && nome ~ "${t.replace(/"/g, '')}"`
  const res = await pb.collection('fornecedores').getList(1, 20, {
    filter: filtro,
    sort: 'nome',
    fields: 'id,nome,isFuncionario',
    requestKey: null,
  })
  return res.items.map((r) => ({
    id: r.id,
    nome: String(r.nome || ''),
    isFuncionario: r.isFuncionario === true,
  }))
}
