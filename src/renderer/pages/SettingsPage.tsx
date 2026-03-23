import React, { useState, useEffect } from "react"
import {
  Server, Bot, HardDrive, RefreshCw,
  Eye, EyeOff, ChevronDown, ChevronRight,
  CheckCircle2, Circle, Zap, Globe, Cpu, Cloud,
  Plus, Trash2, GripVertical, Wand2,
} from "lucide-react"
import type { CustomField, FieldType } from "@/types"
import { Button }     from "@/components/ui/button"
import { Input }      from "@/components/ui/input"
import { Label }      from "@/components/ui/label"
import { Badge }      from "@/components/ui/badge"
import { Separator }  from "@/components/ui/separator"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn }         from "@/lib/utils"
import * as api       from "@/lib/api"

// ── Provider definitions ──────────────────────────────────────────────────────
type ProviderKey = "openrouter" | "deepseek" | "gemini" | "anthropic" | "ollama"

interface Provider {
  id:             ProviderKey
  label:          string
  icon:           React.ElementType
  iconColor:      string
  description:    string
  keyName:        string | null
  keyLabel:       string | null
  keyPlaceholder: string | null
  urlName:        string | null
  modelName:      string
  defaultModel:   string
  models:         string[]
  docsUrl:        string
  free?:          boolean
  local?:         boolean
}

const PROVIDERS: Provider[] = [
  {
    id: "openrouter", label: "OpenRouter", icon: Globe, iconColor: "text-ocr-cyan",
    description: "Routes to 200+ models (GPT-4o, Claude, Llama, Gemini) via one API key.",
    keyName: "OPENROUTER_API_KEY", keyLabel: "OpenRouter API Key", keyPlaceholder: "sk-or-v1-…",
    urlName: null, modelName: "LOCAL_LLM_MODEL", defaultModel: "deepseek/deepseek-chat",
    models: ["deepseek/deepseek-chat","anthropic/claude-3.5-sonnet","openai/gpt-4o-mini","openai/gpt-4o","google/gemini-flash-1.5","meta-llama/llama-3.1-70b-instruct"],
    docsUrl: "https://openrouter.ai/keys",
  },
  {
    id: "deepseek", label: "DeepSeek", icon: Zap, iconColor: "text-ocr-purple",
    description: "Excellent at structured extraction. Very cheap — ideal for accounting documents.",
    keyName: "DEEPSEEK_API_KEY", keyLabel: "DeepSeek API Key", keyPlaceholder: "sk-…",
    urlName: null, modelName: "DEEPSEEK_MODEL", defaultModel: "deepseek-chat",
    models: ["deepseek-chat","deepseek-reasoner"],
    docsUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "gemini", label: "Google Gemini", icon: Cloud, iconColor: "text-ocr-yellow",
    description: "Google's multimodal model. Free tier available with generous limits.",
    keyName: "GEMINI_API_KEY", keyLabel: "Gemini API Key", keyPlaceholder: "AIza…",
    urlName: null, modelName: "GEMINI_MODEL", defaultModel: "gemini-1.5-flash",
    models: ["gemini-1.5-flash","gemini-1.5-pro","gemini-2.0-flash"],
    docsUrl: "https://aistudio.google.com/app/apikey",
    free: true,
  },
  {
    id: "anthropic", label: "Anthropic Claude", icon: Bot, iconColor: "text-orange-400",
    description: "Claude models — high accuracy on structured extraction tasks.",
    keyName: "ANTHROPIC_API_KEY", keyLabel: "Anthropic API Key", keyPlaceholder: "sk-ant-api03-…",
    urlName: null, modelName: "ANTHROPIC_MODEL", defaultModel: "claude-3-5-haiku-20241022",
    models: ["claude-3-5-haiku-20241022","claude-3-5-sonnet-20241022","claude-3-opus-20240229"],
    docsUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "ollama", label: "Local / Ollama", icon: Cpu, iconColor: "text-ocr-green",
    description: "Any OpenAI-compatible local server (Ollama, LM Studio, llama.cpp). Fully private.",
    keyName: null, keyLabel: null, keyPlaceholder: null,
    urlName: "LOCAL_LLM_URL", modelName: "LOCAL_LLM_MODEL", defaultModel: "qwen2.5:14b",
    models: ["qwen2.5:14b","qwen2.5:7b","llama3.2:latest","mistral:latest","deepseek-r1:14b","phi4:latest"],
    docsUrl: "https://ollama.com/download",
    free: true, local: true,
  },
]

// ── API helpers ───────────────────────────────────────────────────────────────
const BATCH = "http://localhost:9877/api"

async function loadAIConfig(): Promise<Record<string, string>> {
  try { return await fetch(`${BATCH}/ai/config`).then(r => r.json()) } catch { return {} }
}
async function saveAIConfig(cfg: Record<string, string>): Promise<boolean> {
  try {
    const r = await fetch(`${BATCH}/ai/config`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg),
    })
    return r.ok
  } catch { return false }
}
async function testProvider(provider: ProviderKey) {
  try {
    return await fetch(`${BATCH}/ai/test`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider }),
    }).then(r => r.json()) as { ok: boolean; message: string }
  } catch { return { ok: false, message: "Server unreachable" } }
}

// ── Main component ────────────────────────────────────────────────────────────
export function SettingsPage({ onToast }: { onToast: (msg: string, v?: string) => void }) {
  const [serverStatus,   setServerStatus]   = useState<{ batch: boolean; ocr: boolean } | null>(null)
  const [apiPing,        setApiPing]        = useState<"ok" | "err" | "checking">("checking")
  const [cfg,            setCfg]            = useState<Record<string, string>>({})
  const [activeBackend,  setActiveBackend]  = useState<ProviderKey | "">("")
  const [expanded,       setExpanded]       = useState<ProviderKey | null>(null)
  const [showKey,        setShowKey]        = useState<Partial<Record<ProviderKey, boolean>>>({})
  const [testing,        setTesting]        = useState<ProviderKey | null>(null)
  const [testResult,     setTestResult]     = useState<Partial<Record<ProviderKey, { ok: boolean; message: string }>>>({})
  const [saving,         setSaving]         = useState(false)
  const [dirty,          setDirty]          = useState(false)
  const [customFields,   setCustomFields]   = useState<CustomField[]>([])
  const [cfDirty,        setCfDirty]        = useState(false)
  const [cfSaving,       setCfSaving]       = useState(false)

  useEffect(() => {
    checkServers(); checkApi()
    loadAIConfig().then(loaded => {
      setCfg(loaded)
      setActiveBackend((loaded["ACTIVE_BACKEND"] as ProviderKey) || "")
    })
    api.getCustomFields().then(setCustomFields).catch(() => {})
  }, [])

  const checkServers = async () => { setServerStatus(await window.electron.serverStatus().catch(() => null)) }
  const checkApi     = async () => {
    setApiPing("checking")
    setApiPing((await api.ping().catch(() => null))?.ok ? "ok" : "err")
  }

  const set = (key: string, val: string) => { setCfg(p => ({ ...p, [key]: val })); setDirty(true) }

  const selectBackend = (id: ProviderKey) => {
    const next = activeBackend === id ? "" : id
    setActiveBackend(next)
    setCfg(p => ({ ...p, ACTIVE_BACKEND: next }))
    setDirty(true)
  }

  const save = async () => {
    setSaving(true)
    const ok = await saveAIConfig({ ...cfg, ACTIVE_BACKEND: activeBackend })
    setSaving(false)
    if (ok) { setDirty(false); onToast("✓ Saved to key.env", "success") }
    else      onToast("Save failed — is the server running?", "destructive")
  }

  const runTest = async (pid: ProviderKey) => {
    setTesting(pid)
    const result = await testProvider(pid)
    setTestResult(p => ({ ...p, [pid]: result }))
    setTesting(null)
    onToast(result.ok ? `✓ ${pid} connected` : `✗ ${pid}: ${result.message}`, result.ok ? "success" : "destructive")
  }

  const hasKey = (p: Provider) =>
    p.keyName ? !!(cfg[p.keyName] || "").trim() :
    p.urlName ? !!(cfg[p.urlName] || "").trim() : false

  const StatusDot = ({ ok }: { ok: boolean }) => (
    <div className={cn("w-2 h-2 rounded-full flex-shrink-0", ok ? "bg-ocr-green shadow-[0_0_5px_#00e87a]" : "bg-muted-foreground/30")} />
  )

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-card flex-shrink-0">
        <span className="text-sm font-mono font-semibold text-foreground flex-1">Settings</span>
        {dirty && (
          <Button onClick={save} disabled={saving} size="sm">
            {saving && <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin"/>}
            Save Changes
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-6 max-w-2xl space-y-8">

          {/* ── Server Status ── */}
          <Section icon={Server} label="Server Status">
            <div className="flex flex-col gap-2">
              {[
                { label: "Batch Server (port 9877)", ok: serverStatus?.batch ?? false },
                { label: "OCR Server   (port 9876)", ok: serverStatus?.ocr   ?? false },
                { label: "API Reachable",             ok: apiPing === "ok"            },
              ].map(s => (
                <div key={s.label} className="flex items-center gap-3 p-3 border border-border rounded-sm bg-card">
                  <StatusDot ok={s.ok} />
                  <span className="text-[11px] font-mono text-foreground flex-1">{s.label}</span>
                  <Badge variant={s.ok ? "success" : "outline"}>{s.ok ? "Running" : "Offline"}</Badge>
                </div>
              ))}
              <Button variant="ghost" size="sm" className="self-start" onClick={() => { checkServers(); checkApi() }}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5"/> Recheck
              </Button>
            </div>
          </Section>

          <Separator />

          {/* ── AI Providers ── */}
          <Section icon={Bot} label="AI Extraction — Providers">
            <p className="text-[10px] font-mono text-muted-foreground mb-4 leading-relaxed">
              Keys are saved to <span className="text-ocr-cyan">python/key.env</span>.
              Mark one provider as <span className="text-ocr-yellow font-semibold">Active</span> to
              always use it first. Without an active provider, the server tries each in order until one succeeds.
            </p>

            <div className="flex flex-col gap-2">
              {PROVIDERS.map(p => {
                const Icon       = p.icon
                const isActive   = activeBackend === p.id
                const isOpen     = expanded === p.id
                const configured = hasKey(p)
                const tr         = testResult[p.id]

                return (
                  <div key={p.id} className={cn(
                    "border rounded-sm overflow-hidden transition-colors",
                    isActive ? "border-ocr-yellow/40" : "border-border"
                  )}>
                    {/* ── Collapsed row ── */}
                    <div className="flex items-center gap-3 px-3 py-2.5 bg-card cursor-pointer"
                      onClick={() => setExpanded(isOpen ? null : p.id)}>
                      <span className="text-muted-foreground">
                        {isOpen ? <ChevronDown className="h-3.5 w-3.5"/> : <ChevronRight className="h-3.5 w-3.5"/>}
                      </span>
                      <Icon className={cn("h-4 w-4 flex-shrink-0", p.iconColor)}/>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-mono font-semibold text-foreground">{p.label}</span>
                          {p.free  && <Badge variant="success"  className="h-3.5 text-[8px]">Free</Badge>}
                          {p.local && <Badge variant="outline"  className="h-3.5 text-[8px]">Local</Badge>}
                          {isActive   && <Badge variant="warning"  className="h-3.5 text-[8px]">Active</Badge>}
                          {configured && !isActive &&
                            <Badge variant="outline" className="h-3.5 text-[8px] text-ocr-green border-ocr-green/30">Configured</Badge>}
                        </div>
                        <p className="text-[9px] text-muted-foreground truncate mt-0.5">{p.description}</p>
                      </div>
                      {/* indicator dot */}
                      <div className={cn("w-2 h-2 rounded-full flex-shrink-0",
                        tr?.ok  ? "bg-ocr-green shadow-[0_0_5px_#00e87a]" :
                        tr      ? "bg-ocr-red" :
                        configured ? "bg-ocr-yellow/70" : "bg-muted-foreground/20"
                      )}/>
                      {/* Set active button (separate from expand click) */}
                      <button
                        onClick={e => { e.stopPropagation(); selectBackend(p.id) }}
                        className={cn(
                          "flex-shrink-0 text-[9px] font-mono px-2 py-1 border rounded-sm transition-all",
                          isActive
                            ? "border-ocr-yellow/50 text-ocr-yellow bg-ocr-yellow/10"
                            : "border-border text-muted-foreground hover:border-ocr-cyan hover:text-ocr-cyan"
                        )}
                      >
                        {isActive ? "✓ Active" : "Set Active"}
                      </button>
                    </div>

                    {/* ── Expanded config ── */}
                    {isOpen && (
                      <div className="px-4 py-4 border-t border-border bg-background space-y-4">

                        {/* API Key */}
                        {p.keyName && (
                          <div>
                            <Label className="mb-1.5">{p.keyLabel}</Label>
                            <div className="relative">
                              <Input
                                type={showKey[p.id] ? "text" : "password"}
                                value={cfg[p.keyName] || ""}
                                onChange={e => set(p.keyName!, e.target.value)}
                                placeholder={p.keyPlaceholder ?? ""}
                                className="pr-9 font-mono text-[11px]"
                              />
                              <button
                                onClick={() => setShowKey(s => ({ ...s, [p.id]: !s[p.id] }))}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                              >
                                {showKey[p.id] ? <EyeOff className="h-3.5 w-3.5"/> : <Eye className="h-3.5 w-3.5"/>}
                              </button>
                            </div>
                            <p className="text-[9px] font-mono text-muted-foreground/60 mt-1">
                              env: <span className="text-ocr-cyan">{p.keyName}</span>
                            </p>
                          </div>
                        )}

                        {/* URL (Ollama) */}
                        {p.urlName && (
                          <div>
                            <Label className="mb-1.5">Server URL</Label>
                            <Input
                              value={cfg[p.urlName] || ""}
                              onChange={e => set(p.urlName!, e.target.value)}
                              placeholder="http://localhost:11434"
                              className="font-mono text-[11px]"
                            />
                            <p className="text-[9px] font-mono text-muted-foreground/60 mt-1">
                              env: <span className="text-ocr-cyan">{p.urlName}</span>
                            </p>
                          </div>
                        )}

                        {/* Model */}
                        <div>
                          <Label className="mb-1.5">Model</Label>
                          <Input
                            value={cfg[p.modelName] || p.defaultModel}
                            onChange={e => set(p.modelName, e.target.value)}
                            placeholder={p.defaultModel}
                            className="font-mono text-[11px] mb-1.5"
                          />
                          <div className="flex flex-wrap gap-1">
                            {p.models.map(m => (
                              <button key={m} onClick={() => set(p.modelName, m)}
                                className={cn(
                                  "px-2 py-0.5 text-[9px] font-mono border rounded-sm transition-all",
                                  (cfg[p.modelName] || p.defaultModel) === m
                                    ? "border-ocr-cyan/50 text-ocr-cyan bg-ocr-cyan/5"
                                    : "border-border text-muted-foreground hover:border-border/80 hover:text-foreground"
                                )}>
                                {m}
                              </button>
                            ))}
                          </div>
                          <p className="text-[9px] font-mono text-muted-foreground/60 mt-1">
                            env: <span className="text-ocr-cyan">{p.modelName}</span>
                          </p>
                        </div>

                        {/* Test */}
                        <div className="flex items-center gap-3 pt-1">
                          <Button variant="ghost" size="sm"
                            disabled={testing === p.id || !hasKey(p)}
                            onClick={() => runTest(p.id)}>
                            {testing === p.id
                              ? <><RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin"/>Testing…</>
                              : <><Zap className="h-3.5 w-3.5 mr-1.5"/>Test Connection</>}
                          </Button>
                          {tr && (
                            <span className={cn("text-[10px] font-mono flex items-center gap-1.5",
                              tr.ok ? "text-ocr-green" : "text-ocr-red")}>
                              {tr.ok ? <CheckCircle2 className="h-3 w-3"/> : <Circle className="h-3 w-3"/>}
                              {tr.message}
                            </span>
                          )}
                          {!hasKey(p) && (
                            <span className="text-[9px] font-mono text-muted-foreground/40">
                              {p.local ? "Enter URL to test" : "Enter API key to test"}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Fallback note */}
            <div className="mt-4 p-3 bg-card border border-border rounded-sm text-[10px] font-mono text-muted-foreground space-y-1">
              <p className="text-foreground font-semibold">Auto-fallback order (no Active set):</p>
              <p>OpenRouter → DeepSeek → Gemini → Anthropic → Ollama</p>
              <p className="text-muted-foreground/50 mt-1">
                Set <span className="text-ocr-yellow">Active</span> to skip the chain and always use one provider.
              </p>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <Button onClick={save} disabled={saving || !dirty} variant={dirty ? "default" : "ghost"}>
                {saving && <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin"/>}
                Save to key.env
              </Button>
              {!dirty && <span className="text-[10px] font-mono text-muted-foreground/50">No unsaved changes</span>}
            </div>
          </Section>

          <Separator />

          {/* ── Custom Fields ── */}
          <Section icon={GripVertical} label="Custom Fields">
            <p className="text-[10px] font-mono text-muted-foreground mb-4 leading-relaxed">
              Add your own fields that appear in every batch alongside the QB fields.
              Toggle <span className="text-ocr-purple font-semibold">AI Extract</span> to have the AI try to fill the field automatically,
              or leave it off for manual entry during review.
            </p>

            <div className="flex flex-col gap-2 mb-3">
              {customFields.map((cf, i) => (
                <CustomFieldRow
                  key={cf.key}
                  field={cf}
                  onChange={updated => {
                    setCustomFields(prev => prev.map((f, j) => j === i ? updated : f))
                    setCfDirty(true)
                  }}
                  onDelete={() => {
                    setCustomFields(prev => prev.filter((_, j) => j !== i))
                    setCfDirty(true)
                  }}
                />
              ))}
              {customFields.length === 0 && (
                <p className="text-[10px] font-mono text-muted-foreground/40 py-4 text-center border border-dashed border-border rounded-sm">
                  No custom fields yet — add one below
                </p>
              )}
            </div>

            <Button variant="ghost" size="sm" onClick={() => {
              const key = "custom_" + Date.now()
              setCustomFields(prev => [...prev, {
                key, qb: "", desc: "", type: "str", options: [], ai_extract: false, cat: "Custom"
              }])
              setCfDirty(true)
            }}>
              <Plus className="h-3.5 w-3.5 mr-1.5"/> Add Field
            </Button>

            <div className="flex items-center gap-3 mt-4">
              <Button
                onClick={async () => {
                  setCfSaving(true)
                  const ok = await api.saveCustomFields(customFields).then(r => r.ok).catch(() => false)
                  setCfSaving(false)
                  if (ok) { setCfDirty(false); onToast("✓ Custom fields saved", "success") }
                  else onToast("Save failed — is the server running?", "destructive")
                }}
                disabled={cfSaving || !cfDirty}
                variant={cfDirty ? "default" : "ghost"}
              >
                {cfSaving && <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin"/>}
                Save Custom Fields
              </Button>
              {!cfDirty && <span className="text-[10px] font-mono text-muted-foreground/50">No unsaved changes</span>}
            </div>
          </Section>

          <Separator />

          {/* ── About ── */}
          <Section icon={HardDrive} label="About">
            <div className="text-[11px] font-mono space-y-2 text-muted-foreground">
              {[
                ["App",       "OCR Accounting Suite"],
                ["Version",   "1.0.0"],
                ["OCR Engine","PaddleOCR v4 (PP-OCRv5)"],
                ["AI",        "OpenRouter / DeepSeek / Gemini / Claude / Ollama"],
                ["Framework", "Electron + React + Vite"],
                ["UI",        "shadcn/ui + Tailwind CSS"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-1 border-b border-border/50 last:border-0">
                  <span>{k}</span><span className="text-foreground">{v}</span>
                </div>
              ))}
            </div>
          </Section>

        </div>
      </ScrollArea>
    </div>
  )
}

function Section({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        <Icon className="h-4 w-4 text-ocr-cyan"/>
        <span className="text-xs font-mono font-semibold text-foreground uppercase tracking-wider">{label}</span>
      </div>
      {children}
    </div>
  )
}

const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "str",    label: "Text"   },
  { value: "amount", label: "Amount" },
  { value: "date",   label: "Date"   },
  { value: "enum",   label: "Enum"   },
  { value: "pin",    label: "PIN"    },
]

function CustomFieldRow({
  field, onChange, onDelete
}: {
  field: CustomField
  onChange: (f: CustomField) => void
  onDelete: () => void
}) {
  const [showOptions, setShowOptions] = useState(false)

  return (
    <div className="border border-border rounded-sm bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2">
        {/* Label */}
        <Input
          value={field.qb}
          onChange={e => onChange({ ...field, qb: e.target.value, desc: e.target.value || field.desc })}
          placeholder="Field label (e.g. Project Code)"
          className="flex-1 font-mono text-[11px] h-7"
        />
        {/* Type */}
        <Select value={field.type} onValueChange={v => onChange({ ...field, type: v as FieldType })}>
          <SelectTrigger className="w-24 h-7 text-[10px] font-mono">
            <SelectValue/>
          </SelectTrigger>
          <SelectContent>
            {FIELD_TYPES.map(t => (
              <SelectItem key={t.value} value={t.value} className="text-[10px] font-mono">{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* AI Extract toggle */}
        <button
          onClick={() => onChange({ ...field, ai_extract: !field.ai_extract })}
          title={field.ai_extract ? "AI will extract this field" : "Manual entry only"}
          className={cn(
            "flex items-center gap-1 px-2 py-1 text-[9px] font-mono border rounded-sm transition-all flex-shrink-0",
            field.ai_extract
              ? "border-ocr-purple/50 text-ocr-purple bg-ocr-purple/10"
              : "border-border text-muted-foreground hover:border-border/80"
          )}
        >
          <Wand2 className="h-3 w-3"/>
          AI
        </button>
        {/* Options toggle for enum */}
        {field.type === "enum" && (
          <button
            onClick={() => setShowOptions(s => !s)}
            className="text-[9px] font-mono text-muted-foreground hover:text-foreground border border-border rounded-sm px-2 py-1"
          >
            Options
          </button>
        )}
        {/* Delete */}
        <button onClick={onDelete} className="text-muted-foreground/40 hover:text-ocr-red transition-colors flex-shrink-0">
          <Trash2 className="h-3.5 w-3.5"/>
        </button>
      </div>
      {/* Description (optional) */}
      <div className="px-3 pb-2">
        <Input
          value={field.desc}
          onChange={e => onChange({ ...field, desc: e.target.value })}
          placeholder="Description (optional — helps AI understand the field)"
          className="font-mono text-[10px] h-6 bg-background/50"
        />
      </div>
      {/* Enum options */}
      {field.type === "enum" && showOptions && (
        <div className="px-3 pb-2 border-t border-border/50 pt-2">
          <p className="text-[9px] font-mono text-muted-foreground mb-1">Options — one per line</p>
          <textarea
            rows={3}
            value={(field.options || []).join("\n")}
            onChange={e => onChange({ ...field, options: e.target.value.split("\n").map(s => s.trim()).filter(Boolean) })}
            placeholder={"Option A\nOption B\nOption C"}
            className="w-full bg-background border border-border rounded-sm px-2 py-1.5 text-[10px] font-mono text-foreground resize-none outline-none focus:border-ocr-cyan/50"
          />
        </div>
      )}
    </div>
  )
}
