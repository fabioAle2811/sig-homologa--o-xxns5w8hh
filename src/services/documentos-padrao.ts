import pb from '@/lib/pocketbase/client'
import type {
  DocumentoPadrao,
  DocumentoPadraoCreateInput,
  DocumentoPadraoUpdateInput,
} from '@/types/cadastros'

export async function fetchDocumentosPadrao(): Promise<DocumentoPadrao[]> {
  return await pb.collection('documentos_padrao').getFullList<DocumentoPadrao>({
    sort: 'ordem,nome',
    requestKey: null,
  })
}

export async function getDocumentoPadraoById(id: string): Promise<DocumentoPadrao> {
  return await pb.collection('documentos_padrao').getOne<DocumentoPadrao>(id, {
    requestKey: null,
  })
}

export async function createDocumentoPadrao(
  data: DocumentoPadraoCreateInput,
): Promise<DocumentoPadrao> {
  return await pb.collection('documentos_padrao').create<DocumentoPadrao>({
    ...data,
    ativo: data.ativo ?? true,
    ordem: data.ordem ?? 1,
  })
}

export async function updateDocumentoPadrao(
  id: string,
  data: DocumentoPadraoUpdateInput,
): Promise<DocumentoPadrao> {
  return await pb.collection('documentos_padrao').update<DocumentoPadrao>(id, data)
}

export async function deleteDocumentoPadrao(id: string): Promise<void> {
  await pb.collection('documentos_padrao').delete(id)
}

export async function reorderDocumentosPadrao(
  updates: Array<{ id: string; ordem: number }>,
): Promise<void> {
  await Promise.all(
    updates.map(({ id, ordem }) =>
      pb.collection('documentos_padrao').update(id, { ordem }, { requestKey: null }),
    ),
  )
}
