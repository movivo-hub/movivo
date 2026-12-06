import { AudienceDashboard } from '@/components/dashboard/marketing/audience-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function AudiencePage() {
  const session = await requireDashboardCapability(
    'control_center.marketing.read',
    '/dashboard/perfil-clientes',
  );
  return (
    <AudienceDashboard
      canOpenStudent={hasAllCapabilities(session.capabilities, 'control_center.students.read')}
    />
  );
}
