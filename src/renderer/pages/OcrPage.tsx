import React, { useState, useRef } from "react"
import { FolderOpen, ScanLine, FileText, Image as ImageIcon, RefreshCw, Copy } from "lucide-react"
import { Button }     from "@/components/ui/button"
import { Badge }      from "@/components/ui/badge"
import { Progress }   from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import { DocViewer }  from "@/components/viewer/DocViewer"
import { cn }         from "@/lib/utils"
import * as api       from "@/lib/api"
import type { WordBox } from "@/types"

interface OcrResult {
  jobId:    string
  filename: string
  pages:    { b64: string; words: WordBox[]; w: number; h: number }[]
  words:    number
  conf:     number
}

export function OcrPage({ onToast }: { onToast: (msg: string, v?: string) => void }) {
  const [scanning,      setScanning]      = useState(false)
  const [progress,      setProgress]      = useState(0)
  const [statusMsg,     setStatusMsg]     = useState("")
  const [result,        setResult]        = useState<OcrResult | null>(null)
  const [pageIdx,       setPageIdx]       = useState(0)
  const [highlightWord, setHighlightWord] = useState<number | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const openFile = async () => {
    const filePath = await window.electron.openFile()
    if (!filePath) return
    await scanPath(filePath)
  }

  const scanPath = async (path: string) => {
    setScanning(true); setProgress(5); setStatusMsg("Starting OCR…"); setResult(null); setHighlightWord(null)
    const { job_id } = await api.scanFile(path).catch(e => {
      onToast("Scan failed: " + e.message, "destructive"); setScanning(false); throw e
    })
    pollRef.current = setInterval(async () => {
      const job = await api.getJob(job_id).catch(() => null)
      if (!job) return
      setProgress(job.progress)
      setStatusMsg(job.message)
      if (job.status === "done") {
        clearInterval(pollRef.current!)
        const res = await api.getResult(job_id).catch(() => null)
        if (!res) { setScanning(false); onToast("Failed to get result", "destructive"); return }
        setResult({ jobId: job_id, filename: res.filename, pages: res.page_data, words: res.words, conf: res.conf })
        setPageIdx(0)
        setScanning(false)
        onToast(`✓ ${res.filename} — ${res.words} words, ${Math.round(res.conf * 100)}% confidence`, "success")
      }
      if (job.status === "error") {
        clearInterval(pollRef.current!)
        setScanning(false)
        onToast("OCR error: " + job.message, "destructive")
      }
    }, 800)
  }

  const curPage = result?.pages[pageIdx]

  // Word click in the right-panel word list → highlight in viewer
  const onWordTokenClick = (wi: number) => {
    setHighlightWord(wi === highlightWord ? null : wi)
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) await scanPath((file as File & { path?: string }).path ?? file.name)
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-card flex-shrink-0">
        <ScanLine className="h-4 w-4 text-ocr-cyan" />
        <span className="text-sm font-mono font-semibold text-foreground flex-1">OCR Studio</span>
        <Button onClick={openFile} disabled={scanning} variant="ghost" size="sm">
          <FolderOpen className="h-3.5 w-3.5 mr-1.5" /> Open File
        </Button>
        {result && (
          <div className="flex items-center gap-2">
            <Badge variant="success">{result.words} words</Badge>
            <Badge variant={result.conf >= 0.8 ? "success" : result.conf >= 0.6 ? "warning" : "destructive"}>
              {Math.round(result.conf * 100)}% conf
            </Badge>
            {result.pages.length > 1 && (
              <span className="text-[10px] font-mono text-muted-foreground">{result.pages.length} pages</span>
            )}
          </div>
        )}
      </div>

      {/* Progress */}
      {scanning && (
        <div className="px-4 py-2 border-b border-border bg-card flex-shrink-0">
          <div className="flex items-center gap-2 mb-1.5">
            <RefreshCw className="h-3 w-3 text-ocr-cyan animate-spin" />
            <span className="text-[10px] font-mono text-muted-foreground flex-1">{statusMsg}</span>
            <span className="text-[10px] font-mono text-ocr-cyan">{progress}%</span>
          </div>
          <Progress value={progress} />
        </div>
      )}

      {/* Content */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Viewer */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0" onDrop={onDrop} onDragOver={e => e.preventDefault()}>
          {!result && !scanning && (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-muted-foreground border-2 border-dashed border-border m-4 rounded-sm">
              <div className="text-5xl opacity-20">📄</div>
              <div className="text-center">
                <p className="text-xs font-mono mb-1">Drop a file here or click Open File</p>
                <p className="text-[10px] text-muted-foreground/60">Supports PDF, JPG, PNG, TIFF</p>
              </div>
              <Button onClick={openFile} variant="ghost">
                <FolderOpen className="h-3.5 w-3.5 mr-1.5" /> Browse
              </Button>
            </div>
          )}
          {(result || scanning) && (
            <DocViewer
              b64={curPage?.b64}
              mime="image/png"
              srcW={curPage?.w}
              srcH={curPage?.h}
              words={curPage?.words}
              ocrText={curPage?.words.map(w => w.text).join(' ')}
            />
          )}
        </div>

        {/* Right panel: pages + word tokens */}
        {result && (
          <div className="w-64 flex-shrink-0 border-l border-border flex flex-col overflow-hidden">
            {/* Pages */}
            {result.pages.length > 1 && (
              <div className="border-b border-border flex-shrink-0">
                <div className="px-3 py-1.5 bg-card border-b border-border">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground">Pages</span>
                </div>
                <ScrollArea className="max-h-36">
                  {result.pages.map((_, i) => (
                    <button key={i} onClick={() => { setPageIdx(i); setHighlightWord(null) }}
                      className={cn("w-full flex items-center gap-2 px-3 py-2 border-b border-border text-left hover:bg-accent transition-colors",
                        pageIdx === i && "bg-ocr-cyan/5 border-l-2 border-l-ocr-cyan"
                      )}>
                      <FileText className="h-3 w-3 text-muted-foreground" />
                      <span className="text-[10px] font-mono text-foreground">Page {i + 1}</span>
                    </button>
                  ))}
                </ScrollArea>
              </div>
            )}

            {/* Word tokens */}
            <div className="flex-1 flex flex-col overflow-hidden min-h-0">
              <div className="px-3 py-1.5 bg-card border-b border-border flex items-center justify-between flex-shrink-0">
                <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground">OCR Words</span>
                <Button variant="ghost" size="sm" className="h-5 text-[9px]" onClick={() => {
                  const text = curPage?.words.map(w => w.text).join(" ") ?? ""
                  navigator.clipboard.writeText(text)
                  onToast("Copied all text", "success")
                }}>
                  <Copy className="h-2.5 w-2.5 mr-1"/> Copy
                </Button>
              </div>
              <ScrollArea className="flex-1 p-2">
                <div className="flex flex-wrap gap-1">
                  {curPage?.words.map((w, i) => (
                    <button key={i} onClick={() => onWordTokenClick(i)}
                      title={`conf: ${Math.round(w.conf * 100)}%`}
                      className={cn(
                        "px-1 py-0.5 text-[10px] font-mono rounded-sm border transition-all",
                        i === highlightWord
                          ? "border-ocr-yellow bg-ocr-yellow/15 text-ocr-yellow"
                          : w.conf >= 0.8
                          ? "border-transparent hover:border-ocr-cyan/40 text-foreground hover:bg-ocr-cyan/5"
                          : w.conf >= 0.6
                          ? "border-ocr-yellow/20 text-ocr-yellow/80 hover:border-ocr-yellow/50"
                          : "border-ocr-red/20 text-ocr-red/80 hover:border-ocr-red/50"
                      )}>
                      {w.text}
                    </button>
                  ))}
                </div>
              </ScrollArea>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
