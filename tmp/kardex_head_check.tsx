import React, { useEffect, useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Filter, Loader2, PackageSearch } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'
import { fetchSaldoEstoque, type SaldoFilialResponse } from '@/services/movimentacoes-estoque'
import { toast } from '@/components/ui/use-toast'

interface ItemOpcao {
  id: string
  nome: string
  tipo: 'sku' | 'produto'
  estoqueAtual: number
  custo: number
  unidade: string
  filial: string
}
