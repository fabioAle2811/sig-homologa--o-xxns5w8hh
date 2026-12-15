import pb from '@/lib/pocketbase/client'
import type {
  F360TestResponse,
  F360TestReportResponse,
  F360Sync,
  F360SyncResponse,
  F360CheckPendingResponse,
} from '@/types/f360'

/**
 * Chama a rota customizada `POST /backend/v1/f360/test-connection` no backend
 * para testar a conexão com a API pública do F360.
 */
export async function testF360Connection(): Promise<F360TestResponse> {
  const res = await pb.send('/backend/v1/f360/test-connection', {
    method: 'POST',
    requestKey: null,
  })
  return {
    loginSuccess: !!res?.loginSuccess,
    jwtReceived: !!res?.jwtReceived,
    endpoints: Array.isArray(res?.endpoints) ? res.endpoints : [],
    error: typeof res?.error === 'string' ? res.error : '',
  }
}

/**
 * Chama a rota customizada `POST /backend/v1/f360/test-report` no backend
 * para gerar e baixar um relatório de teste na API pública do F360.
 */
export async function testF360Report(): Promise<F360TestReportResponse> {
  const res = await pb.send('/backend/v1/f360/test-report', {
    method: 'POST',
    requestKey: null,
  })
  return {
    step: typeof res?.step === 'string' ? res.step : '',
    success: !!res?.success,
    loginSuccess: !!res?.loginSuccess,
    reportId: typeof res?.reportId === 'string' ? res.reportId : '',
    reportOk: !!res?.reportOk,
    downloadStatus: typeof res?.downloadStatus === 'number' ? res.downloadStatus : 0,
    downloadPreview: typeof res?.downloadPreview === 'string' ? res.downloadPreview : '',
    error: typeof res?.error === 'string' ? res.error : '',
  }
}

/**
 * Busca todos os registros da coleção f360_syncs, ordenados por created desc.
 */
export async function fetchSyncs(): Promise<F360Sync[]> {
  return await pb.collection('f360_syncs').getFullList<F360Sync>({
    sort: '-created',
    requestKey: null,
  })
}

/**
 * Dispara uma nova sincronização chamando a rota customizada
 * `POST /backend/v1/f360/sync` no backend.
 */
export async function triggerSync(): Promise<F360SyncResponse> {
  const res = await pb.send('/backend/v1/f360/sync', {
    method: 'POST',
    requestKey: null,
  })
  return {
    success: !!res?.success,
    sync_id: typeof res?.sync_id === 'string' ? res.sync_id : '',
    report_id: typeof res?.report_id === 'string' ? res.report_id : '',
    report_ok: !!res?.report_ok,
    webhook_enabled: !!res?.webhook_enabled,
  }
}

/**
 * Verifica sincronizações pendentes chamando a rota customizada
 * `POST /backend/v1/f360/check-pending` no backend.
 */
export async function checkPending(): Promise<F360CheckPendingResponse> {
  const res = await pb.send('/backend/v1/f360/check-pending', {
    method: 'POST',
    requestKey: null,
  })
  return {
    checked: typeof res?.checked === 'number' ? res.checked : 0,
    completed: typeof res?.completed === 'number' ? res.completed : 0,
    failed: typeof res?.failed === 'number' ? res.failed : 0,
    remaining: typeof res?.remaining === 'number' ? res.remaining : 0,
    error: typeof res?.error === 'string' ? res.error : '',
  }
}
