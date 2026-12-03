import { InfluencersDashboard } from '@/components/dashboard/marketing/influencers-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function InfluencersPage() {
  const session = await requireDashboardCapability(
    'control_center.marketing.read',
    '/dashboard/influenciadores',
  );
  return (
    <InfluencersDashboard
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.marketing.write')}
    />
  );
}
