import pb from '@/lib/pocketbase/client'
import type { ImportErro, ImportErroStatus, ImportErroTipo } from '@/types/inventory'

export interface CreateImportErroInput {
  tipo: ImportErroTipo
  motivo: string
  linha?: number
  arquivo?: string
  dados?: Record<string, any>
  status?: ImportErroStatus
}

export interface ImportErroFilters {
  search?: string
  tipo?: ImportErroTipo | 'todos'
  status?: ImportErroStatus | 'todos'
  page?: number
  perPage?: number
}

export interface ImportErroListResult {
  items: ImportErro[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

export async function fetchImportErros(filters: ImportErroFilters): Promise<ImportErroListResult> {
  const page = filters.page || 1
  const perPage = filters.perPage || 25

  const filterParts: string[] = []

  if (filters.tipo && filters.tipo !== 'todos') {
    filterParts.push(`tipo = '${filters.tipo}'`)
  }

  if (filters.status && filters.status !== 'todos') {
    filterParts.push(`status = '${filters.status}'`)
  }

  if (filters.search && filters.search.trim() !== '') {
    const term = filters.search.trim().replace(/'/g, "\\'")
    filterParts.push(`(motivo ~ '${term}' || arquivo ~ '${term}')`)
  }

  const filter = filterParts.length > 0 ? filterParts.join(' && ') : ''

  const res = await pb.collection('import_erros').getList<ImportErro>(page, perPage, {
    filter,
    sort: '-created',
    requestKey: null,
  })

  return {
    items: res.items,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

export async function countImportErros(): Promise<number> {
  try {
    const res = await pb.collection('import_erros').getList(1, 1, {
      filter: "status = 'pendente'",
      requestKey: null,
    })
    return res.totalItems
  } catch (_) {
    return 0
  }
}

export async function createImportErro(input: CreateImportErroInput): Promise<ImportErro> {
  return await pb.collection('import_erros').create<ImportErro>({
    tipo: input.tipo,
    motivo: input.motivo,
    linha: input.linha || 0,
    arquivo: input.arquivo || '',
    dados: input.dados || {},
    status: input.status || 'pendente',
  })
}

export async function updateImportErro(
  id: string,
  data: Partial<Omit<ImportErro, 'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'>>,
): Promise<ImportErro> {
  return await pb.collection('import_erros').update<ImportErro>(id, data)
}

/**
 * Descarta registros de `import_erros` em lote no backend (uma única
 * operação SQL DELETE ... WHERE id IN (...)), evitando o erro 429
 * "Too Many Requests" que ocorria ao deletar registro por registro pelo
 * SDK no frontend. Retorna a quantidade de registros apagados.
 */
export async function discardImportErrosBatch(ids: string[]): Promise<{ deleted: number }> {
  const res = await pb.send('/backend/v1/discard-erros', {
    method: 'POST',
    body: { ids },
    requestKey: null,
  })
  return { deleted: Number(res?.deleted) || 0 }
}

/**
 * Descarta um único item via rota backend (array de 1 ID), para
 * consistência com o descarte em lote.
 */
export async function discardImportErro(id: string): Promise<{ deleted: number }> {
  return discardImportErrosBatch([id])
}

export async function deleteImportErro(id: string): Promise<{ deleted: number }> {
  return discardImportErrosBatch([id])
}

/**
 * Reimporta um item com erro: tenta criar o registro correspondente
 * (skus ou grupos) com os dados corrigidos. Em caso de sucesso, marca o
 * erro como "corrigido". Em caso de falha, atualiza o motivo e mantém pendente.
 */
export async function reimportErro(
  id: string,
  dados: Record<string, any>,
  tipo: ImportErroTipo,
): Promise<{ success: boolean; message: string }> {
  try {
    if (tipo === 'skus') {
      const payload = {
        cod_chave: Number(dados.cod_chave) || 3000,
        chave: String(dados.chave || 'CUSTOS VARIAVEIS'),
        cod_grupo: Number(dados.cod_grupo) || 0,
        grupo: String(dados.grupo || 'Geral'),
        codigo: Number(dados.codigo),
        item: String(dados.item || '').trim(),
      }
      if (!payload.codigo || !payload.item) {
        await updateImportErro(id, { motivo: 'Código ou Item ausente', dados })
        return { success: false, message: 'Código e Item são obrigatórios.' }
      }
      await pb.collection('skus').create(payload)
    } else {
      const payload = {
        cod_chave: Number(dados.cod_chave) || 3000,
        chave: String(dados.chave || ''),
        cod_grupo: Number(dados.cod_grupo),
        grupo: String(dados.grupo || ''),
        itens_de: Number(dados.itens_de) || 0,
        itens_ate: Number(dados.itens_ate) || 0,
        limite_itens: Number(dados.limite_itens) || 0,
      }
      if (!payload.cod_grupo) {
        await updateImportErro(id, { motivo: 'Código do grupo (CODGrupo) ausente', dados })
        return { success: false, message: 'CODGrupo é obrigatório.' }
      }
      await pb.collection('mogo_tabela').create(payload)
    }

    await updateImportErro(id, { status: 'corrigido', dados })
    return { success: true, message: 'Item reimportado com sucesso.' }
  } catch (err: any) {
    const msg = err?.message || 'Falha ao reimportar'
    await updateImportErro(id, { motivo: msg, dados })
    return { success: false, message: msg }
  }
}

/**
 * Limpa totalmente a base de insumos: apaga todos os registros de
 * `skus` e `grupos` em uma única operação server-side (DELETE FROM via
 * rota do backend), evitando o erro 429 "Too Many Requests" que ocorria
 * ao deletar registro por registro pelo SDK no frontend.
 * Retorna as quantidades removidas.
 */
// ---- Importação em lote (backend) ----

export interface ImportBatchSkuItem {
  cod_chave?: number | string | null
  chave?: string
  cod_grupo?: number | string | null
  grupo?: string
  codigo: number | string
  item: string
  unidade_compra?: string
  unidade_consumo?: string
  unidade_contagem?: string
  fator_conversao_compra?: number | string | null
  fator_correcao?: number | string | null
  fator_conversao_estoque?: number | string | null
  fator_transformacao?: number | string | null
  estoque_minimo?: number | string | null
  _linha?: number
  _arquivo?: string
}

export interface ImportBatchGrupoItem {
  cod_chave?: number | string
  chave?: string
  cod_grupo: number | string
  grupo?: string
  itens_de?: number | string
  itens_ate?: number | string
  limite_itens?: number | string
  _linha?: number
  _arquivo?: string
}

export interface ImportBatchResult {
  skus: { inserted: number; updated: number; failed: number }
  grupos: { inserted: number; updated: number; failed: number }
  errors: {
    tipo: ImportErroTipo
    linha: number
    motivo: string
    dados: Record<string, any>
    arquivo: string
  }[]
}

/**
 * Envia todos os itens da planilha (SKUs e Grupos) em uma única requisição
 * para o backend, que processa o upsert no servidor — evitando o erro
 * 429 "Too Many Requests" que ocorria ao criar registro por registro.
 */
export async function importBatch(input: {
  skus?: ImportBatchSkuItem[]
  grupos?: ImportBatchGrupoItem[]
}): Promise<ImportBatchResult> {
  const res = await pb.send('/backend/v1/import-batch', {
    method: 'POST',
    body: {
      skus: input.skus || [],
      grupos: input.grupos || [],
    },
    requestKey: null,
  })

  return {
    skus: {
      inserted: Number(res?.skus?.inserted) || 0,
      updated: Number(res?.skus?.updated) || 0,
      failed: Number(res?.skus?.failed) || 0,
    },
    grupos: {
      inserted: Number(res?.grupos?.inserted) || 0,
      updated: Number(res?.grupos?.updated) || 0,
      failed: Number(res?.grupos?.failed) || 0,
    },
    errors: Array.isArray(res?.errors) ? res.errors : [],
  }
}

export async function clearAllInventory(): Promise<{ skus: number; grupos: number }> {
  const res = await pb.send('/backend/v1/clear-inventory', {
    method: 'POST',
    requestKey: null,
  })
  return { skus: Number(res?.skus) || 0, grupos: Number(res?.grupos) || 0 }
}

// ---- Manutenção de Favorecidos ----

/**
 * Exporta todos os favorecidos como CSV e dispara download no navegador.
 * Busca registros via pb.collection('fornecedores').getFullList() com expand: 'perfis'.
 * Colunas do CSV: id, nome, cnpj, razao_social, codigo_externo, tipo_pessoa,
 *   categoria_principal, contato, email, ativo, plano_contas_padrao, planos_contas,
 *   documento_padrao, meio_pagamento_padrao, logradouro, numero, complemento, bairro,
 *   cidade, estado, cep, chave_pix, tipo_chave_pix, cod_banco, banco, agencia,
 *   digito_agencia, conta, digito, prazo_pagamento, limite_credito, registrado_na_empresa,
 *   codigo_do_funcionario, cargo, data_admissao, salario_base, tipo_vinculo,
 *   regra_de_rateio, observacao, indicador_ie, inscricao_suframa, inscricao_estadual,
 *   inscricao_municipal, tempo_entrega_medio, perfis
 * Usa PapaParse para gerar CSV com BOM (\uFEFF) para Excel reconhecer UTF-8.
 */
export async function exportFavorecidosCSV(): Promise<void> {
  const [records, tiposFavorecido] = await Promise.all([
    pb.collection('fornecedores').getFullList<any>({
      sort: 'nome',
      expand: 'perfis',
      requestKey: null,
    }),
    pb
      .collection('tipos_favorecido')
      .getFullList<any>({
        sort: 'nome',
        requestKey: null,
      })
      .catch(() => []),
  ])

  const tipoMap = new Map<string, string>()
  tiposFavorecido.forEach((t) => {
    if (t.id && t.nome) {
      tipoMap.set(t.id, t.nome)
    }
  })

  const exportRows = records.map((rec) => {
    // Resolver perfis
    let perfisStr = ''
    if (Array.isArray(rec.expand?.perfis) && rec.expand.perfis.length > 0) {
      perfisStr = rec.expand.perfis
        .map((p: any) => p.nome || '')
        .filter(Boolean)
        .join(';')
    } else if (Array.isArray(rec.perfis) && rec.perfis.length > 0) {
      perfisStr = rec.perfis
        .map((id: string) => tipoMap.get(id) || id)
        .filter(Boolean)
        .join(';')
    } else if (
      typeof rec.perfis_display === 'string' &&
      rec.perfis_display &&
      rec.perfis_display !== 'Sem perfil'
    ) {
      perfisStr = rec.perfis_display.split(/[,;]\s*/).join(';')
    }

    // Resolver planos_contas
    let planosContasStr = ''
    if (Array.isArray(rec.planos_contas)) {
      planosContasStr = rec.planos_contas.filter(Boolean).join(';')
    } else if (typeof rec.planos_contas === 'string') {
      planosContasStr = rec.planos_contas
    }

    const safe = (val: any) => (val === null || val === undefined ? '' : String(val).trim())

    return {
      id: safe(rec.id),
      nome: safe(rec.nome),
      cnpj: safe(rec.cnpj),
      razao_social: safe(rec.razao_social),
      codigo_externo: safe(rec.codigo_externo),
      tipo_pessoa: safe(rec.tipo_pessoa || 'PJ'),
      categoria_principal: safe(rec.categoria_principal),
      contato: safe(rec.contato),
      email: safe(rec.email),
      ativo: rec.ativo === false ? 'Não' : 'Sim',
      plano_contas_padrao: safe(rec.plano_contas_padrao),
      planos_contas: planosContasStr,
      documento_padrao: safe(rec.documento_padrao),
      meio_pagamento_padrao: safe(rec.meio_pagamento_padrao),
      logradouro: safe(rec.logradouro),
      numero: safe(rec.numero),
      complemento: safe(rec.complemento),
      bairro: safe(rec.bairro),
      cidade: safe(rec.cidade),
      estado: safe(rec.estado),
      cep: safe(rec.cep),
      chave_pix: safe(rec.chave_pix),
      tipo_chave_pix: safe(rec.tipo_chave_pix),
      cod_banco: safe(rec.cod_banco),
      banco: safe(rec.banco),
      agencia: safe(rec.agencia),
      digito_agencia: safe(rec.digito_agencia),
      conta: safe(rec.conta),
      digito: safe(rec.digito),
      prazo_pagamento: safe(rec.prazo_pagamento),
      limite_credito: safe(rec.limite_credito),
      registrado_na_empresa: safe(rec.registrado_na_empresa),
      codigo_do_funcionario: safe(rec.codigo_do_funcionario),
      cargo: safe(rec.cargo),
      data_admissao: safe(rec.data_admissao),
      salario_base: safe(rec.salario_base),
      tipo_vinculo: safe(rec.tipo_vinculo),
      regra_de_rateio: safe(rec.regra_de_rateio),
      observacao: safe(rec.observacao),
      indicador_ie: safe(rec.indicador_ie),
      inscricao_suframa: safe(rec.inscricao_suframa),
      inscricao_estadual: safe(rec.inscricao_estadual),
      inscricao_municipal: safe(rec.inscricao_municipal),
      tempo_entrega_medio: safe(rec.tempo_entrega_medio),
      perfis: perfisStr,
    }
  })

  // Dynamic import or PapaParse from window/global
  const Papa = (await import('papaparse')).default
  const csv = Papa.unparse(exportRows, {
    quotes: true,
    delimiter: ',',
    header: true,
  })

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().split('T')[0]
  a.href = url
  a.download = `favorecidos_template_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Limpa toda a coleção fornecedores via backend.
 */
export async function clearFavorecidos(): Promise<{ count: number }> {
  const res = await pb.send('/backend/v1/clear-favorecidos', {
    method: 'POST',
    requestKey: null,
  })
  return { count: Number(res?.count) || 0 }
}

/**
 * Importa lote de favorecidos via backend (POST /backend/v1/import-favorecidos).
 * Aceita array de objetos (parsed do CSV/XLSX).
 */
export async function importFavorecidosBatch(records: Record<string, any>[]): Promise<{
  totalReceived: number
  created: number
  updated: number
  errors: { rowIndex: number; nome: string; reason: string }[]
}> {
  const res = await pb.send('/backend/v1/import-favorecidos', {
    method: 'POST',
    body: { records },
    requestKey: null,
  })

  return {
    totalReceived: Number(res?.totalReceived) || 0,
    created: Number(res?.created) || 0,
    updated: Number(res?.updated) || 0,
    errors: Array.isArray(res?.errors) ? res.errors : [],
  }
}
