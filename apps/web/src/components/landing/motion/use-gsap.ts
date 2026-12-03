'use client';

import { useEffect, useRef, type RefObject } from 'react';

import { loadGsap, MOTION_QUERIES, type GsapApi, type MotionConditions } from './gsap';

export type MotionSetup = (
  api: GsapApi & { root: HTMLElement; conditions: MotionConditions },
) => void | (() => void);

export function useGsap(ref: RefObject<HTMLElement | null>, setup: MotionSetup): void {
  const setupRef = useRef(setup);

  useEffect(() => {
    setupRef.current = setup;
  });

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let cancelled = false;
    let revert: (() => void) | undefined;

    void loadGsap().then((api) => {
      if (cancelled) return;
      const mm = api.gsap.matchMedia(root);
      mm.add(
        MOTION_QUERIES,
        (context) => {
          const conditions = context.conditions as MotionConditions;
          return setupRef.current({ ...api, root, conditions });
        },
        root,
      );
      revert = () => mm.revert();
    });

    return () => {
      cancelled = true;
      revert?.();
    };
  }, [ref]);
}
