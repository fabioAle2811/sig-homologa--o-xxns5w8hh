import pb from '@/lib/pocketbase/client'
import type {
  Caixa,
  CaixaFilial,
  MovimentacaoCaixa,
  ContagemNotaRecord,
  AberturaCaixaInput,
  FechamentoCaixaInput,
  NovaMovimentacaoInput,
  DenominacaoNota,
  PerfilCaixa,
  VendaDinheiroDia,
  ContaCaixa,
} from '@/types/caixa'
import { DENOMINACOES_NOTAS, CONTA_ADIANTAMENTO } from '@/types/caixa'

/** Perfis (tipos_favorecido) que podem receber saída de caixa. */
const PERFIS_CX_IDS = {
  freelancer: '5e96i8evqbgjz1s',
  funcionario: 'sb5ocl0aho8fzno',
  generico: 'iv33n6l5nfa55b9',
} as const

/** O PocketBase devolve data como "2026-12-08 00:00:00.000Z" (espaco, nao "T"). */
export const diaDeData = (valor?: string): string => {
  if (!valor) return ''
  return String(valor).split(/[T ]/)[0]
}

/** Hora de um timestamp do PocketBase, em HH:MM. */
export const horaDeData = (valor?: string): string => {
  if (!valor) return ''
  const m = String(valor).match(/[T ](\d{2}):(\d{2})/)
  return m ? `${m[1]}:${m[2]}` : ''
}

/** Data de hoje em BRT no formato YYYY-MM-DD (sem deslocar por UTC). */
export const hojeBRT = (): string => {
  const agora = new Date()
  const brt = new Date(agora.getTime() - 3 * 60 * 60 * 1000)
  return brt.toISOString().slice(0, 10)
}

const diaDaSemana = (iso: string): number => {
  const [a, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay()
}

/**
 * Ultimo dia em que a loja abriu antes da data do caixa.
 * As unidades NAO abrem as segundas-feiras (so feriado/vespera).
 */
export const ultimoDiaAberto = (dataCaixa: string): string => {
  const [a, m, d] = dataCaixa.split('-').map(Number)
  let cursor = new Date(Date.UTC(a, m - 1, d))
  for (let i = 0; i < 7; i++) {
    cursor = new Date(cursor.getTime() - 24 * 60 * 60 * 1000)
    const iso = cursor.toISOString().slice(0, 10)
    if (diaDaSemana(iso) !== 1) return iso
  }
  return dataCaixa
}

export const caixaService = {
  normalizeCaixa(record: Caixa): Caixa {
    const filialNome = record.expand?.filial?.nome || record.filialNome || ''
    return { ...record, filialNome }
  },

  async getOpenSession(filial: CaixaFilial): Promise<Caixa | null> {
    try {
      const records = await pb.collection<Caixa>('caixas').getList(1, 1, {
        filter: `filial = "${filial}" && status = "aberto"`,
        sort: '-created',
        expand: 'operador,filial',
      })
      if (!records.items[0]) return null
      return this.normalizeCaixa(records.items[0])
    } catch (err) {
      console.error('[caixaService.getOpenSession error]', err)
      throw err
    }
  },

  async getCaixaById(id: string): Promise<Caixa> {
    const record = await pb.collection<Caixa>('caixas').getOne(id, {
      expand: 'operador,filial',
    })
    return this.normalizeCaixa(record)
  },

  async getLatestClosedSession(filial: CaixaFilial): Promise<Caixa | null> {
    try {
      const records = await pb.collection<Caixa>('caixas').getList(1, 1, {
        filter: `filial = "${filial}" && status = "fechado"`,
        sort: '-data,-created',
        expand: 'operador,filial',
      })
      if (!records.items[0]) return null
      return this.normalizeCaixa(records.items[0])
    } catch {
      return null
    }
  },

  /**
   * Lista as sessões de caixa de uma filial (abertas e fechadas), mais
   * recentes primeiro. É o que alimenta o seletor de sessão do cabeçalho —
   * sem isso não havia como consultar um caixa de outro dia.
   */
  async listSessoes(filial: CaixaFilial, limite = 60): Promise<Caixa[]> {
    try {
      const records = await pb.collection<Caixa>('caixas').getList(1, limite, {
        filter: `filial = "${filial}"`,
        sort: '-data,-created',
        expand: 'operador,filial',
      })
      return records.items.map((r) => this.normalizeCaixa(r))
    } catch (err) {
      console.error('[caixaService.listSessoes error]', err)
      return []
    }
  },

  async abrirCaixa(input: AberturaCaixaInput): Promise<Caixa> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Usuário não autenticado.')

    const existing = await this.getOpenSession(input.filial)
    if (existing) throw new Error('Já existe um caixa aberto para esta filial.')

    let grandTotal = 0
    for (const d of DENOMINACOES_NOTAS) {
      const qty = input.notas[d] ?? 0
      if (!Number.isInteger(qty) || qty < 0) {
        throw new Error(
          'Todas as quantidades de notas devem ser números inteiros maiores ou iguais a zero.',
        )
      }
      grandTotal += Number(d) * qty
    }

    if (grandTotal <= 0) {
      throw new Error('O valor total da contagem inicial deve ser maior que zero.')
    }

    const caixaCreated = await pb.collection<Caixa>('caixas').create(
      {
        filial: input.filial,
        data: input.data,
        status: 'aberto',
        saldo_inicial: grandTotal,
        operador: userId,
        observacao: input.observacao || '',
      },
      { expand: 'operador,filial' },
    )
    const caixaRecord = this.normalizeCaixa(caixaCreated)

    const promises: Promise<ContagemNotaRecord>[] = []
    for (const d of DENOMINACOES_NOTAS) {
      const qty = input.notas[d] ?? 0
      promises.push(
        pb.collection<ContagemNotaRecord>('contagem_notas').create({
          caixa: caixaRecord.id,
          tipo: 'abertura',
          denominacao: d,
          quantidade: qty,
          criado_por: userId,
        }),
      )
    }

    try {
      await Promise.all(promises)
    } catch (err) {
      console.error('[caixaService.abrirCaixa contagem_notas error]', err)
    }

    return caixaRecord
  },

  async listMovimentacoes(caixaId: string): Promise<MovimentacaoCaixa[]> {
    try {
      return await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').getFullList({
        filter: `caixa = "${caixaId}"`,
        sort: 'data,created',
        expand: 'caixa.filial,plano_conta,fornecedor,conta_pagamento,criado_por',
      })
    } catch (err) {
      console.error('[caixaService.listMovimentacoes error]', err)
      throw err
    }
  },

  async criarMovimentacao(input: NovaMovimentacaoInput): Promise<MovimentacaoCaixa> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Usuário não autenticado.')

    const sessao = await pb.collection<Caixa>('caixas').getOne(input.caixa)
    if (sessao.status !== 'aberto') {
      throw new Error('O caixa está fechado. Abra o caixa para lançar movimentações.')
    }

    if (input.valor <= 0) {
      throw new Error('O valor da movimentação deve ser maior que zero.')
    }

    const payload: Record<string, unknown> = {
      caixa: input.caixa,
      tipo: input.tipo,
      valor: input.valor,
      descricao: input.descricao.trim(),
      data: input.data,
      plano_conta: input.plano_conta || null,
      fornecedor: input.fornecedor || null,
      conta_pagamento: input.conta_pagamento || null,
      codigo_pedido: input.codigo_pedido ? input.codigo_pedido.trim() : '',
      status: 'pendente',
      criado_por: userId,
    }
    if (input.perfil_destino) payload.perfil_destino = input.perfil_destino

    return await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').create(payload, {
      expand: 'plano_conta,fornecedor,conta_pagamento,criado_por',
    })
  },

  /**
   * Edita uma movimentação de um caixa AINDA ABERTO.
   * Caixa fechado é histórico: não se edita.
   */
  async atualizarMovimentacao(
    id: string,
    input: Partial<NovaMovimentacaoInput>,
  ): Promise<MovimentacaoCaixa> {
    const atual = await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').getOne(id, {
      expand: 'caixa',
    })
    if (atual.expand?.caixa && atual.expand.caixa.status !== 'aberto') {
      throw new Error(
        'O caixa está fechado. Movimentações de caixa fechado não podem ser editadas.',
      )
    }
    if (input.valor !== undefined && input.valor <= 0) {
      throw new Error('O valor da movimentação deve ser maior que zero.')
    }

    const payload: Record<string, unknown> = {}
    if (input.valor !== undefined) payload.valor = input.valor
    if (input.descricao !== undefined) payload.descricao = input.descricao.trim()
    if (input.plano_conta !== undefined) payload.plano_conta = input.plano_conta || null
    if (input.fornecedor !== undefined) payload.fornecedor = input.fornecedor || null
    if (input.perfil_destino !== undefined) payload.perfil_destino = input.perfil_destino || null
    if (input.codigo_pedido !== undefined) {
      payload.codigo_pedido = input.codigo_pedido ? input.codigo_pedido.trim() : ''
    }
    // A data NÃO é editável: é sempre a data da sessão do caixa.

    return await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').update(id, payload, {
      expand: 'plano_conta,fornecedor,conta_pagamento,criado_por',
    })
  },

  /**
   * Exclui uma movimentação de um caixa AINDA ABERTO.
   */
  async excluirMovimentacao(id: string): Promise<void> {
    const atual = await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').getOne(id, {
      expand: 'caixa',
    })
    if (atual.expand?.caixa && atual.expand.caixa.status !== 'aberto') {
      throw new Error(
        'O caixa está fechado. Movimentações de caixa fechado não podem ser excluídas.',
      )
    }
    await pb.collection('movimentacoes_caixa').delete(id)
  },

  async fecharCaixa(input: FechamentoCaixaInput): Promise<Caixa> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Usuário não autenticado.')

    let totalContado = 0
    const promises: Promise<ContagemNotaRecord>[] = []
    for (const d of DENOMINACOES_NOTAS) {
      const qty = input.notas[d] ?? 0
      totalContado += Number(d) * qty
      promises.push(
        pb.collection<ContagemNotaRecord>('contagem_notas').create({
          caixa: input.caixaId,
          tipo: 'fechamento',
          denominacao: d,
          quantidade: qty,
          criado_por: userId,
        }),
      )
    }
    await Promise.all(promises)

    const updated = await pb.collection<Caixa>('caixas').update(
      input.caixaId,
      {
        status: 'fechado',
        observacao: input.observacao || '',
        saldo_contado: totalContado,
      },
      { expand: 'operador,filial' },
    )
    return this.normalizeCaixa(updated)
  },

  async listContagensNotas(caixaId: string): Promise<ContagemNotaRecord[]> {
    return await pb.collection<ContagemNotaRecord>('contagem_notas').getFullList({
      filter: `caixa = "${caixaId}"`,
      sort: 'tipo,denominacao',
    })
  },

  /**
   * Vendas em DINHEIRO do ultimo dia em que a loja abriu.
   * SOMENTE EXIBICAO: nao entram no saldo do caixa, porque o valor em especie
   * ja esta contemplado na contagem de abertura. Paliativo ate a API.
   */
  async vendasDinheiroDoDia(dataCaixa: string, filialId: string): Promise<VendaDinheiroDia> {
    const dia = ultimoDiaAberto(dataCaixa)
    const inicio = `${dia} 00:00:00.000Z`
    const fim = `${dia} 23:59:59.999Z`
    try {
      const registros = await pb.collection('vendas').getFullList({
        filter:
          `ativo = true && modalidade = "Dinheiro" && filial = "${filialId}" ` +
          `&& data >= "${inicio}" && data <= "${fim}"`,
        sort: 'hora',
        fields: 'id,valor,numero_pedido,hora,canal,modalidade,cliente',
      })
      const itens = registros.map((r) => {
        const rec = r as unknown as {
          id: string
          valor: number
          numero_pedido: string
          hora: string
          canal: string
          modalidade: string
          cliente: string
        }
        return {
          id: rec.id,
          numero_pedido: rec.numero_pedido || '',
          hora: rec.hora || '',
          valor: Number(rec.valor || 0),
          canal: rec.canal || '',
          modalidade: rec.modalidade || '',
          cliente: rec.cliente || '',
        }
      })
      return {
        data: dia,
        total: itens.reduce((s, i) => s + i.valor, 0),
        quantidade: itens.length,
        itens,
      }
    } catch (err) {
      console.error('[caixaService.vendasDinheiroDoDia error]', err)
      return { data: dia, total: 0, quantidade: 0, itens: [] }
    }
  },

  /**
   * Favorecidos que podem receber saida de caixa.
   *
   * Regua (Fábio, 09/12/2026): quem NAO PRESTA MAIS SERVICO continua com o
   * cadastro ATIVO (precisa receber lançamento e edição de dados), mas nao
   * deve poluir o caixa. O controle e o toggle `caixa_diario` no cadastro
   * do Favorecido — mesmo recurso do Plano Gerencial.
   * Fallback: quando o cadastro ainda nao tem a flag definida (null),
   * vale o criterio de ATIVIDADE (movimento recente ou admissao na janela).
   */
  async listFavorecidosCaixa(): Promise<
    { id: string; nome: string; perfil: PerfilCaixa; exclusivoCaixa: boolean }[]
  > {
    try {
      const ids = Object.values(PERFIS_CX_IDS).filter((p) => p !== PERFIS_CX_IDS.generico)
      const filtro = ids.map((i) => `perfis ~ "${i}"`).join(' || ')
      const registros = await pb.collection('fornecedores').getFullList({
        filter: `ativo = true && (${filtro})`,
        sort: 'nome',
        fields: 'id,nome,perfis,exclusivo_caixa,data_admissao,created,caixa_diario',
        requestKey: null,
      })

      const pessoas = registros.map((r) => {
        const rec = r as unknown as {
          id: string
          nome: string
          perfis?: string[]
          exclusivo_caixa?: boolean
          data_admissao?: string
          created?: string
          caixa_diario?: boolean | null
        }
        const perfis = rec.perfis || []
        const perfil: PerfilCaixa = perfis.includes(PERFIS_CX_IDS.funcionario)
          ? 'funcionario'
          : 'freelancer'
        return {
          id: rec.id,
          nome: rec.nome,
          perfil,
          exclusivoCaixa: Boolean(rec.exclusivo_caixa),
          caixaDiario: rec.caixa_diario,
          desde: diaDeData(rec.data_admissao) || diaDeData(rec.created),
        }
      })

      // Flag definida manda. Só o que está `null` (cadastro novo) cai no fallback.
      const semFlag = pessoas.filter((p) => p.caixaDiario === null || p.caixaDiario === undefined)
      let liberadosPorAtividade = new Set<string>()
      if (semFlag.length) {
        const comMovimento = await this.ultimoMovimentoPorPessoa(semFlag.map((p) => p.id))
        const limite = new Date()
        limite.setDate(limite.getDate() - 90)
        const limiteIso = limite.toISOString().slice(0, 10)
        liberadosPorAtividade = new Set(
          semFlag
            .filter((p) => comMovimento.has(p.id) || (p.desde && p.desde >= limiteIso))
            .map((p) => p.id),
        )
      }

      const visiveis = pessoas.filter((p) => {
        if (p.caixaDiario === true) return true
        if (p.caixaDiario === false) return false
        return liberadosPorAtividade.has(p.id)
      })

      // Generico entra sempre: e a pessoa de servico do proprio caixa.
      const genericos = await pb.collection('fornecedores').getFullList({
        filter: `ativo = true && perfis ~ "${PERFIS_CX_IDS.generico}"`,
        sort: 'nome',
        fields: 'id,nome,exclusivo_caixa',
        requestKey: null,
      })

      const resultado = [
        ...visiveis.map((p) => ({
          id: p.id,
          nome: p.nome,
          perfil: p.perfil,
          exclusivoCaixa: p.exclusivoCaixa,
        })),
        ...genericos.map((g) => {
          const rec = g as unknown as { id: string; nome: string; exclusivo_caixa?: boolean }
          return {
            id: rec.id,
            nome: rec.nome,
            perfil: 'generico' as PerfilCaixa,
            exclusivoCaixa: Boolean(rec.exclusivo_caixa),
          }
        }),
      ]

      return resultado.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    } catch (err) {
      console.error('[caixaService.listFavorecidosCaixa error]', err)
      return []
    }
  },

  /**
   * Ultima data de lancamento por favorecido nas contas que marcam
   * presenca de pessoa (fallback quando a flag ainda nao foi definida).
   */
  async ultimoMovimentoPorPessoa(pessoaIds: string[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>()
    if (!pessoaIds.length) return mapa
    const CODIGOS = [1000010, 4100001, 4100002, 4100025, 4100015]
    try {
      const contas = await pb.collection('plano_contas_itens').getFullList({
        filter: CODIGOS.map((c) => `codigo = ${c}`).join(' || '),
        fields: 'id,codigo',
      })
      const contaIds = contas.map((c) => (c as unknown as { id: string }).id)
      if (!contaIds.length) return mapa

      const bloco = 40
      for (let i = 0; i < pessoaIds.length; i += bloco) {
        const grupo = pessoaIds.slice(i, i + bloco)
        const filtroPessoa = grupo.map((p) => `favorecido = "${p}"`).join(' || ')
        const filtroConta = contaIds.map((c) => `conta = "${c}"`).join(' || ')
        const registros = await pb.collection('lancamentos').getFullList({
          filter: `ativo = true && (${filtroPessoa}) && (${filtroConta})`,
          fields: 'favorecido,data',
          requestKey: null,
        })
        for (const r of registros) {
          const rec = r as unknown as { favorecido: string; data: string }
          if (!rec.favorecido) continue
          const d = diaDeData(rec.data)
          const atual = mapa.get(rec.favorecido)
          if (d && (!atual || d > atual)) mapa.set(rec.favorecido, d)
        }
      }
    } catch (err) {
      console.error('[caixaService.ultimoMovimentoPorPessoa error]', err)
    }
    return mapa
  },

  /** Contas habilitadas para o Caixa Diário (flag caixa_diario no plano). */
  async listContasCaixa(): Promise<ContaCaixa[]> {
    try {
      const registros = await pb.collection('plano_contas_itens').getFullList({
        filter: 'ativo = true && caixa_diario = true',
        sort: 'codigo',
        fields: 'id,codigo,nome,conta_pai_nome,chave_nome',
        requestKey: null,
      })
      return registros.map((r) => {
        const rec = r as unknown as {
          id: string
          codigo: number
          nome: string
          conta_pai_nome?: string
          chave_nome?: string
        }
        return {
          id: rec.id,
          codigo: rec.codigo,
          nome: rec.nome,
          grupo: rec.conta_pai_nome || rec.chave_nome || 'Outros',
        }
      })
    } catch (err) {
      console.error('[caixaService.listContasCaixa error]', err)
      return []
    }
  },

  /** Conta de adiantamento (4800016) para vale CLT / freela. */
  async contaAdiantamento(): Promise<{ id: string; codigo: number; nome: string } | null> {
    try {
      const lista = await pb.collection('plano_contas_itens').getFullList({
        filter: `ativo = true && codigo = ${CONTA_ADIANTAMENTO}`,
        fields: 'id,codigo,nome',
      })
      const r = lista[0] as unknown as { id: string; codigo: number; nome: string } | undefined
      return r ? { id: r.id, codigo: r.codigo, nome: r.nome } : null
    } catch {
      return null
    }
  },

  async listContasPagamentoAtivas(): Promise<{ id: string; nome: string; tipo: string }[]> {
    try {
      const registros = await pb.collection('contas_pagamento').getFullList({
        filter: 'ativo = true',
        sort: 'nome',
        fields: 'id,nome,tipo',
      })
      return registros.map((r) => {
        const rec = r as unknown as { id: string; nome: string; tipo: string }
        return { id: rec.id, nome: rec.nome, tipo: rec.tipo }
      })
    } catch (err) {
      console.error('[caixaService.listContasPagamentoAtivas error]', err)
      return []
    }
  },
}
