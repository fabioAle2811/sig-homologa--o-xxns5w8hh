// FavorecidoDialogSobDemanda — diálogo de favorecido carregado sob demanda (lazy)
// (Onda 3b, 16/12/2026). Movido de src/components/LancamentoLote.tsx sem mudança;
// o LancamentoLote reexporta FavorecidoDialog.
import React, { lazy, Suspense } from 'react'

// FavorecidoDialog carregado SOB DEMANDA (lazy): remove o último import estático
// LancamentoLote → pages/Favorecidos (página inteira de 168KB dentro do chunk de
// /lancamentos), elimina qualquer ciclo residual de inicialização entre os módulos
// e separa o chunk no build. A movimentação física do diálogo para um arquivo
// próprio é inviável aqui (Favorecidos.tsx excede o limite de escrita das
// ferramentas — já documentado). Comportamento do diálogo inalterado.
const FavorecidoDialogImpl = lazy(() =>
  import('@/pages/Favorecidos').then((m) => ({ default: m.FavorecidoDialog })),
)

/** Envolve o diálogo em Suspense mantendo o mesmo nome/ponto de uso de antes. */
export function FavorecidoDialog(props: React.ComponentProps<typeof FavorecidoDialogImpl>) {
  return (
    <Suspense fallback={null}>
      <FavorecidoDialogImpl {...props} />
    </Suspense>
  )
}
