import React, { createContext, useContext, useState } from 'react'
import { cn } from '@/lib/utils'

interface TabsCtx { value: string; onValueChange: (v: string) => void }
const Ctx = createContext<TabsCtx>({ value: '', onValueChange: () => {} })

interface TabsProps { defaultValue?: string; value?: string; onValueChange?: (v: string) => void; className?: string; children: React.ReactNode }
export function Tabs({ defaultValue = '', value, onValueChange, className, children }: TabsProps) {
  const [internal, setInternal] = useState(defaultValue)
  const current = value ?? internal
  const set = (v: string) => { if (!value) setInternal(v); onValueChange?.(v) }
  return <Ctx.Provider value={{ value: current, onValueChange: set }}><div className={cn('flex flex-col', className)}>{children}</div></Ctx.Provider>
}

export function TabsList({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('flex', className)}>{children}</div>
}

interface TriggerProps { value: string; className?: string; children: React.ReactNode; disabled?: boolean }
export function TabsTrigger({ value, className, children, disabled }: TriggerProps) {
  const { value: cur, onValueChange } = useContext(Ctx)
  const active = cur === value
  return (
    <button
      disabled={disabled}
      onClick={() => onValueChange(value)}
      data-state={active ? 'active' : 'inactive'}
      className={cn('transition-colors', className)}
    >
      {children}
    </button>
  )
}

interface ContentProps { value: string; className?: string; children: React.ReactNode }
export function TabsContent({ value, className, children }: ContentProps) {
  const { value: cur } = useContext(Ctx)
  if (cur !== value) return null
  return <div data-state="active" className={cn('flex-1 overflow-hidden', className)}>{children}</div>
}
