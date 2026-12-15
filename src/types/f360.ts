import type { RecordModel } from 'pocketbase'

export interface F360EndpointResult {
  path: string
  status: number
  preview: string
}

export interface F360TestResponse {
  loginSuccess: boolean
  jwtReceived: boolean
  endpoints: F360EndpointResult[]
  error: string
}

export interface F360TestReportResponse {
  step: string
  success: boolean
  loginSuccess: boolean
  reportId: string
  reportOk: boolean
  downloadStatus: number
  downloadPreview: string
  error: string
}

export interface F360Sync extends RecordModel {
  id: string
  tipo: string
  status: string
  report_id: string | null
  data_inicio: string | null
  data_fim: string | null
  dados: any | null
  erro: string | null
  tentativas: number
  webhook_recebido: boolean
  created: string
  updated: string
}

export interface F360SyncResponse {
  success: boolean
  sync_id: string
  report_id: string
  report_ok: boolean
  webhook_enabled: boolean
}

export interface F360CheckPendingResponse {
  checked: number
  completed: number
  failed: number
  remaining: number
  error: string
}
