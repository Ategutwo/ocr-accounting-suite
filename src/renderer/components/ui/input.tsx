import * as React from 'react';
import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-8 w-full rounded-sm border border-border bg-card px-3 py-1 text-xs font-mono text-foreground placeholder:text-muted-foreground/50 focus:border-ocr-cyan focus:outline-none focus:ring-0 disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';
export { Input };
