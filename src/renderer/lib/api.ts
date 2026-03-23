import type { QBField, BatchConfig, BatchResult, BatchStatus, BatchSummary } from '../types';

const BATCH = 'http://localhost:9877/api';
const OCR   = 'http://localhost:9876/api';

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

// ── Fields ────────────────────────────────────────────────────────────────────
export const fetchFields = () =>
  get<{ fields: QBField[]; defaults: Record<string, string[]> }>(`${BATCH}/fields`);

// ── Batch ─────────────────────────────────────────────────────────────────────
export const startBatch   = (cfg: BatchConfig) => post<{ batch_id: string }>(`${BATCH}/batch/start`, cfg);
export const getBatch     = (id: string)        => get<BatchStatus>(`${BATCH}/batch/${id}`);
export const getBatches   = ()                   => get<BatchSummary[]>(`${BATCH}/batches`);
export const getBatchResults = (id: string)     => get<BatchResult[]>(`${BATCH}/batch/${id}/results`);
export const getBatchResult  = (id: string, fid: string) =>
  get<BatchResult>(`${BATCH}/batch/${id}/result/${fid}`);
export const reviewResult = (batchId: string, fileId: string, action: 'accepted' | 'rejected', fields: Record<string, string>) =>
  post<{ ok: boolean }>(`${BATCH}/batch/${batchId}/review`, { file_id: fileId, action, fields });
export const runAIExtract = (batchId: string, fileId: string) =>
  post<{ ok: boolean; fields: Record<string, string>; error?: string }>(`${BATCH}/batch/${batchId}/ai_extract`, { file_id: fileId });
export const exportBatch  = (batchId: string) =>
  post<{ ok: boolean; path: string; rows: number }>(`${BATCH}/batch/${batchId}/export`, {});
export const cancelBatch  = (batchId: string) =>
  post<{ ok: boolean }>(`${BATCH}/batch/${batchId}/cancel`, {});

// ── Preview / Thumb ───────────────────────────────────────────────────────────
export const getPreview = (path: string) =>
  post<{ b64: string; mime: string; w: number; h: number }>(`${BATCH}/preview`, { path });

// ── OCR Studio ────────────────────────────────────────────────────────────────
export const scanFile  = (path: string) => post<{ job_id: string }>(`${OCR}/scan`, { path });
export const getJob    = (id: string)   => get<{ status: string; progress: number; message: string; log: { t: number; pct: number; msg: string }[] }>(`${OCR}/job/${id}`);
export const getResult = (id: string)   => get<{ page_data: { b64: string; words: { text: string; conf: number; box: { x: number; y: number; w: number; h: number } }[]; w: number; h: number; ext: string }[]; words: number; conf: number; filename: string }>(`${OCR}/result/${id}`);
export const getHistory = ()            => get<{ job_id: string; filename: string; processed: string; pages: number; words: number; conf: number }[]>(`${OCR}/history`);
export const ping = () => get<{ ok: boolean; engine: string }>(`${BATCH}/ping`);


export const getAIProvider = () =>
  get<{ provider: string; name: string; model: string; configured: boolean }>(`${BATCH}/ai-provider`);

export const renameResult = (batchId: string, fileId: string, filename: string) =>
  post<{ ok: boolean }>(`${BATCH}/batch/${batchId}/rename`, { file_id: fileId, filename });

// ── Custom Fields ─────────────────────────────────────────────────────────────
export const getCustomFields = () =>
  get<import('@/types').CustomField[]>(`${BATCH}/custom-fields`);

export const saveCustomFields = (fields: import('@/types').CustomField[]) =>
  post<{ ok: boolean; count: number }>(`${BATCH}/custom-fields`, fields);
