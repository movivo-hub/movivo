'use client';

import { useEffect } from 'react';

export const REVIEW_HOLD_HEARTBEAT_MS = 30_000;

const holdUrl = (id: string) =>
  `/api/dashboard/control/exceptions/${encodeURIComponent(id)}/review-hold`;

export function useReviewHold(id: string, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const url = holdUrl(id);
    let released = false;

    const send = (active: boolean) =>
      fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      }).catch(() => undefined);

    void send(true);
    const timer = window.setInterval(() => void send(true), REVIEW_HOLD_HEARTBEAT_MS);

    const release = () => {
      if (released) return;
      released = true;
      window.clearInterval(timer);
      const beacon = new Blob([JSON.stringify({ active: false })], { type: 'application/json' });
      if (!navigator.sendBeacon?.(url, beacon)) void send(false);
    };

    window.addEventListener('pagehide', release);
    return () => {
      window.removeEventListener('pagehide', release);
      release();
    };
  }, [id, enabled]);
}
