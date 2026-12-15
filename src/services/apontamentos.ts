import pb from '@/lib/pocketbase/client'

/**
 * APONTAMENTOS DE RH — a antessala do extrato de pagamento.
 *
 * REGRA DO FÁBIO (07/12/2026):
 *
 *   "Os apontamentos são enviados mensalmente para a Contabilidade. Para
 *    pagamento no 5º dia útil de dezembro, a competência é Novembro/26."
 *
 *   Critérios do recorte — e só estes:
 *     • FILIAL
 *     • COMPETÊNCIA
 *     • FUNCIONÁRIO
 *     • FLAG de apontamento ativa
 *
 *   Não se procura a ocorrência na descrição. O que tem a flag É o
 *   apontamento; a classificação abaixo só dá nome à natureza (pela conta),
 *   nunca decide se o fato entra.
 *
 * DE ONDE VÊM OS FATOS (o que o RH apura hoje):
 *   • Caixa Diário com vale          → hoje manual; em breve flag automática
 *   • Cartão de Crédito (compras)    → /lancamentos com a flag
 *   • MarqPonto (Marq HR)            → faltas e atestados — fora do SIG
 *   • VT                             → extrato da competência anterior × dias
 *                                      trabalhados (desconta pago a maior/menor)
 *                                      e projeção de dias úteis (paga adiantado)
 *   • Prêmios e Bônus                → ocorrências e metas da competência apurada
 *
 * O extrato de pagamento é a SEGUNDA camada: aqui está o que se apura por
 * pessoa e competência, pronto para virar o extrato.
 */

export type DestinoApontamento = 'funcionario' | 'freelancer'
export type NaturezaFato = 'consumo' | 'fiado' | 'vale' | 'premio' | 'vt' | 'outro'

export interface FatoApontamento {
  id: string
  data: string
  /** Competência em que o fato ENTRA na folha (editada à mão) — vazia = mês do fato. */
  competencia_apuracao: string
  /** Mês em que o fato OCORREU, de data_competencia. */
  competencia_fato: string
  /** A que folha o fato pertence: a edição quando há, senão o mês do fato. */
  competencia: string
  /** true quando a folha difere do mês do fato (foi editada à mão). */
  competencia_editada: boolean
  natureza: NaturezaFato
  favorecido_id: string
  favorecido_nome: string
  filial: string
  conta_codigo: number | null
  conta_nome: string
  valor: number
  tipo: string
  descricao: string
  destino: DestinoApontamento | ''
}

export interface GrupoFuncionario {
  favorecido_id: string
  favorecido_nome: string
  destino: DestinoApontamento | ''
  total: number
  porNatureza: Record<NaturezaFato, number>
  fatos: FatoApontamento[]
}

export interface GrupoFilial {
  filial_id: string
  filial_nome: string
  total: number
  funcionarios: GrupoFuncionario[]
}

export interface LivroApontamentos {
  /** Competência do filtro (AAAA-MM). Vazia = todas. */
  competencia: string
  competencias: string[]
  total: number
  totalPessoas: number
  totalFatos: number
  filiais: GrupoFilial[]
}

export interface FiltroApontamentos {
  competencia?: string
  destino?: DestinoApontamento | 'todos'
}

/** Competência que se apura agora: o MÊS ANTERIOR (paga no 5º dia útil). */
export function competenciaDeApuracao(hoje = new Date()): string {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const MESES_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

/** "2026-11" -> "Nov/26". */
export function rotuloCompetencia(competencia: string): string {
  const m = String(competencia || '').match(/^(\d{4})-(\d{2})$/)
  if (!m) return competencia || '—'
  const mes = Number(m[2])
  if (mes < 1 || mes > 12) return competencia
  return `${MESES_PT[mes - 1]}/${m[1].slice(2)}`
}

/** Natureza pela CONTA — determinística e barata. Não decide entrada. */
function naturezaDaConta(codigo: number | null, nomeConta: string): NaturezaFato {
  const nome = (nomeConta || '').toLowerCase()
  if (codigo === 4100002 || nome.includes('vale-transporte')) return 'vt'
  if (codigo === 1000010 || nome.includes('vendas fiado')) return 'fiado'
  if (codigo === 2101104 || nome.includes('descontos e cortesias')) return 'consumo'
  if (codigo === 4100015 || nome.includes('prêmios e bônus') || nome.includes('premios e bonus')) {
    return 'premio'
  }
  return 'outro'
}

/**
 * Lê o livro: flag ativa, recortado por competência (e destino), agrupado
 * por FILIAL → FUNCIONÁRIO.
 */
export async function lerLivroApontamentos(
  filtro: FiltroApontamentos = {},
): Promise<LivroApontamentos> {
  const partes: string[] = ['aponta_folha = true', 'ativo = true']

  // COMPETÊNCIA DA FOLHA (Fábio, 07/12/2026) — DUAS DATAS, DOIS PAPÉIS:
  //
  //   `data_competencia`   = QUANDO O FATO OCORREU. Imutável, vem do lançamento.
  //   `competencia_apuracao` = EM QUAL FOLHA O FATO ENTRA. Opcional.
  //
  //   "a ocorrência de nov/26 (vale, por exemplo) pode receber a flag, mas
  //    mediante edição da competencia_apuracao pode constar para apontamento
  //    na folha de dez/26" — Fábio.
  //
  // Portanto: quem tem `competencia_apuracao` preenchida entra pela EDIÇÃO;
  // quem não tem entra pelo MÊS DO FATO. As duas condições se somam num OR.
  // Sem o OR, o fato editado para dez sumiria de nov E de dez.
  if (filtro.competencia && filtro.competencia.trim() !== '') {
    const comp = filtro.competencia.trim()
    const mesDoFato = `data_competencia >= '${comp}-01 00:00:00.000Z' && data_competencia <= '${comp}-31 23:59:59.999Z'`
    const editado = `competencia_apuracao = '${comp.replace(/'/g, "\\'")}'`
    const semEdicao = `(competencia_apuracao = '' || competencia_apuracao = null)`
    partes.push(`((${mesDoFato} && ${semEdicao}) || ${editado})`)
  }
  if (filtro.destino && filtro.destino !== 'todos') {
    partes.push(`aponta_folha_destino = '${filtro.destino}'`)
  }

  const nomesFilial = new Map<string, string>()
  try {
    const filiais = await pb.collection('filiais').getFullList({
      fields: 'id,nome',
      requestKey: null,
    })
    for (const f of filiais) nomesFilial.set(String(f.id), String(f.nome || f.id))
  } catch (err) {
    console.warn('[apontamentos] filiais:', err)
  }

  const registros = await pb.collection('lancamentos').getFullList({
    filter: partes.join(' && '),
    sort: '-data',
    expand: 'favorecido,conta',
    requestKey: null,
  })

  const fatos: FatoApontamento[] = registros.map((r) => {
    const fav = (r.expand?.favorecido || {}) as Record<string, unknown>
    const conta = (r.expand?.conta || {}) as Record<string, unknown>
    const codigo = conta.codigo != null ? Number(conta.codigo) : null
    const nomeConta = String(conta.nome || '')
    const valorRaw = typeof r.valor === 'number' ? r.valor : Number(r.valor || 0)
    const filialId = String(r.filial || '')

    // DUAS DATAS (ver comentário no filtro):
    //   competencia_fato    = mês em que o fato OCORREU (data_competencia)
    //   competencia_apuracao = mês da FOLHA, quando editado à mão
    //   competencia         = a que vale: a edição, senão o mês do fato
    const compFato = String(r.data_competencia || r.data || '').slice(0, 7)
    const compApuracao = String(r.competencia_apuracao || '').trim()
    const compFinal = compApuracao || compFato

    return {
      id: String(r.id),
      data: String(r.data || '').slice(0, 10),
      competencia_apuracao: compApuracao,
      competencia_fato: compFato,
      competencia: compFinal,
      competencia_editada: Boolean(compApuracao) && compApuracao !== compFato,
      natureza: naturezaDaConta(codigo, nomeConta),
      favorecido_id: String(r.favorecido || ''),
      favorecido_nome: String(fav.nome || ''),
      filial: nomesFilial.get(filialId) || filialId,
      conta_codigo: codigo,
      conta_nome: nomeConta,
      valor: Number.isNaN(valorRaw) ? 0 : valorRaw,
      tipo: String(r.tipo || ''),
      descricao: String(r.descricao || ''),
      destino: (String(r.aponta_folha_destino || '') as DestinoApontamento | '') || '',
    }
  })

  // Competências que JÁ têm apontamento — o seletor não inventa mês vazio.
  let competencias: string[] = []
  try {
    const todas = await pb.collection('lancamentos').getFullList({
      filter: 'aponta_folha = true && ativo = true',
      fields: 'data_competencia,competencia_apuracao',
      requestKey: null,
    })
    const set = new Set<string>()
    for (const t of todas) {
      const c =
        String(t.competencia_apuracao || '').trim() || String(t.data_competencia || '').slice(0, 7)
      if (c && /^\d{4}-\d{2}$/.test(c)) set.add(c)
    }
    competencias = Array.from(set).sort().reverse()
  } catch (err) {
    console.warn('[apontamentos] competências:', err)
  }

  const porFilial = new Map<string, Map<string, GrupoFuncionario>>()

  for (const f of fatos) {
    const filialKey = f.filial || '(sem filial)'
    if (!porFilial.has(filialKey)) porFilial.set(filialKey, new Map())
    const porFunc = porFilial.get(filialKey)!

    const funcKey = f.favorecido_id || `sem:${f.id}`
    let grupo = porFunc.get(funcKey)
    if (!grupo) {
      grupo = {
        favorecido_id: f.favorecido_id,
        favorecido_nome: f.favorecido_nome || '(sem favorecido)',
        destino: f.destino,
        total: 0,
        porNatureza: { consumo: 0, fiado: 0, vale: 0, premio: 0, vt: 0, outro: 0 },
        fatos: [],
      }
      porFunc.set(funcKey, grupo)
    }
    grupo.fatos.push(f)
    grupo.total += f.valor
    grupo.porNatureza[f.natureza] += f.valor
  }

  const filiais: GrupoFilial[] = Array.from(porFilial.entries())
    .map(([filialNome, mapa]) => {
      const funcionarios = Array.from(mapa.values()).sort((a, b) => b.total - a.total)
      return {
        filial_id: filialNome,
        filial_nome: filialNome,
        total: funcionarios.reduce((s, g) => s + g.total, 0),
        funcionarios,
      }
    })
    .sort((a, b) => b.total - a.total)

  return {
    competencia: filtro.competencia || '',
    competencias,
    total: fatos.reduce((s, f) => s + f.valor, 0),
    totalPessoas: new Set(fatos.map((f) => f.favorecido_id)).size,
    totalFatos: fatos.length,
    filiais,
  }
}

/** Conta rápida para o badge. */
export async function contarApontamentos(competencia?: string): Promise<number> {
  try {
    const partes = ['aponta_folha = true', 'ativo = true']
    if (competencia && competencia.trim()) {
      const c = competencia.trim()
      partes.push(
        `data_competencia >= '${c}-01 00:00:00.000Z' && data_competencia <= '${c}-31 23:59:59.999Z'`,
      )
    }
    const a = await pb.collection('lancamentos').getList(1, 1, {
      filter: partes.join(' && '),
      fields: 'id',
      requestKey: null,
    })
    return a.totalItems
  } catch (err) {
    console.error('[contarApontamentos]', err)
    return 0
  }
}
