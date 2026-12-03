'use client';

import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export function Checkbox({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <span className={cn('relative inline-grid size-[18px] shrink-0 place-items-center', className)}>
      <input
        type="checkbox"
        className={cn(
          'peer col-start-1 row-start-1 size-[18px] cursor-pointer appearance-none rounded-[5px] border border-input bg-card',
          'transition-[background-color,border-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
          'hover:border-foreground/40 active:scale-[0.94]',
          'checked:border-verde-pulso checked:bg-verde-pulso checked:hover:border-verde-pulso',
          'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'motion-reduce:transition-none',
        )}
        {...props}
      />
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className={cn(
          'pointer-events-none col-start-1 row-start-1 size-3 scale-50 text-[color:var(--petroleo-vivo)] opacity-0',
          'transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
          'peer-checked:scale-100 peer-checked:opacity-100 motion-reduce:transition-none',
        )}
      >
        <path
          d="M3.5 8.5 6.5 11.5 12.5 4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
