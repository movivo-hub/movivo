import { cn } from '@/lib/utils';

import landing from '../landing.module.css';

type SectionIndexProps = {
  label: string;
  className?: string;
};

export function SectionIndex({ label, className }: SectionIndexProps) {
  return <p className={cn(landing.eyebrow, className)}>{label}</p>;
}
