import { CicdDashboard } from '@/components/dashboard/system/cicd-dashboard';

import { requireDashboardCapability } from '../../_lib/session';

export default async function CicdPage() {
  await requireDashboardCapability('control_center.system.read', '/dashboard/sistema/cicd');
  return <CicdDashboard />;
}
