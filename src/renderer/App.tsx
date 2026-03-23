import React, { useState, useEffect } from "react"
import { Layers, ScanLine, History, Settings, BotIcon } from "lucide-react"
import {
  SidebarProvider, Sidebar, SidebarHeader, SidebarContent, SidebarFooter,
  SidebarGroup, SidebarGroupLabel, SidebarGroupContent,
  SidebarMenu, SidebarMenuItem, SidebarMenuButton, SidebarSeparator,
  SidebarInset, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { BatchPage }   from "@/pages/BatchPage"
import { OcrPage }     from "@/pages/OcrPage"
import { HistoryPage } from "@/pages/HistoryPage"
import { SettingsPage } from "@/pages/SettingsPage"
import * as api       from "@/lib/api"
import { useToast }    from "@/hooks/useToast"
import { cn }          from "@/lib/utils"

type Page = "batch" | "ocr" | "history" | "settings"

const NAV_MAIN = [
  { id: "batch"   as Page, label: "Batch",   icon: Layers,   desc: "Process document folders" },
  { id: "ocr"     as Page, label: "Studio",  icon: ScanLine, desc: "Single-file OCR"          },
  { id: "history" as Page, label: "History", icon: History,  desc: "Past batches & results"   },
]

function AppSidebar({ page, onNavigate }: { page: Page; onNavigate: (p: Page) => void }) {
  const { open } = useSidebar()

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      {/* Logo */}
      <SidebarHeader className="py-3 px-2">
        <div className={cn(
          "flex items-center gap-2.5 px-1 overflow-hidden transition-all",
          !open && "justify-center"
        )}>
          <div className="w-7 h-7 rounded-sm bg-ocr-cyan/10 border border-ocr-cyan/40 flex items-center justify-center flex-shrink-0">
            <BotIcon className="h-4 w-4 text-ocr-cyan" />
          </div>
          {open && (
            <div className="min-w-0">
              <p className="text-xs font-display font-bold text-foreground truncate leading-none">OCR SUITE</p>
              <p className="text-[9px] font-mono text-muted-foreground leading-none mt-0.5">Accounting</p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarSeparator />

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_MAIN.map(item => {
                const Icon = item.icon
                const active = page === item.id
                return (
                  <SidebarMenuItem key={item.id}>
                    <TooltipProvider delayDuration={0}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <SidebarMenuButton
                            isActive={active}
                            onClick={() => onNavigate(item.id)}
                            className={cn(
                              "w-full",
                              active && "border-l-2 border-l-ocr-cyan rounded-l-none pl-[6px]"
                            )}
                          >
                            <Icon className="h-4 w-4 flex-shrink-0" />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </TooltipTrigger>
                        {!open && (
                          <TooltipContent side="right">{item.desc}</TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarSeparator />
        <SidebarMenu>
          <SidebarMenuItem>
            <TooltipProvider delayDuration={0}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <SidebarMenuButton
                    isActive={page === "settings"}
                    onClick={() => onNavigate("settings")}
                    className={cn(page === "settings" && "border-l-2 border-l-ocr-cyan rounded-l-none pl-[6px]")}
                  >
                    <Settings className="h-4 w-4 flex-shrink-0" />
                    <span>Settings</span>
                  </SidebarMenuButton>
                </TooltipTrigger>
                {!open && <TooltipContent side="right">Settings</TooltipContent>}
              </Tooltip>
            </TooltipProvider>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

export default function App() {
  const [page, setPage] = useState<Page>("batch")
  const { toasts, toast, dismiss, clear } = useToast()
  const [serverErr,   setServerErr]   = useState<string | null>(null)
  const [aiProvider,  setAiProvider]  = useState<{ name: string; model: string } | null>(null)
  const [updateStatus, setUpdateStatus] = useState<{ status: string; version?: string; percent?: number } | null>(null)

  useEffect(() => {
    // Fetch active AI provider for display
    api.getAIProvider().then(d => setAiProvider(d)).catch(() => {})
    const interval = setInterval(() => api.getAIProvider().then(d => setAiProvider(d)).catch(() => {}), 15000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    window.electron?.onUpdaterStatus?.((data) => setUpdateStatus(data))
    window.electron?.onServerError?.(({ script, message }) => {
      if (message.toLowerCase().includes('enoent') || message.toLowerCase().includes('not found')) {
        setServerErr(
          `Python not found — could not start ${script}. ` +
          `Set the PYTHON_BIN environment variable to your Python executable path, then restart the app.`
        )
      } else {
        toast(`Server error (${script}): ${message}`, "destructive")
      }
    })
  }, [])

  return (
    <SidebarProvider defaultOpen={true}>
      <AppSidebar page={page} onNavigate={setPage} />

      <SidebarInset className="flex flex-col overflow-hidden">
        {/* Server error banner */}
        {serverErr && (
          <div className="flex items-center gap-3 px-4 py-2.5 bg-destructive/10 border-b border-destructive/40 text-destructive text-[11px] font-mono flex-shrink-0">
            <span className="text-base">⚠</span>
            <span className="flex-1">{serverErr}</span>
            <button onClick={() => setServerErr(null)} className="opacity-60 hover:opacity-100 text-base leading-none">×</button>
          </div>
        )}
        {/* Topbar */}
        <header className="flex items-center gap-2 px-3 h-9 border-b border-border/50 bg-card/80 backdrop-blur-sm flex-shrink-0">
          <SidebarTrigger className="text-muted-foreground hover:text-foreground h-6 w-6" />
          <div className="w-px h-3.5 bg-border/60" />
          <span className="text-[11px] font-mono text-muted-foreground/70 tracking-wide">
            {page === "batch"    ? "Batch Processing"   :
             page === "ocr"     ? "OCR Studio"         :
             page === "history" ? "History"            : "Settings"}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-ocr-cyan/8 border border-ocr-cyan/20 text-ocr-cyan/80">PP-OCRv5</span>
            {aiProvider && (
              <span className="text-[9px] font-mono px-2 py-0.5 rounded-full bg-ocr-purple/8 border border-ocr-purple/20 text-ocr-purple/80" title={aiProvider.model}>
                {aiProvider.name}
              </span>
            )}
          </div>
        </header>

        {/* ── Update banner ── */}
        {updateStatus && updateStatus.status !== 'up-to-date' && (
          <div className="flex items-center gap-3 px-4 py-1.5 bg-ocr-cyan/5 border-b border-ocr-cyan/20 text-[10px] font-mono flex-shrink-0">
            {updateStatus.status === 'available' && (
              <><span className="text-ocr-cyan">↑ Update available: v{updateStatus.version}</span><span className="text-muted-foreground">— downloading in background…</span></>
            )}
            {updateStatus.status === 'downloading' && (
              <><span className="text-ocr-cyan">↓ Downloading update… {updateStatus.percent}%</span></>
            )}
            {updateStatus.status === 'ready' && (
              <><span className="text-ocr-green">✓ Update ready</span>
              <span className="text-muted-foreground">— will install on next quit, or</span>
              <button onClick={() => window.electron.installUpdate()}
                className="text-ocr-cyan underline hover:text-ocr-cyan/80">install now</button></>
            )}
            <button onClick={() => setUpdateStatus(null)} className="ml-auto text-muted-foreground/40 hover:text-muted-foreground">✕</button>
          </div>
        )}

        {/* Page content */}
        <div className="flex-1 overflow-hidden min-h-0">
          {page === "batch"    && <BatchPage   onToast={toast} />}
          {page === "ocr"      && <OcrPage     onToast={toast} />}
          {page === "history"  && <HistoryPage onToast={toast} />}
          {page === "settings" && <SettingsPage onToast={toast} />}
        </div>
      </SidebarInset>

      {/* ── Toast overlay — fixed, no Radix, never gets stuck ── */}
      <div className="fixed bottom-4 right-4 z-[200] flex flex-col-reverse gap-2 pointer-events-none">
        {toasts.length > 1 && (
          <button
            onClick={clear}
            className="self-end text-[9px] font-mono text-muted-foreground hover:text-foreground pointer-events-auto mb-1 transition-colors"
          >
            clear all ×
          </button>
        )}
        {toasts.map(t => (
          <div
            key={t.id}
            className={cn(
              'flex items-center gap-3 rounded-sm border px-3 py-2.5 text-xs font-mono shadow-xl pointer-events-auto',
              'animate-in slide-in-from-right-4 fade-in duration-200',
              t.variant === 'success'     && 'border-ocr-green/40 bg-card text-ocr-green',
              t.variant === 'destructive' && 'border-ocr-red/40 bg-card text-ocr-red',
              t.variant === 'purple'      && 'border-ocr-purple/40 bg-card text-ocr-purple',
              t.variant === 'warning'     && 'border-ocr-yellow/40 bg-card text-ocr-yellow',
              (!t.variant || t.variant === 'default') && 'border-ocr-cyan/40 bg-card text-ocr-cyan',
            )}
          >
            <span className="flex-1">{t.title}</span>
            <button onClick={() => dismiss(t.id)} className="opacity-50 hover:opacity-100 ml-1 text-sm leading-none">×</button>
          </div>
        ))}
      </div>
    </SidebarProvider>
  )
}
