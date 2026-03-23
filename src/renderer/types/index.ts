export type DocType =
  | 'Supplier Invoice'
  | 'Customer Invoice'
  | 'Credit Note'
  | 'Debit Note'
  | 'Receipt'
  | 'Payment Voucher'
  | 'Bank Statement'
  | 'Petty Cash'
  | 'Journal Entry'
  | 'Mixed'
  | 'Other';

export type FieldType = 'str' | 'date' | 'amount' | 'pin' | 'enum';

export interface QBField {
  key: string;
  qb: string;
  desc: string;
  type: FieldType;
  cat: string;
  options?: string[];
}

export interface WordBox {
  text: string;
  conf: number;
  box: { x: number; y: number; w: number; h: number };
}

export interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'dir';
  ext: string;
  kb: number;
  selected?: boolean;
}

export interface BatchResult {
  file_id: string;
  filename: string;
  filepath: string;
  ocr_text?: string;
  ocr_conf: number;
  words?: WordBox[];
  b64?: string;
  img_w?: number;
  img_h?: number;
  ai_used: boolean;
  ai_error?: string;
  fields: Record<string, string>;
  status: 'pending' | 'accepted' | 'rejected' | 'error';
  processed: string;
  error?: string;
}

export interface BatchStatus {
  id: string;
  name: string;
  status: 'queued' | 'running' | 'done' | 'cancelled';
  total: number;
  done: number;
  current_file: string;
  pending_review: number;
  accepted: number;
  rejected: number;
}

export interface BatchSummary {
  id: string;
  name: string;
  status: string;
  total: number;
  done: number;
  accepted: number;
  created: string;
}

export type AIMode = 'off' | 'always' | 'low_conf';

export interface CustomField {
  key: string;          // unique id e.g. "custom_project_code"
  qb: string;           // display label / column header
  desc: string;         // description shown in UI
  type: FieldType;
  options?: string[];   // for enum type
  ai_extract: boolean;  // true = AI tries to fill it; false = manual only
  cat: 'Custom';
}

export interface BatchConfig {
  files: string[];
  fields: QBField[];
  ai_mode: AIMode;
  ai_threshold: number;
  name: string;
}

// Electron API exposed via preload
declare global {
  interface Window {
    electron: {
      openFolder:    () => Promise<string | null>;
      openFile:      () => Promise<string | null>;
      saveFile:      (name: string) => Promise<string | null>;
      openPath:      (p: string) => Promise<void>;
      readDir:       (p: string) => Promise<FileItem[]>;
      serverStatus:  () => Promise<{ batch: boolean; ocr: boolean; batchPort: number; ocrPort: number }>;
      onServerError: (cb: (data: { script: string; message: string }) => void) => void;
      onUpdaterStatus: (cb: (data: { status: string; version?: string; percent?: number }) => void) => void;
      installUpdate: () => Promise<void>;
    };
  }
}
