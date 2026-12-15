import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Loader2, X } from 'lucide-react'
import {
  alterarPreco,
  brl,
  diaCurto,
  pctComSinal,
  type CanalNome,
  type PrecoVigencia,
} from '@/services/produtoPrecos'

/**
 * Modal "Alterar preço".
 *
 * O QUE ELE GRAVA: uma nova vigência na série (coleção `produto_precos`), por
 * produto E canal. Nunca "o preço do produto" — a decisão do Fábio é a opção C:
 * toda alteração é por canal.
 *
 * O QUE ELE NÃO FAZ: não escreve em `produtos.venda_canais`. A rota que ele
 * chama foi reescrita exatamente para isso, depois de uma versão anterior ter
 * destruído esse campo num produto real. O preço atual da tela vem da vigência
 * que cobre hoje, então gravar a vigência é suficiente.
 *
 * MAS O GRID "VENDA POR CANAL" PRECISA SABER (pergunta do Fábio, 06/12/2026):
 * o grid do editor mostra `produtos.venda_canais`. Se o modal mudasse o preço
 * e não avisasse, o grid continuaria com o valor velho — e ao salvar o cadastro
 * o formulário regravaria esse valor velho por cima. Por isso `onSalvo` devolve
 * o canal e o preço gravados, e o editor atualiza só aquela linha.
 *
 * COMPORTAMENTO:
 *  · mostra o preço que VALE HOJE naquele canal (não a última linha da série,
 *    que pode ser uma vigência futura)
 *  · o reajuste é calculado sobre esse preço, e pintado pela regra do real:
 *    acima do IPCA é verde, abaixo é vermelho
 *  · a data padrão é HOJE; se for futura, a rota fecha a atual e abre a nova
 *  · se já existir vigência no mesmo dia, a rota ATUALIZA (não duplica)
 */
export function AlterarPrecoModal({
  aberto,
  produtoId,
  produtoNome,
  vigencias,
  canais,
  canalInicial,
  ipcaPeriodo,
  onFechar,
  onSalvo,
}: {
  aberto: boolean
  produtoId: string
  produtoNome: string
  vigencias: PrecoVigencia[]
  canais: CanalNome[]
  canalInicial?: string
  /** IPCA do mesmo intervalo, quando conhecido — para pintar o reajuste. */
  ipcaPeriodo?: number | null
  onFechar: () => void
  onSalvo: (canal: string, preco: number) => void
}) {
  const [canalId, setCanalId] = useState(canalInicial || '')
  const [precoTexto, setPrecoTexto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const hoje = new Date().toISOString().slice(0, 10)

  useEffect(() => {
    if (aberto) {
      setCanalId(canalInicial || canais[0]?.id || '')
      setPrecoTexto('')
      setMotivo('')
      setData(new Date().toISOString().slice(0, 10))
      setErro(null)
      setSalvando(false)
    }
  }, [aberto, canalInicial, canais])

  const precoNovo = useMemo(() => {
    const t = precoTexto.trim().replace(/\./g, '').replace(',', '.')
    const v = Number(t)
    return Number.isFinite(v) && v > 0 ? v : null
  }, [precoTexto])

  const precoAtual = useMemo(() => {
    const doCanal = vigencias
      .filter((v) => (v.canal_id || '') === canalId)
      .sort((a, b) => (a.vigencia_inicio < b.vigencia_inicio ? -1 : 1))
    if (doCanal.length === 0) return null

    const agora = Date.now()
    let vigente = null
    for (const v of doCanal) {
      const ini = new Date(String(v.vigencia_inicio).slice(0, 10)).getTime()
      const fim = v.vigencia_fim ? new Date(String(v.vigencia_fim).slice(0, 10)).getTime() : null
      if (ini <= agora && (fim === null || fim > agora)) vigente = v
    }
    const v = vigente || doCanal[0]
    return { preco: Number(v.preco), desde: String(v.vigencia_inicio).slice(0, 10) }
  }, [vigencias, canalId])

  const reajuste = useMemo(() => {
    if (!precoNovo || !precoAtual || precoAtual.preco <= 0) return null
    return ((precoNovo - precoAtual.preco) / precoAtual.preco) * 100
  }, [precoNovo, precoAtual])

  /** Cor do reajuste: acima do IPCA = verde, abaixo = vermelho (regra do Fábio). */
  const corReajuste = useMemo(() => {
    if (reajuste === null) return ''
    if (ipcaPeriodo === null || ipcaPeriodo === undefined) {
      return reajuste >= 0 ? 'text-emerald-600' : 'text-red-600'
    }
    return reajuste >= ipcaPeriodo ? 'text-emerald-600' : 'text-red-600'
  }, [reajuste, ipcaPeriodo])

  const nomeCanal = canais.find((c) => c.id === canalId)?.nome || 'canal'

  async function salvar() {
    if (!precoNovo) {
      setErro('Informe um preço maior que zero.')
      return
    }
    if (!canalId) {
      setErro('Escolha o canal.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      setErro('Data inválida.')
      return
    }

    setSalvando(true)
    setErro(null)
    try {
      const r = await alterarPreco({
        produto_id: produtoId,
        canal_id: canalId,
        preco: precoNovo,
        motivo: motivo.trim() || 'Alteração de preço',
        vigencia_inicio: data,
      })
      if (!r.sucesso) {
        setErro(r.mensagem || 'Não foi possível gravar.')
        setSalvando(false)
        return
      }
      onSalvo(canalId, precoNovo)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erro ao gravar o preço.'
      setErro(msg)
      setSalvando(false)
    }
  }

  if (!aberto) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-[440px] rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Alterar preço</h2>
            <p className="text-[11px] text-muted-foreground">{produtoNome}</p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            disabled={salvando}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {/* canal */}
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Canal
            </label>
            <select
              value={canalId}
              onChange={(ev) => setCanalId(ev.target.value)}
              disabled={salvando}
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
            >
              {canais.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">
              A alteração vale só para este canal — e atualiza a linha dele no grid de Venda por
              Canal.
            </p>
          </div>

          {/* preço atual */}
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
              Preço atual · {nomeCanal}
            </div>
            <div className="mt-0.5 font-mono text-base tabular-nums text-foreground">
              {precoAtual ? brl(precoAtual.preco) : '—'}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {precoAtual ? `desde ${diaCurto(precoAtual.desde)}` : 'sem vigência registrada'}
            </div>
          </div>

          {/* preço novo */}
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Novo preço (R$)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={precoTexto}
              onChange={(ev) => setPrecoTexto(ev.target.value)}
              disabled={salvando}
              placeholder="0,00"
              className="h-10 w-full rounded-md border border-border bg-background px-3 font-mono text-base tabular-nums text-foreground"
            />
            {reajuste !== null && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Reajuste de <span className={corReajuste}>{pctComSinal(reajuste)}</span> sobre o
                preço atual
                {ipcaPeriodo !== null && ipcaPeriodo !== undefined
                  ? ` — IPCA do período ${pctComSinal(ipcaPeriodo)}`
                  : ''}
              </p>
            )}
          </div>

          {/* data */}
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Válido a partir de
            </label>
            <input
              type="date"
              value={data}
              onChange={(ev) => setData(ev.target.value)}
              disabled={salvando}
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {data === hoje
                ? 'Hoje: a vigência atual é atualizada.'
                : data > hoje
                  ? 'Futura: a vigência atual é fechada nesta data e a nova abre.'
                  : 'Passada: registra como se o preço já valesse desde então.'}
            </p>
          </div>

          {/* motivo */}
          <div>
            <label className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Motivo (opcional)
            </label>
            <input
              type="text"
              value={motivo}
              onChange={(ev) => setMotivo(ev.target.value)}
              disabled={salvando}
              maxLength={300}
              placeholder="Ex.: reajuste de custo de insumos"
              className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground"
            />
          </div>

          {erro && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onFechar}
            disabled={salvando}
            className="h-9 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={salvar}
            disabled={salvando || !precoNovo}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {salvando ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Gravando…
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" />
                Gravar vigência
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
