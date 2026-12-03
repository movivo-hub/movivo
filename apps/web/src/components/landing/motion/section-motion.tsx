'use client';

import { useRef, type ReactNode } from 'react';

import { SECTION_EFFECTS, type SectionEffect } from './effects';
import { useGsap } from './use-gsap';

type SectionMotionProps = {
  effect: SectionEffect;
  className?: string;
  children: ReactNode;
};

export function SectionMotion({ effect, className, children }: SectionMotionProps) {
  const ref = useRef<HTMLDivElement>(null);
  useGsap(ref, (api) => SECTION_EFFECTS[effect](api));
  return (
    <div ref={ref} className={className} data-motion={effect}>
      {children}
    </div>
  );
}
