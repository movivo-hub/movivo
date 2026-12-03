import { InfluencerDetailView } from '@/components/dashboard/marketing/influencer-detail';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../../_lib/session';

export default async function InfluencerPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireDashboardCapability(
    'control_center.marketing.read',
    '/dashboard/influenciadores',
  );
  const { id } = await params;
  return (
    <InfluencerDetailView
      id={id}
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.marketing.write')}
    />
  );
}
