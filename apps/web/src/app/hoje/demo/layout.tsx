import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { StudentDemo } from '@/components/training/demo/student-demo';
import { studentDemoEnabled } from '@/lib/student-demo';

export default function StudentDemoLayout({ children }: { children: ReactNode }) {
  if (!studentDemoEnabled()) notFound();
  return <StudentDemo>{children}</StudentDemo>;
}
