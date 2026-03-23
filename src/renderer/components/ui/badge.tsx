import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-sm border px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider transition-colors',
  {
    variants: {
      variant: {
        default:     'border-ocr-cyan/30 bg-ocr-cyan/10 text-ocr-cyan',
        success:     'border-ocr-green/30 bg-ocr-green/10 text-ocr-green',
        warning:     'border-ocr-yellow/30 bg-ocr-yellow/10 text-ocr-yellow',
        destructive: 'border-ocr-red/30 bg-ocr-red/10 text-ocr-red',
        purple:      'border-ocr-purple/30 bg-ocr-purple/10 text-ocr-purple',
        outline:     'border-border text-muted-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
