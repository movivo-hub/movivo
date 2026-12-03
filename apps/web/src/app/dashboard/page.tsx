import { redirect } from 'next/navigation';

import { OverviewDashboard } from '@/components/dashboard/overview-dashboard';
import { landingPathForRole } from '@/lib/control-center-access';

import { requireDashboardRole } from './_lib/session';

export default async function DashboardPage() {
  const session = await requireDashboardRole('/dashboard');
  if (!session.capabilities.includes('control_center.overview.read')) {
    const target = landingPathForRole(session.role, session.capabilities);
    redirect(target === '/dashboard' ? '/entrar?erro=sem-permissao' : target);
  }
  return <OverviewDashboard />;
}
