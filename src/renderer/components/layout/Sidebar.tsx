import React from 'react';
import { ScanLine, Layers, History, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';

export type NavPage = 'batch' | 'ocr' | 'history' | 'settings';

interface SidebarProps {
  page: NavPage;
  onNavigate: (p: NavPage) => void;
  batchCount?: number;
}

const NAV = [
  { id: 'batch'    as NavPage, label: 'Batch',   icon: Layers,   desc: 'Process folders' },
  { id: 'ocr'      as NavPage, label: 'Studio',  icon: ScanLine, desc: 'Single file OCR' },
  { id: 'history'  as NavPage, label: 'History', icon: History,  desc: 'Past results'    },
];

export function Sidebar({ page, onNavigate, batchCount = 0 }: SidebarProps) {
  return (
    <aside className="w-16 flex-shrink-0 bg-card border-r border-border flex flex-col items-center py-3 gap-1">
      {/* Logo */}
      <div className="mb-4 flex flex-col items-center">
        <div className="w-8 h-8 rounded-sm bg-ocr-cyan/10 border border-ocr-cyan/30 flex items-center justify-center">
          <ScanLine className="h-4 w-4 text-ocr-cyan" />
        </div>
      </div>

      {NAV.map(item => {
        const Icon = item.icon;
        const active = page === item.id;
        return (
          <button
            key={item.id}
            onClick={() => onNavigate(item.id)}
            title={item.desc}
            className={cn(
              'relative w-12 h-12 rounded-sm flex flex-col items-center justify-center gap-0.5 transition-all group',
              active
                ? 'bg-ocr-cyan/10 border border-ocr-cyan/30 text-ocr-cyan'
                : 'text-muted-foreground hover:text-foreground hover:bg-accent border border-transparent'
            )}
          >
            <Icon className="h-4 w-4" />
            <span className="text-[9px] font-mono uppercase tracking-wider">{item.label}</span>
            {active && (
              <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-6 bg-ocr-cyan rounded-r-full" />
            )}
          </button>
        );
      })}

      <div className="flex-1" />
      <button
        onClick={() => onNavigate('settings')}
        title="Settings"
        className={cn(
          'w-12 h-12 rounded-sm flex flex-col items-center justify-center gap-0.5 transition-all',
          page === 'settings'
            ? 'bg-ocr-cyan/10 border border-ocr-cyan/30 text-ocr-cyan'
            : 'text-muted-foreground hover:text-foreground hover:bg-accent border border-transparent'
        )}
      >
        <Settings className="h-4 w-4" />
        <span className="text-[9px] font-mono uppercase tracking-wider">Settings</span>
      </button>
    </aside>
  );
}
