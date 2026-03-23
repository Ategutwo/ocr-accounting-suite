import * as React from "react"

export type ToastVariant = "default" | "success" | "destructive" | "purple" | "warning"

interface ToastItem {
  id:       string
  title:    string
  variant?: ToastVariant
}

// ── Singleton store on globalThis so it survives Vite HMR reloads ─────────────
// Without this, each HMR cycle creates new _listeners array → old listeners
// stay registered on old closures → toasts never clear.
declare global { var __ocrToastStore: ToastStore | undefined }

class ToastStore {
  items:    ToastItem[] = []
  listeners = new Set<(items: ToastItem[]) => void>()
  timers    = new Map<string, ReturnType<typeof setTimeout>>()
  readonly DURATION = 3500

  subscribe(fn: (items: ToastItem[]) => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private notify() {
    this.listeners.forEach(l => l([...this.items]))
  }

  add(title: string, variant: ToastVariant = "default") {
    // Dedupe: if same message already showing, just reset its timer
    const existing = this.items.find(t => t.title === title)
    if (existing) {
      clearTimeout(this.timers.get(existing.id))
      this.timers.set(existing.id, setTimeout(() => this.remove(existing.id), this.DURATION))
      return
    }
    // Cap at 4
    while (this.items.length >= 4) this.remove(this.items[this.items.length - 1].id)

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    this.items = [{ id, title, variant }, ...this.items]
    this.notify()
    this.timers.set(id, setTimeout(() => this.remove(id), this.DURATION))
  }

  remove(id: string) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    const before = this.items.length
    this.items = this.items.filter(i => i.id !== id)
    if (this.items.length !== before) this.notify()
  }

  clear() {
    this.timers.forEach(t => clearTimeout(t))
    this.timers.clear()
    this.items = []
    this.notify()
  }
}

if (!globalThis.__ocrToastStore) {
  globalThis.__ocrToastStore = new ToastStore()
}
const store = globalThis.__ocrToastStore

// ── Hook ─────────────────────────────────────────────────────────────────────
export function useToast() {
  const [items, setItems] = React.useState<ToastItem[]>([...store.items])

  React.useEffect(() => {
    // Sync state immediately on mount (toasts fired before mount are visible)
    setItems([...store.items])
    return store.subscribe(setItems)
  }, [])

  return {
    toasts:  items,
    toast:   React.useCallback((title: string, variant?: ToastVariant) => store.add(title, variant), []),
    dismiss: React.useCallback((id: string) => store.remove(id), []),
    clear:   React.useCallback(() => store.clear(), []),
  }
}

// Imperative API — call from anywhere without a hook
export const toast   = (title: string, variant?: ToastVariant) => store.add(title, variant)
export const dismiss = (id: string) => store.remove(id)
