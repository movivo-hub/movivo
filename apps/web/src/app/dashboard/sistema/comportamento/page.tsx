import { BehaviorFlagsDashboard } from '@/components/dashboard/system/behavior-flags-dashboard';

import { requireDashboardCapability } from '../../_lib/session';

export default async function BehaviorFlagsPage() {
  await requireDashboardCapability(
    'control_center.system.read',
    '/dashboard/sistema/comportamento',
  );
  return <BehaviorFlagsDashboard />;
}
