import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm text-xs font-mono font-semibold uppercase tracking-wider ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default:     'bg-ocr-cyan text-background hover:shadow-[0_0_12px_#00d4ff]',
        destructive: 'bg-ocr-red text-white hover:shadow-[0_0_12px_#ff3a5c]',
        success:     'bg-ocr-green text-background hover:shadow-[0_0_12px_#00e87a]',
        warning:     'bg-ocr-orange text-background hover:shadow-[0_0_12px_#ff6b00]',
        ghost:       'border border-border text-muted-foreground hover:border-ocr-cyan hover:text-ocr-cyan',
        purple:      'bg-ocr-purple text-background hover:shadow-[0_0_12px_#a78bfa]',
        link:        'text-ocr-cyan underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-4 py-2',
        sm:      'h-6 px-2 py-1 text-[10px]',
        lg:      'h-10 px-6',
        icon:    'h-8 w-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
