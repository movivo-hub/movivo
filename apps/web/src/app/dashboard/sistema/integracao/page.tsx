import { IntegrationsDashboard } from '@/components/dashboard/system/integrations-dashboard';

import { requireDashboardCapability } from '../../_lib/session';

export default async function IntegrationPage() {
  await requireDashboardCapability('control_center.system.read', '/dashboard/sistema/integracao');
  return <IntegrationsDashboard />;
}
