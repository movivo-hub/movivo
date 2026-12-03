import { ResultDashboard } from '@/components/dashboard/finance/result-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function ProjectionPage() {
  const session = await requireDashboardCapability(
    'control_center.finance.read',
    '/dashboard/projecao',
  );
  return (
    <ResultDashboard
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.finance.write')}
    />
  );
}
