import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Folder, Play, ChevronRight, Check, X, Zap, Download,
  FileText, Image as ImageIcon, RefreshCw, AlertCircle, Pencil, Plus } from 'lucide-react';
import { Button }     from '@/components/ui/button';
import { Input }      from '@/components/ui/input';
import { Label }      from '@/components/ui/label';
import { Badge }      from '@/components/ui/badge';
import { Progress }   from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator }  from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DocViewer }  from '@/components/viewer/DocViewer';
import { cn }         from '@/lib/utils';
import * as api       from '@/lib/api';
import type { QBField, FileItem, BatchResult, BatchStatus, BatchSummary, AIMode, CustomField } from '@/types';

type View = 'setup' | 'processing' | 'review';

const DOC_TYPES = [
  'Supplier Invoice','Customer Invoice','Credit Note','Debit Note',
  'Receipt','Payment Voucher','Bank Statement','Petty Cash','Journal Entry','Mixed',
];

const CAT_COLORS: Record<string, string> = {
  Document:   'text-ocr-cyan',
  Supplier:   'text-ocr-orange',
  Customer:   'text-ocr-green',
  Amounts:    'text-ocr-yellow',
  Tax:        'text-ocr-purple',
  Accounting: 'text-blue-400',
  Payment:    'text-pink-400',
};


export function BatchPage({ onToast }: { onToast: (msg: string, v?: string) => void }) {
  const [view, setView] = useState<View>('setup');

  // Setup
  const [folderPath, setFolderPath]     = useState('');
  const [files, setFiles]               = useState<FileItem[]>([]);
  const [allFields, setAllFields]       = useState<QBField[]>([]);
  const [fieldDefaults, setFieldDefaults] = useState<Record<string, string[]>>({});
  const [selFields, setSelFields]       = useState<Set<string>>(new Set());
  const [docType, setDocType]           = useState('');
  const [aiMode, setAiMode]             = useState<AIMode>('off');
  const [aiThreshold, setAiThreshold]   = useState(80);
  const [batchName, setBatchName]       = useState('');
  const [activeCat, setActiveCat]       = useState('All');

  // Custom fields (persistent from Settings + per-batch additions)
  const [globalCustomFields, setGlobalCustomFields] = useState<CustomField[]>([]);
  const [batchCustomFields,  setBatchCustomFields]  = useState<CustomField[]>([]);
  const [showAddCustom,      setShowAddCustom]      = useState(false);
  const [newCFLabel,         setNewCFLabel]         = useState('');
  const [newCFType,          setNewCFType]          = useState<CustomField['type']>('str');
  const [newCFAI,            setNewCFAI]            = useState(false);

  // Batch
  const [curBatchId, setCurBatchId]     = useState('');
  const [batchStatus, setBatchStatus]   = useState<BatchStatus | null>(null);
  const [batches, setBatches]           = useState<BatchSummary[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Review
  const [results, setResults]           = useState<BatchResult[]>([]);
  const [curResult, setCurResult]       = useState<BatchResult | null>(null);
  const [fieldValues, setFieldValues]   = useState<Record<string, string>>({});
  const [loadingAI, setLoadingAI]       = useState(false);
  const [renamingId, setRenamingId]     = useState<string | null>(null);
  const [renameVal, setRenameVal]       = useState('');
  const [queueW, setQueueW]                 = useState(220);

  const startQueueResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = queueW;
    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX;
      setQueueW(Math.max(140, Math.min(400, startW + delta)));
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [queueW]);

  useEffect(() => {
    api.fetchFields().then(d => {
      setAllFields(d.fields);
      setFieldDefaults(d.defaults);
    }).catch(() => {});
    api.getCustomFields().then(setGlobalCustomFields).catch(() => {});
    setBatchName('Batch_' + new Date().toISOString().slice(0, 10));
    loadBatches();
  }, []);

  const loadBatches = async () => {
    const list = await api.getBatches().catch(() => [] as BatchSummary[]);
    setBatches(list);
  };

  // ── Setup ──────────────────────────────────────────────────────────────────
  const browseFolder = async () => {
    const p = await window.electron.openFolder();
    if (!p) return;
    setFolderPath(p);
    const items = await window.electron.readDir(p);
    setFiles(items.filter(i => i.type === 'file').map(i => ({ ...i, selected: true })));
  };

  const pickDocType = (type: string) => {
    setDocType(type);
    setSelFields(new Set(fieldDefaults[type] || []));
  };

  const toggleField = (key: string) => {
    setSelFields(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const cats = ['All', ...Array.from(new Set(allFields.map(f => f.cat))), ...(globalCustomFields.length || batchCustomFields.length ? ['Custom'] : [])];
  const allCustomFields = [...globalCustomFields, ...batchCustomFields];
  const visibleFields = activeCat === 'All'
    ? [...allFields, ...allCustomFields]
    : activeCat === 'Custom'
      ? allCustomFields
      : allFields.filter(f => f.cat === activeCat);
  const selectedFiles = files.filter(f => f.selected);
  const canStart = selectedFiles.length > 0 && selFields.size > 0;

  const startBatch = async () => {
    const qbFields = allFields.filter(f => selFields.has(f.key));
    const customSelected = allCustomFields.filter(f => selFields.has(f.key));
    const fields = [...qbFields, ...customSelected] as (QBField | CustomField)[];
    const d = await api.startBatch({
      files: selectedFiles.map(f => f.path),
      fields,
      ai_mode: aiMode,
      ai_threshold: aiThreshold / 100,
      name: batchName || 'Batch_' + Date.now(),
    }).catch(e => { onToast('Failed to start: ' + e.message, 'destructive'); return null; });
    if (!d) return;
    setCurBatchId(d.batch_id);
    setView('processing');
    startPoll(d.batch_id);
    loadBatches();
  };

  // ── Polling ────────────────────────────────────────────────────────────────
  const startPoll = (bid: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => pollBatch(bid), 1200);
  };

  const pollBatch = async (bid: string) => {
    const s = await api.getBatch(bid).catch(() => null);
    if (!s) return;
    setBatchStatus(s);
    const res = await api.getBatchResults(bid).catch(() => [] as BatchResult[]);
    setResults(res);
    if (s.status === 'done' || s.status === 'cancelled') {
      if (pollRef.current) clearInterval(pollRef.current);
      loadBatches();
    }
  };

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  // ── Review ─────────────────────────────────────────────────────────────────
  const openResult = useCallback(async (fid: string) => {
    if (!curBatchId) return;
    const r = await api.getBatchResult(curBatchId, fid).catch(() => null);
    if (!r) return;
    setCurResult(r);
    setFieldValues(r.fields || {});
  }, [curBatchId]);

  const acceptDoc = async () => {
    if (!curResult || !curBatchId) return;
    await api.reviewResult(curBatchId, curResult.file_id, 'accepted', fieldValues);
    onToast('✓ Accepted: ' + curResult.filename, 'success');
    setCurResult(prev => prev ? { ...prev, status: 'accepted' } : null);
    const res = await api.getBatchResults(curBatchId).catch(() => results);
    setResults(res);
    const next = res.find(r => r.status === 'pending' && r.file_id !== curResult.file_id);
    if (next) openResult(next.file_id);
  };

  const rejectDoc = async () => {
    if (!curResult || !curBatchId) return;
    await api.reviewResult(curBatchId, curResult.file_id, 'rejected', {});
    onToast('✕ Rejected: ' + curResult.filename, 'destructive');
    setCurResult(prev => prev ? { ...prev, status: 'rejected' } : null);
    const res = await api.getBatchResults(curBatchId).catch(() => results);
    setResults(res);
    const next = res.find(r => r.status === 'pending' && r.file_id !== curResult.file_id);
    if (next) openResult(next.file_id);
  };

  const renameFile = async (newName: string) => {
    if (!curResult || !curBatchId || !newName.trim()) return;
    await api.renameResult(curBatchId, curResult.file_id, newName.trim()).catch(() => null);
    setCurResult(prev => prev ? { ...prev, filename: newName.trim() } : null);
    setResults(prev => prev.map(r => r.file_id === curResult.file_id ? { ...r, filename: newName.trim() } : r));
    setRenamingId(null);
  };

  const runAI = async () => {
    if (!curResult || !curBatchId) return;
    setLoadingAI(true);
    const d = await api.runAIExtract(curBatchId, curResult.file_id).catch(() => null);
    setLoadingAI(false);
    if (!d || d.error) { onToast('AI failed: ' + (d?.error || 'unknown'), 'destructive'); return; }
    setFieldValues(d.fields || {});
    setCurResult(prev => prev ? { ...prev, ai_used: true, fields: d.fields } : null);
    onToast('AI extraction complete', 'purple');
  };

  const exportExcel = async () => {
    if (!curBatchId) return;
    const d = await api.exportBatch(curBatchId).catch(e => ({ error: e.message } as { error: string }));
    if ('error' in d) { onToast('Export failed: ' + d.error, 'destructive'); return; }
    onToast(`✓ Exported ${d.rows} rows → ${d.path}`, 'success');
    await window.electron.openPath(d.path);
  };

  const openBatch = async (bid: string) => {
    setCurBatchId(bid);
    const s = await api.getBatch(bid).catch(() => null);
    if (!s) return;
    setBatchStatus(s);
    const res = await api.getBatchResults(bid).catch(() => [] as BatchResult[]);
    setResults(res);
    if (s.status === 'running' || s.status === 'queued') {
      setView('processing');
      startPoll(bid);
    } else {
      setView('review');
      const first = res.find(r => r.status === 'pending');
      if (first) openResult(first.file_id);
    }
  };


  const accepted = results.filter(r => r.status === 'accepted').length;
  const rejected = results.filter(r => r.status === 'rejected').length;
  const pending  = results.filter(r => r.status === 'pending').length;

  const FieldInput = ({ f }: { f: QBField }) => {
    const val = fieldValues[f.qb] || '';
    const cls = 'w-full text-xs font-mono';
    if (f.type === 'enum' && f.options) {
      return (
        <Select value={val} onValueChange={v => setFieldValues(prev => ({ ...prev, [f.qb]: v }))}>
          <SelectTrigger className={cls}><SelectValue placeholder="Select..." /></SelectTrigger>
          <SelectContent>
            {f.options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    return (
      <Input
        className={cls}
        value={val}
        placeholder={f.type === 'date' ? 'DD/MM/YYYY' : f.type === 'amount' ? '0.00' : ''}
        onChange={e => setFieldValues(prev => ({ ...prev, [f.qb]: e.target.value }))}
      />
    );
  };


  // ══════════════════════════════════════════════════════════════════════════
  return (
    <div className="flex h-full overflow-hidden">
      {/* Left sidebar: batch list */}
      <div className="w-52 flex-shrink-0 border-r border-border flex flex-col bg-card">
        <div className="px-3 py-2 border-b border-border flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Batches</span>
          <Button variant="ghost" size="sm" className="h-5 px-1.5 text-[9px]" onClick={() => setView('setup')}>+ New</Button>
        </div>
        <ScrollArea className="flex-1">
          {batches.map(b => (
            <button key={b.id} onClick={() => openBatch(b.id)}
              className={cn('w-full text-left px-3 py-2 border-b border-border hover:bg-accent transition-colors',
                b.id === curBatchId && 'bg-ocr-cyan/5 border-l-2 border-l-ocr-cyan'
              )}>
              <div className="text-[10px] font-mono text-foreground truncate">{b.name}</div>
              <div className="flex items-center gap-2 mt-0.5">
                <Badge variant={b.status==='done'?'success':b.status==='running'?'default':'outline'} className="text-[8px] h-3.5">{b.status}</Badge>
                <span className="text-[9px] text-muted-foreground">{b.done}/{b.total}</span>
                <span className="text-[9px] text-ocr-green ml-auto">{b.accepted}✓</span>
              </div>
            </button>
          ))}
          {batches.length === 0 && (
            <div className="p-4 text-center text-[10px] font-mono text-muted-foreground">No batches yet</div>
          )}
        </ScrollArea>
      </div>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">

        {/* ── SETUP ── */}
        {view === 'setup' && (
          <ScrollArea className="flex-1">
            <div className="p-6 max-w-3xl">
              <h1 className="font-display text-xl font-bold text-foreground mb-1">New Batch</h1>
              <p className="text-xs text-muted-foreground mb-6">Configure folder, document type, fields, and AI options</p>

              <Section step="1" label="Source Folder" color="text-ocr-cyan">
                <div className="flex gap-2">
                  <Input value={folderPath} onChange={e => setFolderPath(e.target.value)}
                    placeholder="C:\invoices_input" className="flex-1"
                    onKeyDown={e => e.key === 'Enter' && browseFolder()} />
                  <Button variant="ghost" onClick={browseFolder}><Folder className="h-3.5 w-3.5 mr-1"/>Browse</Button>
                </div>
                {files.length > 0 && (
                  <div className="mt-3">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-[10px] font-mono text-muted-foreground flex-1">
                        {selectedFiles.length} of {files.length} files selected
                      </span>
                      <Button variant="ghost" size="sm" className="h-5 text-[9px]" onClick={() => setFiles(f=>f.map(x=>({...x,selected:true})))}>All</Button>
                      <Button variant="ghost" size="sm" className="h-5 text-[9px]" onClick={() => setFiles(f=>f.map(x=>({...x,selected:false})))}>None</Button>
                    </div>
                    <ScrollArea className="border border-border rounded-sm" style={{ maxHeight: '220px' }}>
                      {files.map((f, i) => (
                        <div key={f.path} className="flex items-center gap-2 px-3 py-1.5 border-b border-border last:border-0 hover:bg-accent">
                          <input type="checkbox" checked={f.selected ?? true} className="accent-ocr-cyan"
                            onChange={e => setFiles(prev => prev.map((x,j) => j===i?{...x,selected:e.target.checked}:x))} />
                          {f.ext === '.pdf' ? <FileText className="h-3 w-3 text-muted-foreground flex-shrink-0"/> : <ImageIcon className="h-3 w-3 text-muted-foreground flex-shrink-0"/>}
                          <span className="text-[10px] font-mono text-foreground flex-1 truncate">{f.name}</span>
                          <span className="text-[9px] text-muted-foreground">{f.kb}KB</span>
                        </div>
                      ))}
                    </ScrollArea>
                  </div>
                )}
              </Section>

              <Section step="2" label="Document Type" color="text-ocr-orange">
                <div className="flex flex-wrap gap-2">
                  {DOC_TYPES.map(t => (
                    <button key={t} onClick={() => pickDocType(t)}
                      className={cn('px-3 py-1.5 text-[10px] font-mono border rounded-sm transition-all',
                        docType===t ? 'border-ocr-cyan bg-ocr-cyan/10 text-ocr-cyan' : 'border-border text-muted-foreground hover:border-border/80 hover:text-foreground'
                      )}>{t}</button>
                  ))}
                </div>
              </Section>

              <Section step="3" label="Fields to Extract" color="text-ocr-green">
                <div className="flex gap-1.5 flex-wrap mb-3">
                  {cats.map(cat => (
                    <button key={cat} onClick={() => setActiveCat(cat)}
                      className={cn('px-2 py-0.5 text-[9px] font-mono border rounded-sm uppercase tracking-wider transition-all',
                        activeCat===cat ? 'border-ocr-cyan text-ocr-cyan bg-ocr-cyan/5' : 'border-border text-muted-foreground hover:border-border/80'
                      )}>{cat}</button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {visibleFields.map(f => (
                    <button key={f.key} onClick={() => toggleField(f.key)}
                      className={cn('flex items-start gap-2 p-2 border rounded-sm text-left transition-all',
                        selFields.has(f.key) ? 'border-ocr-cyan bg-ocr-cyan/5' : 'border-border hover:bg-accent'
                      )}>
                      <input type="checkbox" checked={selFields.has(f.key)} readOnly className="accent-ocr-cyan mt-0.5 flex-shrink-0"/>
                      <div>
                        <div className="text-[10px] font-mono text-foreground">{f.desc}</div>
                        <div className={cn('text-[9px] font-mono', CAT_COLORS[f.cat] || 'text-muted-foreground')}>QB: {f.qb}</div>
                      </div>
                    </button>
                  ))}
                </div>
                <div className="mt-3 text-[10px] font-mono text-muted-foreground">
                  <span className="text-ocr-cyan font-semibold">{selFields.size}</span> fields selected
                </div>

                {/* ── Custom fields (global + batch-specific) ── */}
                {allCustomFields.length > 0 && (
                  <div className="mt-3 border-t border-border/50 pt-3">
                    <p className="text-[9px] font-mono text-ocr-purple mb-2 uppercase tracking-wider">Custom Fields</p>
                    <div className="grid grid-cols-2 gap-2">
                      {allCustomFields.map(f => (
                        <button key={f.key} onClick={() => toggleField(f.key)}
                          className={cn('flex items-start gap-2 p-2 border rounded-sm text-left transition-all',
                            selFields.has(f.key) ? 'border-ocr-purple bg-ocr-purple/5' : 'border-border hover:bg-accent'
                          )}>
                          <input type="checkbox" checked={selFields.has(f.key)} readOnly className="accent-ocr-purple mt-0.5 flex-shrink-0"/>
                          <div>
                            <div className="text-[10px] font-mono text-foreground">{f.qb}</div>
                            <div className="text-[9px] font-mono text-ocr-purple flex items-center gap-1">
                              {f.ai_extract ? '✦ AI' : '✎ Manual'} · {f.type}
                              {batchCustomFields.includes(f) && <span className="text-muted-foreground/50">(this batch)</span>}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── Add one-off field for this batch ── */}
                <div className="mt-3 border-t border-border/50 pt-3">
                  {!showAddCustom ? (
                    <button onClick={() => setShowAddCustom(true)}
                      className="text-[9px] font-mono text-muted-foreground hover:text-ocr-cyan flex items-center gap-1 transition-colors">
                      <Plus className="h-3 w-3"/> Add custom field for this batch
                    </button>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <p className="text-[9px] font-mono text-ocr-cyan uppercase tracking-wider">New Field (this batch only)</p>
                      <div className="flex gap-2">
                        <Input
                          value={newCFLabel}
                          onChange={e => setNewCFLabel(e.target.value)}
                          placeholder="Field label"
                          className="flex-1 font-mono text-[11px] h-7"
                          autoFocus
                        />
                        <Select value={newCFType} onValueChange={v => setNewCFType(v as CustomField['type'])}>
                          <SelectTrigger className="w-24 h-7 text-[10px] font-mono">
                            <SelectValue/>
                          </SelectTrigger>
                          <SelectContent>
                            {[['str','Text'],['amount','Amount'],['date','Date'],['enum','Enum']].map(([v,l]) => (
                              <SelectItem key={v} value={v} className="text-[10px] font-mono">{l}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setNewCFAI(a => !a)}
                          className={cn('flex items-center gap-1 px-2 py-1 text-[9px] font-mono border rounded-sm transition-all',
                            newCFAI ? 'border-ocr-purple/50 text-ocr-purple bg-ocr-purple/10' : 'border-border text-muted-foreground'
                          )}>
                          ✦ AI Extract
                        </button>
                        <Button size="sm" className="h-7 text-[10px]"
                          disabled={!newCFLabel.trim()}
                          onClick={() => {
                            const key = 'custom_' + Date.now();
                            const cf: CustomField = { key, qb: newCFLabel.trim(), desc: newCFLabel.trim(), type: newCFType, ai_extract: newCFAI, cat: 'Custom' };
                            setBatchCustomFields(prev => [...prev, cf]);
                            setSelFields(prev => { const n = new Set(prev); n.add(key); return n; });
                            setNewCFLabel(''); setNewCFType('str'); setNewCFAI(false); setShowAddCustom(false);
                          }}>
                          Add
                        </Button>
                        <button onClick={() => setShowAddCustom(false)} className="text-[9px] font-mono text-muted-foreground hover:text-foreground">Cancel</button>
                      </div>
                    </div>
                  )}
                </div>
              </Section>

              <Section step="4" label="AI Extraction" color="text-ocr-purple">
                <div className="flex flex-col gap-2">
                  {(['off','always','low_conf'] as AIMode[]).map(mode => (
                    <label key={mode} onClick={() => setAiMode(mode)}
                      className={cn('flex items-start gap-3 p-3 border rounded-sm cursor-pointer transition-all',
                        aiMode===mode ? 'border-ocr-purple bg-ocr-purple/5' : 'border-border hover:bg-accent'
                      )}>
                      <input type="radio" name="aimode" checked={aiMode===mode} readOnly className="accent-ocr-purple mt-0.5"/>
                      <div>
                        <div className="text-[10px] font-mono text-foreground">
                          {mode==='off' ? 'Off — OCR text only' : mode==='always' ? 'Always — run AI on every document' : 'Smart — only when OCR confidence is low'}
                        </div>
                        <div className="text-[9px] text-muted-foreground mt-0.5">
                          {mode==='off' ? 'Fill fields manually during review' :
                           mode==='always' ? 'AI extracts all fields automatically' :
                           <span className="flex items-center gap-1">Run AI when confidence &lt;
                             <input type="number" value={aiThreshold} min={0} max={100}
                               onChange={e => setAiThreshold(+e.target.value)}
                               onClick={e => e.stopPropagation()}
                               className="w-10 bg-background border border-border px-1 text-center text-[9px] font-mono text-foreground"/>%
                           </span>}
                        </div>
                      </div>
                    </label>
                  ))}
                  <div className="mt-1 p-2 bg-card border border-border rounded-sm text-[9px] font-mono text-muted-foreground">
                    Configure AI providers in <span className="text-ocr-cyan">Settings → AI Extraction</span>
                  </div>
                </div>
              </Section>

              <Section step="5" label="Batch Name" color="text-ocr-yellow">
                <Input value={batchName} onChange={e => setBatchName(e.target.value)} placeholder="e.g. Supplier_Invoices_March_2025"/>
              </Section>

              <div className="flex items-center gap-3 mt-2">
                <span className="text-[10px] font-mono text-muted-foreground flex-1">
                  {canStart ? `${selectedFiles.length} files · ${selFields.size} fields · AI: ${aiMode}` : 'Select files and fields to begin'}
                </span>
                <Button onClick={startBatch} disabled={!canStart}>
                  <Play className="h-3.5 w-3.5 mr-1"/> Start Batch
                </Button>
              </div>
            </div>
          </ScrollArea>
        )}

        {/* ── PROCESSING ── */}
        {view === 'processing' && batchStatus && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="p-4 border-b border-border bg-card flex-shrink-0">
              <div className="flex items-center gap-3 mb-2">
                <h2 className="text-sm font-mono font-semibold text-foreground flex-1">{batchStatus.name}</h2>
                <Badge variant={batchStatus.status==='done'?'success':batchStatus.status==='running'?'default':'outline'}>
                  {batchStatus.status}
                </Badge>
                <Button variant="ghost" size="sm" onClick={() => api.cancelBatch(curBatchId)}>Cancel</Button>
                {batchStatus.done > 0 && (
                  <Button size="sm" onClick={() => { setView('review'); const first=results.find(r=>r.status==='pending'); if(first)openResult(first.file_id); }}>
                    Review Now <ChevronRight className="h-3.5 w-3.5 ml-1"/>
                  </Button>
                )}
              </div>
              <Progress value={batchStatus.total > 0 ? (batchStatus.done/batchStatus.total)*100 : 0} className="mb-2"/>
              <div className="flex gap-6 text-[10px] font-mono text-muted-foreground">
                <span>Total: <b className="text-foreground">{batchStatus.total}</b></span>
                <span>Done: <b className="text-foreground">{batchStatus.done}</b></span>
                <span>Pending: <b className="text-ocr-yellow">{batchStatus.pending_review}</b></span>
                <span>Accepted: <b className="text-ocr-green">{batchStatus.accepted}</b></span>
              </div>
              {batchStatus.current_file && (
                <div className="mt-1 text-[10px] font-mono text-ocr-cyan flex items-center gap-1">
                  <RefreshCw className="h-2.5 w-2.5 animate-spin"/> {batchStatus.current_file}
                </div>
              )}
            </div>
            <ScrollArea className="flex-1 p-4">
              {results.map(r => {
                const conf = r.ocr_conf || 0;
                return (
                  <div key={r.file_id} className="flex items-center gap-3 py-2 border-b border-border last:border-0 font-mono text-[10px]">
                    {r.status==='accepted' ? <Check className="h-3 w-3 text-ocr-green flex-shrink-0"/> :
                     r.status==='rejected' ? <X className="h-3 w-3 text-ocr-red flex-shrink-0"/> :
                     r.error ? <AlertCircle className="h-3 w-3 text-ocr-red flex-shrink-0"/> :
                     <div className="h-3 w-3 rounded-full bg-ocr-yellow flex-shrink-0"/>}
                    {r.filename?.endsWith('.pdf') ? <FileText className="h-3 w-3 text-muted-foreground flex-shrink-0"/> : <ImageIcon className="h-3 w-3 text-muted-foreground flex-shrink-0"/>}
                    <span className="flex-1 text-foreground truncate">{r.filename}</span>
                    <span className={conf>=0.8?'text-ocr-green':conf>=0.6?'text-ocr-yellow':'text-ocr-red'}>{Math.round(conf*100)}%</span>
                    {r.ai_used && <Badge variant="purple" className="text-[8px] h-4">AI</Badge>}
                    {r.error && <span className="text-ocr-red text-[9px] truncate max-w-24">{r.error}</span>}
                  </div>
                );
              })}
            </ScrollArea>
          </div>
        )}

        {/* ── REVIEW ── */}
        {view === 'review' && (
          <div className="flex-1 flex overflow-hidden min-h-0">

            {/* Queue strip — fixed width, scrollable list */}
            <div
              className="flex flex-col overflow-hidden border-r border-border bg-card flex-shrink-0"
              style={{ width: queueW }}
            >
              {/* Header */}
              <div className="px-3 py-1.5 border-b border-border flex items-center justify-between flex-shrink-0">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Queue</span>
                <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums">
                  <span className="text-ocr-yellow">{pending}⋯</span>
                  <span className="text-ocr-green">{accepted}✓</span>
                  <span className="text-ocr-red">{rejected}✕</span>
                </div>
              </div>
              {/* File list */}
              <div className="overflow-y-auto flex-1">
                {results.map(r => {
                  const conf = r.ocr_conf || 0;
                  const isActive = curResult?.file_id === r.file_id;
                  return (
                    <button key={r.file_id} onClick={() => openResult(r.file_id)}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-2 border-b border-border/50 text-left transition-colors',
                        isActive
                          ? 'bg-ocr-cyan/5 border-l-2 border-l-ocr-cyan'
                          : 'hover:bg-accent border-l-2 border-l-transparent'
                      )}>
                      <div className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0',
                        r.status === 'pending'  ? 'bg-ocr-yellow' :
                        r.status === 'accepted' ? 'bg-ocr-green'  :
                        r.status === 'rejected' ? 'bg-ocr-red'    : 'bg-muted-foreground'
                      )}/>
                      {r.filename?.endsWith('.pdf')
                        ? <FileText className="h-3 w-3 text-muted-foreground/50 flex-shrink-0"/>
                        : <ImageIcon className="h-3 w-3 text-muted-foreground/50 flex-shrink-0"/>}
                      <span className={cn('flex-1 text-[10px] font-mono truncate',
                        isActive ? 'text-foreground' : 'text-muted-foreground'
                      )}>{r.filename}</span>
                      <span className={cn('text-[9px] font-mono flex-shrink-0 tabular-nums',
                        conf >= 0.8 ? 'text-ocr-green' : conf >= 0.6 ? 'text-ocr-yellow' : 'text-ocr-red'
                      )}>{Math.round(conf * 100)}%</span>
                    </button>
                  );
                })}
                {results.length === 0 && (
                  <p className="text-[10px] font-mono text-muted-foreground/50 text-center py-8">No files yet</p>
                )}
              </div>
            </div>

            {/* Queue resize handle */}
            <div
              className="w-[5px] flex-shrink-0 cursor-col-resize bg-border/40 hover:bg-ocr-cyan/50 active:bg-ocr-cyan/70 transition-colors group flex items-center justify-center"
              onMouseDown={startQueueResize}
            >
              <div className="flex flex-col gap-[3px] opacity-0 group-hover:opacity-100 transition-opacity">
                {[0,1,2].map(i => <div key={i} className="w-[3px] h-[3px] rounded-full bg-ocr-cyan/80"/>)}
              </div>
            </div>

            {/* DocViewer — canvas always visible on left, right panel has Fields/OCR/JSON tabs */}
            <div className="flex-1 flex flex-col overflow-hidden min-w-0">
              {/* File info bar with inline rename */}
              <div className="px-3 py-1 border-b border-border bg-card/60 flex items-center gap-2 flex-shrink-0 min-w-0">
                {renamingId === curResult?.file_id ? (
                  <input
                    autoFocus
                    className="flex-1 text-[10px] font-mono bg-background border border-ocr-cyan/50 rounded-sm px-2 py-0.5 text-foreground outline-none min-w-0"
                    value={renameVal}
                    onChange={e => setRenameVal(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') renameFile(renameVal);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    onBlur={() => { if (renameVal.trim()) renameFile(renameVal); else setRenamingId(null); }}
                  />
                ) : (
                  <button
                    className="flex-1 text-[10px] font-mono text-foreground truncate text-left group flex items-center gap-1 min-w-0"
                    onClick={() => { if (curResult) { setRenamingId(curResult.file_id); setRenameVal(curResult.filename); } }}
                    title="Click to rename"
                  >
                    <span className="truncate">{curResult?.filename || '—'}</span>
                    {curResult && <Pencil className="h-2.5 w-2.5 text-muted-foreground/30 group-hover:text-ocr-cyan/70 flex-shrink-0 transition-colors" />}
                  </button>
                )}
                {curResult && !renamingId && (
                  <span className="text-[9px] font-mono text-muted-foreground/60 flex-shrink-0">
                    {Math.round((curResult.ocr_conf || 0) * 100)}% OCR
                  </span>
                )}
                {curResult?.ai_used && <Badge variant="purple" className="text-[8px] h-4 flex-shrink-0">AI</Badge>}
              </div>
              <DocViewer
                b64={curResult?.b64}
                mime="image/png"
                srcW={curResult?.img_w}
                srcH={curResult?.img_h}
                words={curResult?.words}
                ocrText={curResult?.ocr_text}
                extractedFields={fieldValues}
                fieldDefs={[
                  ...allFields.filter(f => selFields.size === 0 || selFields.has(f.key)),
                  ...allCustomFields.filter(f => selFields.has(f.key)),
                ]}
                onFieldChange={(qb, val) => setFieldValues(prev => ({ ...prev, [qb]: val }))}
                onAccept={acceptDoc}
                onReject={rejectDoc}
                onSkip={() => {
                  const next = results.find(r => r.status === 'pending' && r.file_id !== curResult?.file_id);
                  if (next) openResult(next.file_id);
                }}
                onClear={() => setFieldValues({})}
                onRunAI={runAI}
                onExport={accepted > 0 ? exportExcel : undefined}
                canReview={!!(curResult && curResult.status === 'pending')}
                aiUsed={curResult?.ai_used ?? false}
                aiLoading={loadingAI}
                exportCount={accepted}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ step, label, color, children }: { step: string; label: string; color: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 border border-border rounded-sm overflow-hidden">
      <div className="px-4 py-2 bg-card border-b border-border flex items-center gap-2">
        <span className={cn('text-[10px] font-mono font-bold', color)}>{step}</span>
        <Separator orientation="vertical" className="h-3"/>
        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{label}</span>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}
