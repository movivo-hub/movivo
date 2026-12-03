import { CampaignsDashboard } from '@/components/dashboard/campaigns-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function CampaignsPage() {
  const session = await requireDashboardCapability(
    'control_center.marketing.read',
    '/dashboard/campanhas',
  );
  return (
    <CampaignsDashboard
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.marketing.write')}
    />
  );
}
