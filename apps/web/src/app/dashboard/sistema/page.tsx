import { HealthDashboard } from '@/components/dashboard/system/health-dashboard';

import { requireDashboardCapability } from '../_lib/session';

export default async function SystemPage() {
  await requireDashboardCapability('control_center.system.read', '/dashboard/sistema');
  return <HealthDashboard />;
}
