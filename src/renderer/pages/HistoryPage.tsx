import React, { useState, useEffect } from "react"
import { Download, RefreshCw, FileText, CheckCircle2, XCircle, Clock, ChevronDown, ChevronRight } from "lucide-react"
import { Button }     from "@/components/ui/button"
import { Badge }      from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn }         from "@/lib/utils"
import * as api       from "@/lib/api"

type BatchSummary = Awaited<ReturnType<typeof api.getBatches>>[number]
type FileResult   = Awaited<ReturnType<typeof api.getBatchResults>>[number]

export function HistoryPage({ onToast }: { onToast: (msg: string, v?: string) => void }) {
  const [batches,  setBatches]  = useState<BatchSummary[]>([])
  const [loading,  setLoading]  = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [files,    setFiles]    = useState<Record<string, FileResult[]>>({})

  const load = async () => {
    setLoading(true)
    const b = await api.getBatches().catch(() => [] as BatchSummary[])
    setBatches(b)
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  const toggle = async (id: string) => {
    if (expanded === id) { setExpanded(null); return }
    setExpanded(id)
    // Only fetch if we don't have them yet
    if (!files[id]) {
      const r = await api.getBatchResults(id).catch(() => [] as FileResult[])
      setFiles(prev => ({ ...prev, [id]: r }))
    }
  }

  const exportBatch = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const d = await api.exportBatch(id).catch(err => ({ error: err.message } as { error: string }))
    if ("error" in d) { onToast("Export failed: " + d.error, "destructive"); return }
    onToast(`✓ Exported ${d.rows} rows → ${d.path}`, "success")
    await window.electron.openPath(d.path)
  }

  const statusVariant = (s: string) =>
    s === "done"        ? "success" :
    s === "running"     ? "default" :
    s === "cancelled"   ? "destructive" :
    s === "interrupted" ? "warning" : "outline"

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-card flex-shrink-0">
        <span className="text-sm font-mono font-semibold text-foreground flex-1">History</span>
        <span className="text-[10px] font-mono text-muted-foreground">
          {batches.length} batch{batches.length !== 1 ? "es" : ""}
        </span>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", loading && "animate-spin")} /> Refresh
        </Button>
      </div>

      {batches.length === 0 && !loading && (
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          <div className="text-center">
            <div className="text-4xl opacity-20 mb-3">📂</div>
            <p className="text-xs font-mono">No batches yet</p>
            <p className="text-[10px] font-mono text-muted-foreground/60 mt-1">
              Batches are saved automatically as you process documents
            </p>
          </div>
        </div>
      )}

      <ScrollArea className="flex-1">
        <div className="p-4 flex flex-col gap-2">
          {batches.map(b => {
            const pct    = b.total > 0 ? Math.round((b.accepted / b.total) * 100) : 0
            const isOpen = expanded === b.id
            const bFiles = files[b.id] || []

            return (
              <div key={b.id} className="border border-border rounded-sm overflow-hidden">

                {/* ── Batch header row ── */}
                <div
                  className="flex items-center gap-3 px-4 py-3 bg-card cursor-pointer hover:bg-accent/50 transition-colors"
                  onClick={() => toggle(b.id)}
                >
                  <span className="text-muted-foreground flex-shrink-0">
                    {isOpen
                      ? <ChevronDown  className="h-3.5 w-3.5" />
                      : <ChevronRight className="h-3.5 w-3.5" />}
                  </span>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-mono font-semibold text-foreground truncate">{b.name}</span>
                      <Badge variant={statusVariant(b.status)}>{b.status}</Badge>
                    </div>
                    <div className="flex items-center gap-4 text-[10px] font-mono text-muted-foreground">
                      <span>
                        {new Date(b.created).toLocaleDateString("en-GB", {
                          day: "2-digit", month: "short", year: "numeric",
                          hour: "2-digit", minute: "2-digit",
                        })}
                      </span>
                      <span className="flex items-center gap-1">
                        <FileText className="h-3 w-3" /> {b.total} files
                      </span>
                      <span className="flex items-center gap-1 text-ocr-green">
                        <CheckCircle2 className="h-3 w-3" /> {b.accepted} accepted
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="w-20 flex-shrink-0">
                    <div className="h-1 bg-border rounded-full overflow-hidden">
                      <div
                        className="h-full bg-ocr-green transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[9px] font-mono text-muted-foreground text-right mt-0.5">
                      {pct}% acc.
                    </div>
                  </div>

                  {b.accepted > 0 && (b.status === "done" || b.status === "interrupted") && (
                    <Button variant="success" size="sm" onClick={e => exportBatch(b.id, e)}>
                      <Download className="h-3 w-3 mr-1" /> Export
                    </Button>
                  )}
                </div>

                {/* ── Expanded detail ── */}
                {isOpen && (
                  <div className="border-t border-border bg-background">

                    {/* Stats strip */}
                    <div className="grid grid-cols-4 border-b border-border">
                      {[
                        { label: "Total",     val: b.total,    color: "text-foreground"       },
                        { label: "Processed", val: b.done,     color: "text-ocr-cyan"         },
                        { label: "Accepted",  val: b.accepted, color: "text-ocr-green"        },
                        { label: "Rejected",  val: b.done - b.accepted, color: "text-ocr-red" },
                      ].map(s => (
                        <div key={s.label} className="p-3 border-r border-border last:border-0 text-center">
                          <div className={cn("text-lg font-mono font-bold", s.color)}>{s.val}</div>
                          <div className="text-[9px] text-muted-foreground uppercase tracking-wider">{s.label}</div>
                        </div>
                      ))}
                    </div>

                    {/* File list */}
                    {bFiles.length > 0 ? (
                      <div className="max-h-56 overflow-y-auto">
                        {bFiles.map(r => (
                          <div key={r.file_id}
                            className="flex items-center gap-3 px-4 py-2 border-b border-border/40 last:border-0 hover:bg-accent/20 transition-colors">
                            <span className="flex-shrink-0">
                              {r.status === "accepted"
                                ? <CheckCircle2 className="h-3.5 w-3.5 text-ocr-green" />
                                : r.status === "rejected"
                                ? <XCircle className="h-3.5 w-3.5 text-ocr-red" />
                                : r.status === "error"
                                ? <XCircle className="h-3.5 w-3.5 text-destructive" />
                                : <Clock className="h-3.5 w-3.5 text-muted-foreground" />}
                            </span>
                            <span className="flex-1 text-[10px] font-mono text-foreground truncate">
                              {r.filename}
                            </span>
                            {r.ocr_conf != null && (
                              <span className="text-[9px] font-mono text-muted-foreground flex-shrink-0">
                                {Math.round(r.ocr_conf * 100)}%
                              </span>
                            )}
                            {r.ai_used && (
                              <Badge variant="purple" className="text-[8px] h-3.5 px-1 flex-shrink-0">
                                AI
                              </Badge>
                            )}
                            <Badge
                              variant={
                                r.status === "accepted" ? "success" :
                                r.status === "rejected" ? "destructive" :
                                r.status === "error"    ? "destructive" : "outline"
                              }
                              className="text-[8px] h-3.5 px-1 flex-shrink-0"
                            >
                              {r.status}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-6 text-center text-[10px] font-mono text-muted-foreground">
                        {isOpen ? "Loading files…" : ""}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </ScrollArea>
    </div>
  )
}
