import { PartnersDashboard } from '@/components/dashboard/partners/partners-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function PartnersPage() {
  const session = await requireDashboardCapability(
    'control_center.partners.read',
    '/dashboard/socios',
  );
  return (
    <PartnersDashboard
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.partners.write')}
    />
  );
}
