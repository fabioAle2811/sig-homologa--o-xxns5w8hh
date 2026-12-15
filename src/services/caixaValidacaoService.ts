import pb from '@/lib/pocketbase/client'
import { createLancamento } from '@/services/lancamentos'
import type { MovimentacaoCaixa, TipoMovimentacaoCaixa } from '@/types/caixa'
import type { TipoLancamento, LancamentoCreate } from '@/types/lancamentos'

/**
 * Determina o tipo de lançamento financeiro ("Debito" ou "Credito")
 * de acordo com o tipo da movimentação do caixa:
 * - "Debito": pagamento_freelancer, pagamento_servico, compra_insumo, sangria, transferencia_conta
 * - "Credito": entrada_pedido, outra_entrada, suprimento_troco
 */
export function getTipoLancamentoFromMovimentacao(tipo: TipoMovimentacaoCaixa): TipoLancamento {
  switch (tipo) {
    case 'entrada_pedido':
    case 'outra_entrada':
    case 'suprimento_troco':
      return 'Credito'
    case 'pagamento_freelancer':
    case 'pagamento_servico':
    case 'compra_insumo':
    case 'sangria':
    case 'transferencia_conta':
    default:
      return 'Debito'
  }
}

export interface AprovarMovimentacaoResult {
  lancamentoId: string
  movimentacao: MovimentacaoCaixa
}

export const caixaValidacaoService = {
  /**
   * Busca todas as movimentações pendentes de validação,
   * expandindo caixa, plano_conta, fornecedor, conta_pagamento e criado_por.
   * Ordena por data decrescente.
   */
  async listMovimentacoesPendentes(): Promise<MovimentacaoCaixa[]> {
    try {
      const records = await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').getFullList({
        filter: 'status = "pendente"',
        sort: '-data,-created',
        expand: 'caixa.filial,plano_conta,fornecedor,conta_pagamento,criado_por',
        requestKey: null,
      })
      return records
    } catch (err) {
      console.error('[caixaValidacaoService.listMovimentacoesPendentes error]', err)
      throw new Error('Não foi possível carregar as movimentações pendentes. Tente novamente.')
    }
  },

  /**
   * Aprova uma movimentação de caixa:
   * 1. Cria o lançamento correspondente via createLancamento() com o mapeamento exato:
   *    - data: a data da movimentação
   *    - conta: o id do plano_conta da movimentação
   *    - filial: a filial do caixa relacionado
   *    - valor: o valor da movimentação
   *    - tipo: "Debito" para pagamentos, compra, sangria e transferencia; "Credito" para entradas e troco
   *    - descricao: a descricao da movimentação
   *    - conciliado: false
   *    - aguardando_aprovacao: false
   *    - origem_importacao: "caixa"
   *    - favorecido: o id do fornecedor quando presente, omitido caso contrário
   *    - conta_pagamento: o id da conta_pagamento quando presente, omitido caso contrário
   *    - documento: o codigo_pedido quando presente, omitido caso contrário
   * 2. Somente após sucesso de createLancamento, atualiza a movimentacao para status="aprovado"
   *    e seta lancamento_id com o id retornado.
   * 3. Se createLancamento falhar, mantém a movimentação pendente e não atualiza nada.
   */
  async aprovarMovimentacao(movimentacao: MovimentacaoCaixa): Promise<AprovarMovimentacaoResult> {
    // Validação de plano de conta obrigatório para criar lançamento financeiro
    if (!movimentacao.plano_conta) {
      throw new Error(
        'A movimentação precisa de um plano de contas para ser lançada no financeiro.',
      )
    }

    // Identificar e resolver o nome da filial a partir do registro expandido
    // Para o createLancamento, filial continua sendo um select de texto com o nome da filial
    let filialNome = ''

    // 1. Tentar pegar do expand direto (caixa.filial onde filial é a coleção expandida)
    const caixaExpand = movimentacao.expand?.caixa as
      | {
          id: string
          filial?: string | { id: string; nome: string }
          expand?: { filial?: { id: string; nome: string } }
        }
      | undefined

    if (caixaExpand?.expand?.filial?.nome) {
      filialNome = caixaExpand.expand.filial.nome
    } else if (
      caixaExpand?.filial &&
      typeof caixaExpand.filial === 'object' &&
      'nome' in caixaExpand.filial &&
      (caixaExpand.filial as { nome: string }).nome
    ) {
      filialNome = (caixaExpand.filial as { nome: string }).nome
    }

    // 2. Se ainda não resolveu o nome e temos o id da filial ou caixa, busca no banco
    if (!filialNome && movimentacao.caixa) {
      try {
        const cx = await pb.collection('caixas').getOne(movimentacao.caixa, {
          expand: 'filial',
          requestKey: null,
        })
        const cxFilialExpand = cx.expand?.filial as { id: string; nome: string } | undefined
        if (cxFilialExpand?.nome) {
          filialNome = cxFilialExpand.nome
        } else if (cx.filial) {
          const filialRec = await pb.collection('filiais').getOne(cx.filial, {
            fields: 'id,nome',
            requestKey: null,
          })
          if (filialRec?.nome) {
            filialNome = filialRec.nome
          }
        }
      } catch (e) {
        console.warn(
          '[caixaValidacaoService] Falha ao resolver nome da filial do caixa, usando fallback:',
          e,
        )
      }
    }

    // Fallback defensivo: se não achou ou vazio, usa Santo Disco como padrão
    if (!filialNome) {
      filialNome = 'Santo Disco'
    }

    // Normaliza Spazio Santo Disco -> Spazio se necessário para compatibilidade com lancamentos.filial
    if (filialNome === 'Spazio Santo Disco') {
      filialNome = 'Spazio'
    }

    const tipoLancamento = getTipoLancamentoFromMovimentacao(movimentacao.tipo)

    const payload: LancamentoCreate = {
      data: movimentacao.data,
      conta: movimentacao.plano_conta,
      filial: filialNome,
      valor: movimentacao.valor,
      tipo: tipoLancamento,
      descricao: movimentacao.descricao,
      conciliado: false,
      aguardando_aprovacao: false,
      origem_importacao: 'caixa',
      ...(movimentacao.fornecedor ? { favorecido: movimentacao.fornecedor } : {}),
      ...(movimentacao.conta_pagamento ? { conta_pagamento: movimentacao.conta_pagamento } : {}),
      ...(movimentacao.codigo_pedido?.trim()
        ? { documento: movimentacao.codigo_pedido.trim() }
        : {}),
    }

    // 1. Criar lançamento real no financeiro
    const novoLancamento = await createLancamento(payload)

    // 2. Atualizar status da movimentação para aprovado
    try {
      const updatedMov = await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').update(
        movimentacao.id,
        {
          status: 'aprovado',
          lancamento_id: novoLancamento.id,
        },
        {
          expand: 'caixa.filial,plano_conta,fornecedor,conta_pagamento,criado_por',
          requestKey: null,
        },
      )

      return {
        lancamentoId: novoLancamento.id,
        movimentacao: updatedMov,
      }
    } catch (updateErr) {
      console.error(
        `[caixaValidacaoService] Lançamento ${novoLancamento.id} foi criado, mas falhou ao atualizar movimentação ${movimentacao.id}:`,
        updateErr,
      )
      // Repassa erro para a camada superior com instrução
      throw new Error(
        'O lançamento foi gerado, mas houve uma falha ao atualizar o status da movimentação.',
      )
    }
  },

  /**
   * Rejeita uma movimentação de caixa com motivo obrigatório.
   */
  async rejeitarMovimentacao(id: string, motivo: string): Promise<MovimentacaoCaixa> {
    const motivoTrimmed = motivo.trim()
    if (!motivoTrimmed) {
      throw new Error('O motivo da rejeição é obrigatório.')
    }

    try {
      const updated = await pb.collection<MovimentacaoCaixa>('movimentacoes_caixa').update(
        id,
        {
          status: 'rejeitado',
          motivo_rejeicao: motivoTrimmed,
        },
        {
          expand: 'caixa.filial,plano_conta,fornecedor,conta_pagamento,criado_por',
          requestKey: null,
        },
      )

      return updated
    } catch (err) {
      console.error(`[caixaValidacaoService] Erro ao rejeitar movimentação ${id}:`, err)
      throw new Error('Não foi possível rejeitar a movimentação. Tente novamente.')
    }
  },
}
