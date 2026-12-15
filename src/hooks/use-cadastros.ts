import { useState, useEffect, useCallback } from 'react'
import type { RecordSubscription } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import useRealtime from '@/hooks/use-realtime'
import type {
  UnidadeMedida,
  UnidadeMedidaCreateInput,
  UnidadeMedidaUpdateInput,
  Grupo,
  GrupoCreateInput,
  GrupoUpdateInput,
  Natureza,
  NaturezaCreateInput,
  NaturezaUpdateInput,
  SubNatureza,
  SubNaturezaCreateInput,
  SubNaturezaUpdateInput,
  SubgrupoCadastros,
  SubgrupoCadastrosCreateInput,
  SubgrupoCadastrosUpdateInput,
  Marca,
  MarcaCreateInput,
  MarcaUpdateInput,
  ContaPagamento,
  ContaPagamentoCreateInput,
  ContaPagamentoUpdateInput,
  Conferente,
  ConferenteCreateInput,
  ConferenteUpdateInput,
  FormaPgto,
  FormaPgtoCreateInput,
  FormaPgtoUpdateInput,
  DocumentoPadrao,
  DocumentoPadraoCreateInput,
  DocumentoPadraoUpdateInput,
  Cargo,
  CargoCreateInput,
  CargoUpdateInput,
} from '@/types/cadastros'
import type { Filial } from '@/types/inventory'
import * as unidadesMedidaSvc from '@/services/unidades-medida'
import * as gruposSvc from '@/services/grupos-cadastros'
import * as naturezasSvc from '@/services/naturezas'
import * as subNaturezasSvc from '@/services/sub-naturezas'
import * as subgruposSvc from '@/services/subgrupos-cadastros'
import * as marcasSvc from '@/services/marcas'
import * as filiaisSvc from '@/services/filiais'
import * as contasPagamentoSvc from '@/services/contas-pagamento'
import * as conferentesSvc from '@/services/conferentes'
import * as formasPgtoSvc from '@/services/formas-pgto'
import * as documentosPadraoSvc from '@/services/documentos-padrao'
import * as cargosSvc from '@/services/cargos'

export type CadastroTab =
  | 'filiais'
  | 'unidades'
  | 'grupos'
  | 'naturezas'
  | 'sub_naturezas'
  | 'subgrupos'
  | 'marcas'
  | 'tipos_favorecido'
  | 'contas-pgto'
  | 'formas-pgto'
  | 'documentos-padrao'
  | 'cargos'
  | 'conferentes'
  | 'tipo_operacao'
  | 'modalidade'
  | 'bandeira'
  | 'canal'

export type FilialInput = filiaisSvc.FilialInput

/** Per-entity count of how many SKUs reference each cadastro record. */
export interface UsageCounts {
  grupos: Record<string, number> // keyed by grupo nome (skus.grupo is text)
  naturezas: Record<string, number> // keyed by natureza id (relation)
  sub_naturezas: Record<string, number> // keyed by sub_natureza id (relation)
  marcas: Record<string, number> // keyed by marca id (relation)
  subgrupos: Record<string, number> // keyed by subgrupo nome (skus.subgrupo is text)
  unidades: Record<string, number> // keyed by unidade sigla (any of 3 unit fields)
}

const EMPTY_USAGE: UsageCounts = {
  grupos: {},
  naturezas: {},
  sub_naturezas: {},
  marcas: {},
  subgrupos: {},
  unidades: {},
}

export function useCadastros(_activeTab?: CadastroTab) {
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [unidades, setUnidades] = useState<UnidadeMedida[]>([])
  const [grupos, setGrupos] = useState<Grupo[]>([])
  const [naturezas, setNaturezas] = useState<Natureza[]>([])
  const [subNaturezas, setSubNaturezas] = useState<SubNatureza[]>([])
  const [subgrupos, setSubgrupos] = useState<SubgrupoCadastros[]>([])
  const [marcas, setMarcas] = useState<Marca[]>([])
  const [contasPagamento, setContasPagamento] = useState<ContaPagamento[]>([])
  const [formasPgto, setFormasPgto] = useState<FormaPgto[]>([])
  const [documentosPadrao, setDocumentosPadrao] = useState<DocumentoPadrao[]>([])
  const [cargos, setCargos] = useState<Cargo[]>([])
  const [conferentes, setConferentes] = useState<Conferente[]>([])
  const [usage, setUsage] = useState<UsageCounts>(EMPTY_USAGE)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Fetch all cadastro collections in parallel on initial load or manual refetch
  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [
        filiaisData,
        unidadesData,
        gruposData,
        naturezasData,
        subNaturezasData,
        subgruposData,
        marcasData,
        contasPagamentoData,
        formasPgtoData,
        documentosPadraoData,
        cargosData,
        conferentesData,
      ] = await Promise.all([
        filiaisSvc.fetchFiliais(),
        unidadesMedidaSvc.fetchUnidadesMedida(),
        gruposSvc.fetchGrupos(),
        naturezasSvc.fetchNaturezas(),
        subNaturezasSvc.fetchSubNaturezas(),
        subgruposSvc.fetchSubgruposCadastros(),
        marcasSvc.fetchMarcas(),
        contasPagamentoSvc.fetchContasPagamento(),
        formasPgtoSvc.fetchFormasPgto(),
        documentosPadraoSvc.fetchDocumentosPadrao(),
        cargosSvc.fetchCargos(),
        conferentesSvc.fetchConferentes(),
      ])

      setFiliais(filiaisData)
      setUnidades(unidadesData)
      setGrupos(gruposData)
      setNaturezas(naturezasData)
      setSubNaturezas(subNaturezasData)
      setSubgrupos(subgruposData)
      setMarcas(marcasData)
      setContasPagamento(contasPagamentoData)
      setFormasPgto(formasPgtoData)
      setDocumentosPadrao(documentosPadraoData)
      setCargos(cargosData)
      setConferentes(conferentesData)
    } catch (e) {
      console.error('Error fetching cadastros', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
  }, [refetch])

  // ---- SKU usage counts (how many insumos use each cadastro entity) ----
  // Fetched once on mount and refreshed via skus realtime. Reflects real
  // data from the `skus` collection, the source of truth for insumos.
  const loadUsageCounts = useCallback(async () => {
    try {
      const all = await pb.collection('skus').getFullList<{
        grupo: string
        subgrupo: string
        natureza: string
        sub_natureza: string
        marca: string
        unidade_contagem: string
        unidade_compra: string
        unidade_consumo: string
      }>({
        fields:
          'grupo,subgrupo,natureza,sub_natureza,marca,unidade_contagem,unidade_compra,unidade_consumo',
        requestKey: null,
      })

      const grupos: Record<string, number> = {}
      const subgrupos: Record<string, number> = {}
      const naturezas: Record<string, number> = {}
      const subNaturezas: Record<string, number> = {}
      const marcas: Record<string, number> = {}
      const unidades: Record<string, number> = {}

      const bump = (map: Record<string, number>, key: string | null | undefined) => {
        if (!key) return
        map[key] = (map[key] || 0) + 1
      }

      for (const s of all) {
        bump(grupos, s.grupo)
        bump(subgrupos, s.subgrupo)
        bump(naturezas, s.natureza)
        bump(subNaturezas, s.sub_natureza)
        bump(marcas, s.marca)
        // Unidade: count a sku once if it uses the sigla in any unit field (case-insensitive & trimmed).
        const unitFields = [s.unidade_contagem, s.unidade_compra, s.unidade_consumo]
        const seen = new Set<string>()
        for (const u of unitFields) {
          const normalized = u ? u.trim().toLowerCase() : ''
          if (normalized && !seen.has(normalized)) {
            seen.add(normalized)
            bump(unidades, normalized)
          }
        }
      }

      setUsage({ grupos, naturezas, sub_naturezas: subNaturezas, marcas, subgrupos, unidades })
    } catch (e) {
      console.error('Error fetching sku usage counts', e)
    }
  }, [])

  useEffect(() => {
    void loadUsageCounts()
  }, [loadUsageCounts])

  // Refresh usage counts whenever skus change.
  useRealtime(
    'skus',
    useCallback(() => {
      void loadUsageCounts()
    }, [loadUsageCounts]),
  )

  // Realtime subscriptions for all cadastro collections so counts and lists stay accurate
  useRealtime<Filial>(
    'filiais',
    useCallback((e: RecordSubscription<Filial>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setFiliais((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setFiliais((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<UnidadeMedida>(
    'unidades_medida',
    useCallback((e: RecordSubscription<UnidadeMedida>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setUnidades((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setUnidades((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<Grupo>(
    'grupos',
    useCallback((e: RecordSubscription<Grupo>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setGrupos((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setGrupos((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<Natureza>(
    'naturezas',
    useCallback((e: RecordSubscription<Natureza>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setNaturezas((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setNaturezas((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<SubNatureza>(
    'sub_naturezas',
    useCallback((e: RecordSubscription<SubNatureza>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setSubNaturezas((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        // Fetch single record with expand if needed
        pb.collection('sub_naturezas')
          .getOne<SubNatureza>(record.id, { expand: 'natureza_id', requestKey: null })
          .then((full) => {
            setSubNaturezas((prev) => {
              const idx = prev.findIndex((it) => it.id === full.id)
              if (idx === -1) return [full, ...prev]
              const next = prev.slice()
              next[idx] = full
              return next
            })
          })
          .catch(() => {})
      }
    }, []),
  )

  useRealtime<SubgrupoCadastros>(
    'subgrupos',
    useCallback((e: RecordSubscription<SubgrupoCadastros>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setSubgrupos((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        pb.collection('subgrupos')
          .getOne<SubgrupoCadastros>(record.id, { expand: 'grupo_id', requestKey: null })
          .then((full) => {
            setSubgrupos((prev) => {
              const idx = prev.findIndex((it) => it.id === full.id)
              if (idx === -1) return [full, ...prev]
              const next = prev.slice()
              next[idx] = full
              return next
            })
          })
          .catch(() => {})
      }
    }, []),
  )

  useRealtime<Marca>(
    'marcas',
    useCallback((e: RecordSubscription<Marca>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setMarcas((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setMarcas((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<ContaPagamento>(
    'contas_pagamento',
    useCallback((e: RecordSubscription<ContaPagamento>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setContasPagamento((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setContasPagamento((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  useRealtime<FormaPgto>(
    'formas_pgto',
    useCallback((e: RecordSubscription<FormaPgto>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setFormasPgto((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setFormasPgto((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) {
            const next = [record, ...prev]
            return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
          }
          const next = prev.slice()
          next[idx] = record
          return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
        })
      }
    }, []),
  )

  useRealtime<DocumentoPadrao>(
    'documentos_padrao',
    useCallback((e: RecordSubscription<DocumentoPadrao>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setDocumentosPadrao((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setDocumentosPadrao((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) {
            const next = [record, ...prev]
            return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
          }
          const next = prev.slice()
          next[idx] = record
          return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
        })
      }
    }, []),
  )

  useRealtime<Cargo>(
    'cargos',
    useCallback((e: RecordSubscription<Cargo>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setCargos((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setCargos((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) {
            const next = [record, ...prev]
            return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
          }
          const next = prev.slice()
          next[idx] = record
          return next.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
        })
      }
    }, []),
  )

  useRealtime<Conferente>(
    'conferentes',
    useCallback((e: RecordSubscription<Conferente>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setConferentes((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setConferentes((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  // Filiais CRUD
  const createFilial = async (data: FilialInput | FormData) => {
    const res = await filiaisSvc.createFilial(data)
    setFiliais((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateFilial = async (id: string, data: Partial<FilialInput> | FormData) => {
    const res = await filiaisSvc.updateFilial(id, data)
    setFiliais((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteFilial = async (id: string) => {
    await filiaisSvc.deleteFilial(id)
    setFiliais((prev) => prev.filter((i) => i.id !== id))
  }

  // Unidades Medida CRUD
  const createUnidade = async (data: UnidadeMedidaCreateInput) => {
    const res = await unidadesMedidaSvc.createUnidadeMedida(data)
    setUnidades((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateUnidade = async (id: string, data: UnidadeMedidaUpdateInput) => {
    const res = await unidadesMedidaSvc.updateUnidadeMedida(id, data)
    setUnidades((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteUnidade = async (id: string) => {
    await unidadesMedidaSvc.deleteUnidadeMedida(id)
    setUnidades((prev) => prev.filter((i) => i.id !== id))
  }

  // Grupos CRUD
  const createGrupo = async (data: GrupoCreateInput) => {
    const res = await gruposSvc.createGrupo(data)
    setGrupos((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateGrupo = async (id: string, data: GrupoUpdateInput) => {
    const res = await gruposSvc.updateGrupo(id, data)
    setGrupos((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteGrupo = async (id: string) => {
    await gruposSvc.deleteGrupo(id)
    setGrupos((prev) => prev.filter((i) => i.id !== id))
  }

  // Naturezas CRUD
  const createNatureza = async (data: NaturezaCreateInput) => {
    const res = await naturezasSvc.createNatureza(data)
    setNaturezas((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateNatureza = async (id: string, data: NaturezaUpdateInput) => {
    const res = await naturezasSvc.updateNatureza(id, data)
    setNaturezas((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteNatureza = async (id: string) => {
    await naturezasSvc.deleteNatureza(id)
    setNaturezas((prev) => prev.filter((i) => i.id !== id))
  }

  // SubNaturezas CRUD
  const createSubNatureza = async (data: SubNaturezaCreateInput) => {
    const res = await subNaturezasSvc.createSubNatureza(data)
    setSubNaturezas((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateSubNatureza = async (id: string, data: SubNaturezaUpdateInput) => {
    const res = await subNaturezasSvc.updateSubNatureza(id, data)
    setSubNaturezas((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteSubNatureza = async (id: string) => {
    await subNaturezasSvc.deleteSubNatureza(id)
    setSubNaturezas((prev) => prev.filter((i) => i.id !== id))
  }

  // Subgrupos CRUD
  const createSubgrupo = async (data: SubgrupoCadastrosCreateInput) => {
    const res = await subgruposSvc.createSubgrupoCadastros(data)
    setSubgrupos((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateSubgrupo = async (id: string, data: SubgrupoCadastrosUpdateInput) => {
    const res = await subgruposSvc.updateSubgrupoCadastros(id, data)
    setSubgrupos((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteSubgrupo = async (id: string) => {
    await subgruposSvc.deleteSubgrupoCadastros(id)
    setSubgrupos((prev) => prev.filter((i) => i.id !== id))
  }

  // Marcas CRUD
  const createMarca = async (data: MarcaCreateInput) => {
    const res = await marcasSvc.createMarca(data)
    setMarcas((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateMarca = async (id: string, data: MarcaUpdateInput) => {
    const res = await marcasSvc.updateMarca(id, data)
    setMarcas((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteMarca = async (id: string) => {
    await marcasSvc.deleteMarca(id)
    setMarcas((prev) => prev.filter((i) => i.id !== id))
  }

  // Contas Pagamento CRUD
  const createContaPagamento = async (data: ContaPagamentoCreateInput) => {
    const res = await contasPagamentoSvc.createContaPagamento(data)
    setContasPagamento((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateContaPagamento = async (id: string, data: ContaPagamentoUpdateInput) => {
    const res = await contasPagamentoSvc.updateContaPagamento(id, data)
    setContasPagamento((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteContaPagamento = async (id: string) => {
    await contasPagamentoSvc.deleteContaPagamento(id)
    setContasPagamento((prev) => prev.filter((i) => i.id !== id))
  }

  // Conferentes CRUD
  const createConferente = async (data: ConferenteCreateInput) => {
    const res = await conferentesSvc.createConferente(data)
    setConferentes((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }
  const updateConferente = async (id: string, data: ConferenteUpdateInput) => {
    const res = await conferentesSvc.updateConferente(id, data)
    setConferentes((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }
  const deleteConferente = async (id: string) => {
    await conferentesSvc.deleteConferente(id)
    setConferentes((prev) => prev.filter((i) => i.id !== id))
  }

  // Formas Pgto CRUD
  const createFormaPgto = async (data: FormaPgtoCreateInput) => {
    const res = await formasPgtoSvc.createFormaPgto(data)
    setFormasPgto((prev) =>
      [res, ...prev.filter((i) => i.id !== res.id)].sort(
        (a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome),
      ),
    )
    return res
  }
  const updateFormaPgto = async (id: string, data: FormaPgtoUpdateInput) => {
    const res = await formasPgtoSvc.updateFormaPgto(id, data)
    setFormasPgto((prev) =>
      prev
        .map((i) => (i.id === id ? res : i))
        .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)),
    )
    return res
  }
  const deleteFormaPgto = async (id: string) => {
    await formasPgtoSvc.deleteFormaPgto(id)
    setFormasPgto((prev) => prev.filter((i) => i.id !== id))
  }
  const reorderFormasPgto = async (orderedItems: FormaPgto[]) => {
    const previous = [...formasPgto]
    // Reordenação otimista imediata
    setFormasPgto(orderedItems)

    const updates = orderedItems
      .map((it, idx) => ({ id: it.id, ordem: idx + 1 }))
      .filter((u) => {
        const orig = previous.find((p) => p.id === u.id)
        return !orig || orig.ordem !== u.ordem
      })

    if (updates.length === 0) return

    try {
      await formasPgtoSvc.reorderFormasPgto(updates)
    } catch (err) {
      // Reverter se falhar
      setFormasPgto(previous)
      throw err
    }
  }

  // Documentos Padrão CRUD
  const createDocumentoPadrao = async (data: DocumentoPadraoCreateInput) => {
    const res = await documentosPadraoSvc.createDocumentoPadrao(data)
    setDocumentosPadrao((prev) =>
      [res, ...prev.filter((i) => i.id !== res.id)].sort(
        (a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome),
      ),
    )
    return res
  }
  const updateDocumentoPadrao = async (id: string, data: DocumentoPadraoUpdateInput) => {
    const res = await documentosPadraoSvc.updateDocumentoPadrao(id, data)
    setDocumentosPadrao((prev) =>
      prev
        .map((i) => (i.id === id ? res : i))
        .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)),
    )
    return res
  }
  const deleteDocumentoPadrao = async (id: string) => {
    await documentosPadraoSvc.deleteDocumentoPadrao(id)
    setDocumentosPadrao((prev) => prev.filter((i) => i.id !== id))
  }
  const reorderDocumentosPadrao = async (orderedItems: DocumentoPadrao[]) => {
    const previous = [...documentosPadrao]
    // Reordenação otimista imediata
    setDocumentosPadrao(orderedItems)

    const updates = orderedItems
      .map((it, idx) => ({ id: it.id, ordem: idx + 1 }))
      .filter((u) => {
        const orig = previous.find((p) => p.id === u.id)
        return !orig || orig.ordem !== u.ordem
      })

    if (updates.length === 0) return

    try {
      await documentosPadraoSvc.reorderDocumentosPadrao(updates)
    } catch (err) {
      // Reverter se falhar
      setDocumentosPadrao(previous)
      throw err
    }
  }

  // Cargos CRUD
  const createCargo = async (data: CargoCreateInput) => {
    const res = await cargosSvc.createCargo(data)
    setCargos((prev) =>
      [res, ...prev.filter((i) => i.id !== res.id)].sort(
        (a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome),
      ),
    )
    return res
  }
  const updateCargo = async (id: string, data: CargoUpdateInput) => {
    const res = await cargosSvc.updateCargo(id, data)
    setCargos((prev) =>
      prev
        .map((i) => (i.id === id ? res : i))
        .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome)),
    )
    return res
  }
  const deleteCargo = async (id: string) => {
    await cargosSvc.deleteCargo(id)
    setCargos((prev) => prev.filter((i) => i.id !== id))
  }
  const reorderCargos = async (orderedItems: Cargo[]) => {
    const previous = [...cargos]
    // Reordenação otimista imediata
    setCargos(orderedItems)

    const updates = orderedItems
      .map((it, idx) => ({ id: it.id, ordem: idx + 1 }))
      .filter((u) => {
        const orig = previous.find((p) => p.id === u.id)
        return !orig || orig.ordem !== u.ordem
      })

    if (updates.length === 0) return

    try {
      await cargosSvc.reorderCargos(updates)
    } catch (err) {
      // Reverter se falhar
      setCargos(previous)
      throw err
    }
  }

  return {
    filiais,
    unidades,
    grupos,
    naturezas,
    subNaturezas,
    subgrupos,
    marcas,
    contasPagamento,
    formasPgto,
    documentosPadrao,
    cargos,
    conferentes,
    usage,
    loading,
    error,
    refetch,
    // Operations
    createFilial,
    updateFilial,
    deleteFilial,
    createUnidade,
    updateUnidade,
    deleteUnidade,
    createGrupo,
    updateGrupo,
    deleteGrupo,
    createNatureza,
    updateNatureza,
    deleteNatureza,
    createSubNatureza,
    updateSubNatureza,
    deleteSubNatureza,
    createSubgrupo,
    updateSubgrupo,
    deleteSubgrupo,
    createMarca,
    updateMarca,
    deleteMarca,
    createContaPagamento,
    updateContaPagamento,
    deleteContaPagamento,
    createFormaPgto,
    updateFormaPgto,
    deleteFormaPgto,
    reorderFormasPgto,
    createDocumentoPadrao,
    updateDocumentoPadrao,
    deleteDocumentoPadrao,
    reorderDocumentosPadrao,
    createCargo,
    updateCargo,
    deleteCargo,
    reorderCargos,
    createConferente,
    updateConferente,
    deleteConferente,
  }
}
