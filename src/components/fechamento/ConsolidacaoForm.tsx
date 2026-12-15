import React, { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2, Sparkles } from 'lucide-react'
import type { Filial } from '@/types/inventory'

interface ConsolidacaoFormProps {
  filiais: Filial[]
  onConsolidar: (dados: {
    filialId: string
    referencia: string
    dataFechamento: string
  }) => Promise<void>
  disabled?: boolean
  loading?: boolean
}

export const ConsolidacaoForm: React.FC<ConsolidacaoFormProps> = ({
  filiais,
  onConsolidar,
  disabled = false,
  loading = false,
}) => {
  const [filialId, setFilialId] = useState<string>('')

  // Default da referência: mês anterior ou mês atual (YYYY-MM)
  const [referencia, setReferencia] = useState<string>(() => {
    const d = new Date()
    const ano = d.getFullYear()
    const mes = String(d.getMonth() + 1).padStart(2, '0')
    return `${ano}-${mes}`
  })

  // Default da data do fechamento: data de hoje (YYYY-MM-DD)
  const [dataFechamento, setDataFechamento] = useState<string>(() => {
    const d = new Date()
    const ano = d.getFullYear()
    const mes = String(d.getMonth() + 1).padStart(2, '0')
    const dia = String(d.getDate()).padStart(2, '0')
    return `${ano}-${mes}-${dia}`
  })

  const isFormValid = Boolean(filialId && referencia.trim())

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isFormValid || loading || disabled) return
    await onConsolidar({
      filialId,
      referencia: referencia.trim(),
      dataFechamento: dataFechamento.trim(),
    })
  }

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-primary" />
          Nova Consolidação de Estoque
        </CardTitle>
        <p className="text-xs text-muted-foreground/80">
          Selecione a filial e a competência de referência para apurar os saldos e custos
          congelados.
        </p>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
        >
          {/* Seletor de Filial */}
          <div className="space-y-1.5">
            <Label htmlFor="filial-select" className="text-xs font-medium">
              Filial <span className="text-destructive">*</span>
            </Label>
            <Select value={filialId} onValueChange={setFilialId} disabled={loading || disabled}>
              <SelectTrigger id="filial-select" className="h-10 text-sm">
                <SelectValue placeholder="Selecione a filial" />
              </SelectTrigger>
              <SelectContent>
                {filiais.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.nome_fantasia || f.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Campo de Referência (YYYY-MM) */}
          <div className="space-y-1.5">
            <Label htmlFor="referencia-input" className="text-xs font-medium">
              Referência (mês/ano) <span className="text-destructive">*</span>
            </Label>
            <Input
              id="referencia-input"
              type="month"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              disabled={loading || disabled}
              className="h-10 text-sm placeholder:text-muted-foreground/45"
              placeholder="AAAA-MM"
              required
            />
          </div>

          {/* Data de Fechamento (default hoje) */}
          <div className="space-y-1.5">
            <Label htmlFor="data-fechamento-input" className="text-xs font-medium">
              Data de Fechamento
            </Label>
            <Input
              id="data-fechamento-input"
              type="date"
              value={dataFechamento}
              onChange={(e) => setDataFechamento(e.target.value)}
              disabled={loading || disabled}
              className="h-10 text-sm placeholder:text-muted-foreground/45"
            />
          </div>

          {/* Botão de Ação Primária */}
          <div>
            <Button
              type="submit"
              disabled={!isFormValid || loading || disabled}
              className="w-full h-10 min-h-[44px] font-medium"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Consolidando...
                </>
              ) : (
                'Consolidar fechamento'
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
