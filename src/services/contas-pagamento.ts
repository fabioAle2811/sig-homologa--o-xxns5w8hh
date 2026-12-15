import pb from '@/lib/pocketbase/client'
import type {
  ContaPagamento,
  ContaPagamentoCreateInput,
  ContaPagamentoUpdateInput,
} from '@/types/cadastros'

export async function fetchContasPagamento(): Promise<ContaPagamento[]> {
  return await pb.collection('contas_pagamento').getFullList<ContaPagamento>({
    sort: 'nome',
    requestKey: null,
  })
}

export async function fetchContasCorrentes(): Promise<ContaPagamento[]> {
  return await pb.collection('contas_pagamento').getFullList<ContaPagamento>({
    filter: "tipo = 'Conta Corrente' && ativo = true",
    sort: 'nome',
    requestKey: null,
  })
}

export async function createContaPagamento(
  data: ContaPagamentoCreateInput,
): Promise<ContaPagamento> {
  return await pb.collection('contas_pagamento').create<ContaPagamento>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateContaPagamento(
  id: string,
  data: ContaPagamentoUpdateInput,
): Promise<ContaPagamento> {
  return await pb.collection('contas_pagamento').update<ContaPagamento>(id, data)
}

export async function deleteContaPagamento(id: string): Promise<void> {
  await pb.collection('contas_pagamento').delete(id)
}
