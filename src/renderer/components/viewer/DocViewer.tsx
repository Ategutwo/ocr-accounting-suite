import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react'
import { ZoomIn, ZoomOut, Maximize2, Copy, Zap, Download, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { WordBox, QBField } from '@/types'

interface DocViewerProps {
  b64?:             string
  mime?:            string
  srcW?:            number
  srcH?:            number
  words?:           WordBox[]
  ocrText?:         string
  extractedFields?: Record<string, string>
  fieldDefs?:       QBField[]
  // Batch-review callbacks — if provided, right panel shows full editor
  onFieldChange?:   (qb: string, val: string) => void
  onAccept?:        () => void
  onReject?:        () => void
  onSkip?:          () => void
  onClear?:         () => void
  onRunAI?:         () => void
  onExport?:        () => void
  canReview?:       boolean
  aiUsed?:          boolean
  aiLoading?:       boolean
  exportCount?:     number
  // Rename callback
  onRename?:        (name: string) => void
  filename?:        string
}

const CAT_COLORS: Record<string, string> = {
  Document: 'text-ocr-cyan', Supplier: 'text-ocr-orange', Customer: 'text-ocr-green',
  Amounts: 'text-ocr-yellow', Tax: 'text-ocr-purple', Accounting: 'text-blue-400', Payment: 'text-pink-400',
}

// ── StructuredOCR ─────────────────────────────────────────────────────────────
function StructuredOCR({ words, hlIdx, onWordClick, onWordRightClick }: {
  words: WordBox[]; hlIdx: number | null; onWordClick: (i: number) => void
  onWordRightClick: (e: React.MouseEvent, text: string) => void
}) {
  const lines = useMemo(() => {
    if (!words.length) return []
    type WI = { i: number; w: WordBox }
    type Line = { words: WI[]; minY: number; maxY: number; midY: number }

    // Sort top→bottom, left→right
    const sorted = words
      .map((w, i) => ({ i, w }))
      .sort((a, b) => a.w.box.y !== b.w.box.y ? a.w.box.y - b.w.box.y : a.w.box.x - b.w.box.x)

    // Two words belong on the same line only when their vertical centres
    // are within HALF the height of the shorter word.
    // This is strict — prevents tall words from pulling in neighbours.
    const lines: Line[] = []
    for (const wi of sorted) {
      const cy  = wi.w.box.y + wi.w.box.h / 2
      const tol = wi.w.box.h * 0.4          // tight: 40% of this word's own height
      const match = lines.find(l =>
        Math.abs(l.midY - cy) < Math.min(tol, (l.maxY - l.minY) * 0.4)
      )
      if (match) {
        match.words.push(wi)
        match.minY = Math.min(match.minY, wi.w.box.y)
        match.maxY = Math.max(match.maxY, wi.w.box.y + wi.w.box.h)
        match.midY = (match.minY + match.maxY) / 2
      } else {
        lines.push({ words: [wi], minY: wi.w.box.y, maxY: wi.w.box.y + wi.w.box.h, midY: cy })
      }
    }

    lines.sort((a, b) => a.midY - b.midY)
    lines.forEach(l => l.words.sort((a, b) => a.w.box.x - b.w.box.x))
    return lines
  }, [words])

  // Paragraph break = gap between lines > 0.8× the previous line's height
  const paragraphs = useMemo(() => {
    const groups: typeof lines[] = []
    let cur: typeof lines = []
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) {
        const prevH = lines[i-1].maxY - lines[i-1].minY || 0.018
        const gap   = lines[i].minY - lines[i-1].maxY
        if (gap > prevH * 0.8) { groups.push(cur); cur = [] }
      }
      cur.push(lines[i])
    }
    if (cur.length) groups.push(cur)
    return groups
  }, [lines])

  if (!lines.length) return (
    <div className="flex items-center justify-center h-32">
      <p className="text-[10px] font-mono text-muted-foreground/50">No OCR data</p>
    </div>
  )

  return (
    <div className="px-3 py-2">
      {paragraphs.map((para, pi) => (
        // Each paragraph is spaced from the next
        <div key={pi} className="mb-3">
          {para.map((line, li) => (
            // Each LINE is a block — this is the fix: never inline
            <div key={li} className="flex flex-wrap gap-x-[0.35em] gap-y-[0.1em] min-h-[1.4em]">
              {line.words.map(({ i, w }) => (
                <span key={i}
                  onClick={() => onWordClick(i)}
                  onContextMenu={e => onWordRightClick(e, w.text)}
                  title={`${Math.round(w.conf * 100)}%`}
                  className={cn(
                    'cursor-pointer rounded-sm px-px text-[11px] font-mono transition-colors',
                    i === hlIdx
                      ? 'bg-ocr-yellow/35 text-ocr-yellow ring-1 ring-ocr-yellow/50'
                      : w.conf < 0.65 ? 'text-ocr-red/65    hover:bg-accent/70'
                      : w.conf < 0.85 ? 'text-ocr-yellow/75 hover:bg-accent/70'
                      :                  'text-foreground/88 hover:bg-accent/70'
                  )}>
                  {w.text}
                </span>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}


export function DocViewer({
  b64, mime = 'image/png', srcW = 0, srcH = 0,
  words = [], ocrText = '',
  extractedFields, fieldDefs,
  onFieldChange, onAccept, onReject, onSkip, onClear, onRunAI, onExport,
  canReview = false, aiUsed = false, aiLoading = false, exportCount = 0,
  onRename, filename = '',
}: DocViewerProps) {
  const canvasRef   = useRef<HTMLCanvasElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const imgRef      = useRef<HTMLImageElement | null>(null)
  const zoomRef     = useRef(1)

  const [zoom,         setZoom]         = useState(1)
  const [hovIdx,       setHovIdx]       = useState(-1)
  const [hlIdx,        setHlIdx]        = useState<number | null>(null)
  const [clickToFill,  setClickToFill]  = useState(false)
  const [activeField,  setActiveField]  = useState<string | null>(null)
  const [renamingFile, setRenamingFile] = useState(false)
  const [renameVal,    setRenameVal]    = useState('')

  // Resizable right panel — drag handle between canvas and panel
  const [panelW, setPanelW] = useState(300)
  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX, startW = panelW
    const onMove = (ev: MouseEvent) => setPanelW(Math.max(180, Math.min(560, startW - (ev.clientX - startX))))
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [panelW])

  // ── Image load ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!b64) return
    const img = new Image()
    img.onload = () => { imgRef.current = img; redraw(img, zoomRef.current, -1, null) }
    img.src = `data:${mime};base64,${b64}`
    setHlIdx(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b64, mime])

  // ── Fit zoom ──────────────────────────────────────────────────────────────
  // userZoomedRef: true after the user manually zooms — prevents ResizeObserver
  // from resetting zoom when the canvas grows and triggers a layout reflow.
  const userZoomedRef = useRef(false)

  const fitZoom = useCallback((force = false) => {
    if (!srcW || !srcH || !viewportRef.current) return
    if (!force && userZoomedRef.current) return   // don't fight user zoom
    const vp = viewportRef.current
    const z = Math.min((vp.clientWidth - 32) / srcW, (vp.clientHeight - 32) / srcH, 2.0)
    const clamped = Math.max(0.05, z)
    zoomRef.current = clamped; setZoom(clamped)
  }, [srcW, srcH])

  // New image load: clear user-zoom flag so fit fires clean
  useEffect(() => { userZoomedRef.current = false; fitZoom(true) }, [b64])  // eslint-disable-line

  // Panel resize: re-fit only when user hasn't manually zoomed
  useEffect(() => {
    const obs = new ResizeObserver(() => fitZoom(false))
    if (viewportRef.current) obs.observe(viewportRef.current)
    return () => obs.disconnect()
  }, [fitZoom])

  // ── Draw ──────────────────────────────────────────────────────────────────
  const redraw = useCallback((img: HTMLImageElement | null, z: number, hov: number, hl: number | null) => {
    const cvs = canvasRef.current
    if (!cvs || !img || !srcW || !srcH) return
    const cw = Math.round(srcW * z), ch = Math.round(srcH * z)
    if (cvs.width !== cw) cvs.width = cw
    if (cvs.height !== ch) cvs.height = ch
    cvs.style.width = `${cw}px`; cvs.style.height = `${ch}px`
    const ctx = cvs.getContext('2d')!
    ctx.drawImage(img, 0, 0, cw, ch)
    words.forEach((w, wi) => {
      const x = w.box.x * cw, y = w.box.y * ch, bw = w.box.w * cw, bh = w.box.h * ch
      if (wi === hl) {
        ctx.fillStyle = 'rgba(255,199,0,0.28)'; ctx.fillRect(x, y, bw, bh)
        ctx.strokeStyle = '#ffc700'; ctx.lineWidth = 2.5; ctx.strokeRect(x-1, y-1, bw+2, bh+2)
      } else if (wi === hov) {
        ctx.fillStyle = 'rgba(0,212,255,0.15)'; ctx.fillRect(x, y, bw, bh)
        ctx.strokeStyle = '#00d4ff'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, bw, bh)
      } else {
        ctx.strokeStyle = 'rgba(0,212,255,0.22)'; ctx.lineWidth = 0.8; ctx.strokeRect(x, y, bw, bh)
      }
    })
  }, [words, srcW, srcH])

  useEffect(() => { redraw(imgRef.current, zoom, hovIdx, hlIdx) }, [zoom, hovIdx, hlIdx, redraw])

  // ── Zoom ──────────────────────────────────────────────────────────────────
  const applyZoom = useCallback((next: number) => {
    const clamped = Math.max(0.05, next)
    userZoomedRef.current = true                  // user took control — suppress ResizeObserver refit
    const vp = viewportRef.current
    if (vp) {
      const prevZ = zoomRef.current
      const cxi = (vp.scrollLeft + vp.clientWidth / 2) / Math.max(srcW * prevZ, 1)
      const cyi = (vp.scrollTop + vp.clientHeight / 2) / Math.max(srcH * prevZ, 1)
      zoomRef.current = clamped; setZoom(clamped)
      requestAnimationFrame(() => {
        vp.scrollLeft = cxi * srcW * clamped - vp.clientWidth / 2
        vp.scrollTop  = cyi * srcH * clamped - vp.clientHeight / 2
      })
    } else { zoomRef.current = clamped; setZoom(clamped) }
  }, [srcW, srcH])

  const zoomIn  = () => applyZoom(+(zoomRef.current * 1.25).toFixed(3))
  const zoomOut = () => applyZoom(+(zoomRef.current / 1.25).toFixed(3))
  // Fit button: explicitly clear user-zoom flag so panel resizes re-fit again
  const onFitClick = () => { userZoomedRef.current = false; fitZoom(true) }
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    applyZoom(+(zoomRef.current * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(3))
  }

  // ── Scroll canvas to word ─────────────────────────────────────────────────
  const scrollToWord = useCallback((wi: number) => {
    const w = words[wi]; if (!w || !viewportRef.current) return
    const vp = viewportRef.current, z = zoomRef.current
    vp.scrollLeft = w.box.x * srcW * z + (w.box.w * srcW * z) / 2 - vp.clientWidth / 2
    vp.scrollTop  = w.box.y * srcH * z + (w.box.h * srcH * z) / 2 - vp.clientHeight / 2
  }, [words, srcW, srcH])

  // ── Field → best matching word index ─────────────────────────────────────
  const fieldWordMap = useMemo(() => {
    if (!extractedFields || !words.length) return {} as Record<string, number>
    const map: Record<string, number> = {}
    for (const [qb, val] of Object.entries(extractedFields)) {
      if (!val) continue
      const vl = String(val).toLowerCase().replace(/[^a-z0-9.]/g, '')
      let bestIdx = -1, bestLen = 0
      words.forEach((w, i) => {
        const wl = w.text.toLowerCase().replace(/[^a-z0-9.]/g, '')
        if (wl.length >= 2 && vl.includes(wl) && wl.length > bestLen) { bestIdx = i; bestLen = wl.length }
      })
      if (bestIdx >= 0) map[qb] = bestIdx
    }
    return map
  }, [extractedFields, words])

  // ── Field click → zoom + highlight + scroll ───────────────────────────────
  // This is the key: clicking a field in the right panel highlights it on the
  // canvas (left side) — the canvas is ALWAYS visible, never replaced.
  const onFieldClick = useCallback((qb: string) => {
    const wi = fieldWordMap[qb]
    if (wi === undefined) { setHlIdx(null); return }
    if (zoomRef.current < 2.0) {
      zoomRef.current = 2.0; setZoom(2.0)
      requestAnimationFrame(() => requestAnimationFrame(() => { scrollToWord(wi); setHlIdx(wi) }))
    } else {
      scrollToWord(wi); setHlIdx(wi)
    }
  }, [scrollToWord, fieldWordMap])

  // ── Word click ────────────────────────────────────────────────────────────
  // Handles both canvas and OCR text clicks.
  // If clickToFill is on AND a field is focused → fill that field instead.
  const handleWordClick = useCallback((wi: number) => {
    const w = words[wi]
    if (!w) return
    setHlIdx(wi)
    scrollToWord(wi)
    if (clickToFill && activeField && onFieldChange) {
      onFieldChange(activeField, w.text)
    }
  }, [scrollToWord, clickToFill, activeField, onFieldChange, words])

  // Right-click on a word → copy text to clipboard
  const handleWordRightClick = useCallback((e: React.MouseEvent, text: string) => {
    e.preventDefault()
    navigator.clipboard.writeText(text)
  }, [])

  // Canvas right-click — hit-test then copy
  const onCanvasRightClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const wi = getWordAt(e)
    if (wi >= 0) navigator.clipboard.writeText(words[wi].text)
  }, [words]) // eslint-disable-line react-hooks/exhaustive-deps

  const onOcrWordClick = handleWordClick  // alias used in StructuredOCR

  // ── Mouse hit-test on canvas ──────────────────────────────────────────────
  const getWordAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current; if (!cvs || !words.length) return -1
    const r = cvs.getBoundingClientRect()
    const cx = (e.clientX - r.left) * (cvs.width / r.width)
    const cy = (e.clientY - r.top) * (cvs.height / r.height)
    for (let i = words.length - 1; i >= 0; i--) {
      const w = words[i]
      if (cx >= w.box.x * cvs.width && cx <= (w.box.x + w.box.w) * cvs.width &&
          cy >= w.box.y * cvs.height && cy <= (w.box.y + w.box.h) * cvs.height) return i
    }
    return -1
  }

  // ── JSON payload ──────────────────────────────────────────────────────────
  const jsonPayload = useMemo(() => {
    const out: Record<string, unknown> = {}
    if (extractedFields && Object.values(extractedFields).some(Boolean))
      out.extracted_fields = Object.fromEntries(Object.entries(extractedFields).filter(([,v]) => v))
    if (words.length)
      out.ocr = { word_count: words.length, text: ocrText || words.map(w => w.text).join(' ') }
    return out
  }, [extractedFields, ocrText, words])

  const isEditorMode = !!onAccept
  const hasFieldData = !!extractedFields && Object.values(extractedFields).some(Boolean)
  const hasRightPanel = isEditorMode || !!(words.length || hasFieldData)

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full overflow-hidden">

      {/* ══ LEFT: Document canvas — ALWAYS visible ══════════════════════════ */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">

        {/* Zoom toolbar */}
        <div className="flex items-center gap-1 px-2 h-8 border-b border-border bg-card/80 flex-shrink-0">
          <span className="text-[10px] font-mono text-muted-foreground/50 flex-1 truncate select-none">
            {hlIdx !== null && words[hlIdx] ? `"${words[hlIdx].text}"` : 'Document'}
          </span>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={zoomOut} title="Zoom out">
            <ZoomOut className="h-3 w-3" />
          </Button>
          <span className="text-[10px] font-mono text-muted-foreground w-9 text-center select-none tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={zoomIn} title="Zoom in">
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onFitClick} title="Fit to window">
            <Maximize2 className="h-3 w-3" />
          </Button>
        </div>

        {/* Canvas viewport */}
        <div
          ref={viewportRef}
          className="flex-1 overflow-auto bg-[#020407] min-h-0"
          onWheel={onWheel}
          style={{ padding: '16px' }}
        >
          {!b64 ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground/30 gap-3 select-none">
              <span className="text-5xl">📄</span>
              <span className="text-xs font-mono">Select a document</span>
            </div>
          ) : (
            <div style={{ display: 'inline-block', lineHeight: 0 }}>
              <canvas
                ref={canvasRef}
                style={{ cursor: hovIdx >= 0 ? 'crosshair' : 'default', display: 'block' }}
                onMouseMove={e => setHovIdx(getWordAt(e))}
                onMouseLeave={() => setHovIdx(-1)}
                onClick={e => { const wi = getWordAt(e); if (wi >= 0) handleWordClick(wi) }}
                onContextMenu={onCanvasRightClick}
                title={hovIdx >= 0 ? `"${words[hovIdx]?.text}" — ${Math.round((words[hovIdx]?.conf ?? 0) * 100)}% conf` : ''}
              />
            </div>
          )}
        </div>
      </div>

      {/* ══ DRAG HANDLE ════════════════════════════════════════════════════ */}
      {hasRightPanel && (
        <div
          className="w-[5px] flex-shrink-0 cursor-col-resize group flex items-center justify-center bg-border/40 hover:bg-ocr-cyan/50 active:bg-ocr-cyan/70 transition-colors"
          onMouseDown={startResize}
        >
          {/* Grip dots */}
          <div className="flex flex-col gap-[3px] opacity-0 group-hover:opacity-100 transition-opacity">
            {[0,1,2].map(i => <div key={i} className="w-[3px] h-[3px] rounded-full bg-ocr-cyan/80"/>)}
          </div>
        </div>
      )}

      {/* ══ RIGHT: Tabbed panel (Fields / OCR Text / JSON) ════════════════ */}
      {/* This panel is the ONLY place OCR text, JSON, and fields live.     */}
      {/* All interactions here (click word, click field) affect the canvas */}
      {/* on the left — the document is never hidden or replaced.           */}
      {hasRightPanel && (
        <div
          className="flex flex-col overflow-hidden border-l border-border bg-card flex-shrink-0"
          style={{ width: panelW }}
        >
          <Tabs defaultValue={isEditorMode ? 'fields' : (hasFieldData ? 'fields' : 'ocr')} className="flex flex-col h-full overflow-hidden">

            {/* Tab selector */}
            <div className="flex-shrink-0 border-b border-border bg-card/60 px-2 pt-1.5">
              <TabsList className="h-7 bg-transparent gap-0 p-0 w-full">
                {isEditorMode && (
                  <TabsTrigger value="fields"
                    className="flex-1 h-7 text-[9px] font-mono uppercase tracking-wider rounded-none border-b-2 border-transparent data-[state=active]:border-ocr-cyan data-[state=active]:text-ocr-cyan data-[state=active]:bg-ocr-cyan/5 bg-transparent">
                    Fields
                  </TabsTrigger>
                )}
                <TabsTrigger value="ocr"
                  className="flex-1 h-7 text-[9px] font-mono uppercase tracking-wider rounded-none border-b-2 border-transparent data-[state=active]:border-ocr-cyan data-[state=active]:text-ocr-cyan data-[state=active]:bg-ocr-cyan/5 bg-transparent">
                  OCR Text
                </TabsTrigger>
                <TabsTrigger value="json"
                  className="flex-1 h-7 text-[9px] font-mono uppercase tracking-wider rounded-none border-b-2 border-transparent data-[state=active]:border-ocr-cyan data-[state=active]:text-ocr-cyan data-[state=active]:bg-ocr-cyan/5 bg-transparent">
                  JSON
                </TabsTrigger>
                {!isEditorMode && hasFieldData && (
                  <TabsTrigger value="fields"
                    className="flex-1 h-7 text-[9px] font-mono uppercase tracking-wider rounded-none border-b-2 border-transparent data-[state=active]:border-ocr-cyan data-[state=active]:text-ocr-cyan data-[state=active]:bg-ocr-cyan/5 bg-transparent">
                    Extracted
                  </TabsTrigger>
                )}
              </TabsList>
            </div>

            {/* ── FIELDS TAB (editor mode — full field editor + accept/reject) ── */}
            {isEditorMode && (
              <TabsContent value="fields" className="flex-1 flex flex-col overflow-hidden m-0 mt-0 data-[state=inactive]:hidden">

                {/* Action bar: AI + Export + Click-to-Fill switch */}
                <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border bg-card flex-shrink-0">
                  {/* Click-to-fill toggle */}
                  <div className="flex items-center gap-1.5 flex-1">
                    <Switch
                      checked={clickToFill}
                      onCheckedChange={setClickToFill}
                      className="scale-75 origin-left"
                    />
                    <span className={cn(
                      "text-[9px] font-mono transition-colors",
                      clickToFill ? "text-ocr-cyan" : "text-muted-foreground/50"
                    )}>
                      {clickToFill
                        ? activeField ? `→ ${activeField}` : "click word → field"
                        : "fill mode off"}
                    </span>
                  </div>
                  {!aiUsed && (
                    <Button variant="purple" size="sm" onClick={onRunAI} disabled={aiLoading} className="h-6 text-[9px] px-2 gap-1">
                      <Zap className="h-2.5 w-2.5" />{aiLoading ? 'Running…' : 'Run AI'}
                    </Button>
                  )}
                  {onExport && exportCount > 0 && (
                    <Button variant="success" size="sm" onClick={onExport} className="h-6 text-[9px] px-2 gap-1">
                      <Download className="h-2.5 w-2.5" />Export ({exportCount})
                    </Button>
                  )}
                </div>

                {/* Editable field inputs */}
                <ScrollArea className="flex-1 px-2 py-2">
                  {fieldDefs?.map(f => (
                    <div key={f.key} className="mb-2.5">
                      <Label className={cn('mb-0.5 flex items-center justify-between text-[9px]', CAT_COLORS[f.cat] || 'text-muted-foreground')}>
                        <span className="truncate mr-2">{f.desc}</span>
                        <span className="text-muted-foreground/40 normal-case tracking-normal font-normal flex-shrink-0">{f.qb}</span>
                      </Label>
                      {f.type === 'enum' && f.options ? (
                        <Select value={extractedFields?.[f.qb] || ''} onValueChange={v => onFieldChange?.(f.qb, v)} onOpenChange={o => { if (o) setActiveField(f.qb) }}>
                          <SelectTrigger className="w-full text-[10px] font-mono h-7">
                            <SelectValue placeholder="Select…" />
                          </SelectTrigger>
                          <SelectContent>
                            {f.options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          className="w-full text-[10px] font-mono h-7"
                          value={extractedFields?.[f.qb] || ''}
                          placeholder={f.type === 'date' ? 'DD/MM/YYYY' : f.type === 'amount' ? '0.00' : ''}
                          onFocus={() => setActiveField(f.qb)}
                          onChange={e => onFieldChange?.(f.qb, e.target.value)}
                        />
                      )}
                    </div>
                  ))}
                </ScrollArea>

                {/* Accept / Reject / Skip */}
                <div className="flex items-center gap-1.5 px-2 py-2 border-t border-border bg-card flex-shrink-0">
                  <Button variant="destructive" size="sm" onClick={onReject} disabled={!canReview} className="h-7 text-[10px] px-2.5">
                    <X className="h-3 w-3 mr-1" />Reject
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onSkip} className="h-7 text-[10px] px-2.5">
                    Skip
                  </Button>
                  <div className="flex-1" />
                  <Button variant="ghost" size="sm" onClick={onClear} className="h-7 text-[10px] px-2.5">Clear</Button>
                  <Button variant="success" size="sm" onClick={onAccept} disabled={!canReview} className="h-7 text-[10px] px-2.5">
                    <Check className="h-3 w-3 mr-1" />Accept
                  </Button>
                </div>
              </TabsContent>
            )}

            {/* ── OCR TEXT TAB ─────────────────────────────────────────────────── */}
            {/* Clicking a word here highlights it on the canvas (left).          */}
            {/* The canvas stays visible — this is the right panel only.          */}
            <TabsContent value="ocr" className="flex-1 overflow-hidden m-0 mt-0 data-[state=inactive]:hidden">
              <ScrollArea className="h-full">
                {words.length === 0 ? (
                  <div className="flex items-center justify-center h-32">
                    <p className="text-[10px] font-mono text-muted-foreground/50">No OCR data available</p>
                  </div>
                ) : (
                  <>
                    <div className="px-3 pt-2 pb-1 flex items-center justify-between border-b border-border/40">
                      <span className="text-[9px] font-mono text-muted-foreground/60 uppercase tracking-wider">
                        {words.length} words · click to highlight on document
                      </span>
                      <button
                        onClick={() => navigator.clipboard.writeText(ocrText || words.map(w => w.text).join(' '))}
                        className="flex items-center gap-1 text-[9px] font-mono text-ocr-cyan/70 hover:text-ocr-cyan transition-colors">
                        <Copy className="h-2.5 w-2.5" />Copy
                      </button>
                    </div>
                    <StructuredOCR words={words} hlIdx={hlIdx} onWordClick={onOcrWordClick} onWordRightClick={handleWordRightClick} />
                  </>
                )}
              </ScrollArea>
            </TabsContent>

            {/* ── JSON TAB ──────────────────────────────────────────────────────── */}
            <TabsContent value="json" className="flex-1 overflow-hidden m-0 mt-0 data-[state=inactive]:hidden">
              <ScrollArea className="h-full">
                <div className="p-2">
                  <div className="flex items-center justify-between mb-1.5 px-1">
                    <span className="text-[9px] font-mono text-muted-foreground/60 uppercase tracking-wider">Extracted data</span>
                    <button
                      onClick={() => navigator.clipboard.writeText(JSON.stringify(jsonPayload, null, 2))}
                      className="flex items-center gap-1 text-[9px] font-mono text-ocr-cyan/70 hover:text-ocr-cyan transition-colors">
                      <Copy className="h-2.5 w-2.5" />Copy
                    </button>
                  </div>
                  {Object.keys(jsonPayload).length === 0 ? (
                    <p className="text-[10px] font-mono text-muted-foreground/50 text-center mt-8">No data yet</p>
                  ) : (
                    <pre className="text-[9px] font-mono text-ocr-green/90 leading-relaxed whitespace-pre-wrap break-all bg-background/60 border border-border/50 rounded-sm p-2.5">
                      {JSON.stringify(jsonPayload, null, 2)}
                    </pre>
                  )}
                </div>
              </ScrollArea>
            </TabsContent>

            {/* ── EXTRACTED TAB (read-only viewer mode) ─────────────────────── */}
            {!isEditorMode && hasFieldData && (
              <TabsContent value="fields" className="flex-1 overflow-hidden m-0 mt-0 data-[state=inactive]:hidden">
                <ScrollArea className="h-full p-3">
                  <p className="text-[9px] font-mono text-muted-foreground/50 mb-3">Click a value to zoom to it on the document</p>
                  {fieldDefs?.filter(f => extractedFields?.[f.qb]).map(f => {
                    const wi = fieldWordMap[f.qb]; const val = extractedFields![f.qb]
                    return (
                      <button key={f.key} onClick={() => onFieldClick(f.qb)} disabled={wi === undefined}
                        className={cn('flex items-start gap-2 w-full p-2 mb-1.5 border rounded-sm text-left transition-all group',
                          wi !== undefined ? 'border-border hover:border-ocr-cyan/50 hover:bg-ocr-cyan/5' : 'border-border/40 opacity-60 cursor-default')}>
                        <div className="flex-1 min-w-0">
                          <div className={cn('text-[9px] font-mono', CAT_COLORS[f.cat] || 'text-muted-foreground')}>{f.desc}</div>
                          <div className="text-[11px] font-mono text-foreground font-medium break-all">{val}</div>
                        </div>
                        {wi !== undefined && <span className="text-[8px] text-ocr-cyan opacity-0 group-hover:opacity-100 transition-opacity mt-1">→</span>}
                      </button>
                    )
                  })}
                </ScrollArea>
              </TabsContent>
            )}

          </Tabs>
        </div>
      )}
    </div>
  )
}
