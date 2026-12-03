'use client';

import { useEffect, useState } from 'react';

export const LANDING_ROOT_SELECTOR = '[data-landing-root]';

export function useLandingPortal(): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setContainer(document.querySelector<HTMLElement>(LANDING_ROOT_SELECTOR));
  }, []);
  return container;
}
