import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { DashboardShell } from '@/components/dashboard/dashboard-shell';

import { safeNextPath } from '@/lib/safe-next-path';

import { requireDashboardRole } from './_lib/session';

export const metadata: Metadata = {
  title: { absolute: 'Movivo - Plataforma Interna' },
  robots: { index: false, follow: false, nocache: true },
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireDashboardRole(safeNextPath((await headers()).get('x-movivo-path')));
  return <DashboardShell {...session}>{children}</DashboardShell>;
}
