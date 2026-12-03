'use client';

import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import { MOTION_QUERIES } from '../motion/gsap';

import { WhatsAppScreen, type ChatItem } from './whatsapp';
import styles from './whatsapp.module.css';

type ScriptedChatProps = {
  items: readonly ChatItem[];
  initial: number;
  label: string;
  className?: string;
};

type State = {
  count: number;
  draft: string;
  presence: 'online' | 'digitando…';
  pressing: 'send' | 'camera' | null;
};

const PACE = {
  readMin: 900,
  readPerChar: 14,
  readMax: 2400,
  keyMax: 55,
  typingTotalMax: 1900,
  replyMin: 800,
  replyPerChar: 7,
  replyMax: 2100,
  burst: 650,
  hold: 7000,
} as const;

function lengthOf(item: ChatItem): number {
  if (item.kind === 'text') return item.text.length;
  if (item.kind === 'day') return 0;
  return (item.caption ?? '').length + 40;
}

export function ScriptedChat({ items, initial, label, className }: ScriptedChatProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLOListElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>({
    count: items.length,
    draft: '',
    presence: 'online',
    pressing: null,
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const motion = window.matchMedia(MOTION_QUERIES.motion).matches;
    if (!motion || typeof IntersectionObserver !== 'function') {
      setReady(true);
      return;
    }

    let cancelled = false;
    let visible = false;
    let wake: (() => void) | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        if (visible) wake?.();
      },
      { threshold: 0.35 },
    );
    observer.observe(root);

    const timers = new Set<number>();
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(() => {
          timers.delete(id);
          resolve();
        }, ms);
        timers.add(id);
      });
    const whenVisible = () =>
      visible ? Promise.resolve() : new Promise<void>((resolve) => (wake = resolve));
    const step = async (ms: number) => {
      await whenVisible();
      if (cancelled) throw new Error('cancelled');
      await sleep(ms);
      if (cancelled) throw new Error('cancelled');
    };
    const set = (patch: Partial<State>) => setState((current) => ({ ...current, ...patch }));
    const pinToBottom = () => {
      const thread = threadRef.current;
      if (!thread) return;
      const end = performance.now() + 520;
      const follow = () => {
        thread.scrollTop = thread.scrollHeight;
        if (performance.now() < end && !cancelled) requestAnimationFrame(follow);
      };
      requestAnimationFrame(follow);
    };
    const show = (count: number) => {
      set({ count });
      pinToBottom();
    };

    async function play() {
      for (;;) {
        set({ count: initial, draft: '', presence: 'online', pressing: null });
        pinToBottom();
        await step(700);
        for (let index = initial; index < items.length; index += 1) {
          const item = items[index];
          const previous = items[index - 1];
          if (!item) continue;
          if (item.kind === 'day') {
            await step(400);
            show(index + 1);
            continue;
          }
          if (item.from === 'you') {
            const read = previous ? lengthOf(previous) : 0;
            await step(Math.min(PACE.readMax, PACE.readMin + read * PACE.readPerChar));
            if (item.kind === 'text') {
              const perKey = Math.min(PACE.keyMax, PACE.typingTotalMax / item.text.length);
              for (let typed = 1; typed <= item.text.length; typed += 1) {
                set({ draft: item.text.slice(0, typed) });
                await step(perKey);
              }
              await step(260);
              set({ pressing: 'send' });
              await step(140);
              set({ pressing: null, draft: '' });
            } else {
              set({ pressing: 'camera' });
              await step(160);
              set({ pressing: null });
              await step(700);
            }
            show(index + 1);
            continue;
          }
          const burst = previous && previous.kind !== 'day' && previous.from === 'movivo';
          if (burst) {
            await step(PACE.burst);
          } else {
            await step(450);
            set({ presence: 'digitando…' });
            await step(Math.min(PACE.replyMax, PACE.replyMin + lengthOf(item) * PACE.replyPerChar));
          }
          set({ presence: 'online' });
          show(index + 1);
        }
        await step(PACE.hold);
      }
    }

    setReady(true);
    play().catch(() => undefined);

    return () => {
      cancelled = true;
      observer.disconnect();
      timers.forEach((id) => window.clearTimeout(id));
      wake?.();
    };
  }, [items, initial]);

  return (
    <div
      ref={rootRef}
      className={cn(styles.scripted, className)}
      data-chat-ready={ready ? '' : undefined}
    >
      <WhatsAppScreen
        items={items.slice(0, state.count)}
        animateFrom={ready ? initial : Infinity}
        presence={state.presence}
        draft={state.draft}
        pressing={state.pressing}
        mode="live"
        label={label}
        threadRef={threadRef}
      />
    </div>
  );
}
