'use client';

import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { ICON_BUTTON } from './control-center-table';

const LONG_PRESS_MS = 450;

function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}
const TOUCH_HINT_MS = 2_500;

export function IconAction({
  label,
  hint,
  icon: Icon,
  href,
  onClick,
  informational = false,
  className,
}: {
  label: string;
  hint?: string;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
  informational?: boolean;
  className?: string;
}) {
  const tipId = useId();
  const [open, setOpen] = useState(false);
  const pressTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  const lastPointer = useRef('mouse');

  useEffect(
    () => () => {
      window.clearTimeout(pressTimer.current);
      window.clearTimeout(hideTimer.current);
    },
    [],
  );

  const showFor = (ms: number) => {
    setOpen(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setOpen(false), ms);
  };

  const handlers = {
    onMouseEnter: () => setOpen(true),
    onMouseLeave: () => setOpen(false),
    onFocus: (event: { currentTarget: Element }) => {
      if (focusVisible(event.currentTarget)) setOpen(true);
    },
    onBlur: () => setOpen(false),
    onKeyDown: (event: { key: string }) => {
      if (event.key === 'Escape') setOpen(false);
    },
    onPointerDown: (event: PointerEvent) => {
      lastPointer.current = event.pointerType;
      if (event.pointerType !== 'touch') return;
      suppressClick.current = false;
      window.clearTimeout(pressTimer.current);
      pressTimer.current = window.setTimeout(() => {
        suppressClick.current = true;
        showFor(TOUCH_HINT_MS);
      }, LONG_PRESS_MS);
    },
    onPointerUp: () => window.clearTimeout(pressTimer.current),
    onPointerCancel: () => window.clearTimeout(pressTimer.current),
    onContextMenu: (event: MouseEvent) => {
      if (suppressClick.current) event.preventDefault();
    },
    onClick: (event: MouseEvent) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        event.preventDefault();
        return;
      }
      if (informational) {
        event.preventDefault();
        if (lastPointer.current === 'touch') showFor(TOUCH_HINT_MS * 2);
        else setOpen(true);
        return;
      }
      onClick?.();
    },
  };

  const triggerClass = cn(
    buttonVariants({ variant: 'ghost', size: 'icon' }),
    ICON_BUTTON,
    informational && 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
    className,
  );
  const content = <Icon aria-hidden="true" />;
  const common = {
    'aria-label': label,
    'aria-describedby': hint ? tipId : undefined,
    className: triggerClass,
    ...handlers,
  };

  return (
    <span className="relative inline-flex">
      {href ? (
        <Link href={href} {...common}>
          {content}
        </Link>
      ) : (
        <button type="button" {...common} aria-expanded={informational ? open : undefined}>
          {content}
        </button>
      )}
      <span
        role="tooltip"
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-0 bottom-full z-20 mb-2 w-max max-w-[min(18rem,calc(100vw-2rem))] rounded-md border border-border bg-popover px-3 py-1.5 text-xs leading-snug text-popover-foreground shadow-lg transition-opacity duration-150 motion-reduce:transition-none',
          open ? 'opacity-100' : 'invisible opacity-0',
        )}
      >
        {hint ? (
          <>
            <span className="font-medium">{label}</span>
            <span id={tipId} className="mt-0.5 block text-muted-foreground">
              {hint}
            </span>
          </>
        ) : (
          label
        )}
      </span>
    </span>
  );
}
