import { AudienceDashboard } from '@/components/dashboard/marketing/audience-dashboard';

import { requireDashboardCapability } from '../_lib/session';

export default async function AudiencePage() {
  await requireDashboardCapability('control_center.marketing.read', '/dashboard/perfil-clientes');
  return <AudienceDashboard />;
}
