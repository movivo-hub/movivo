import { RevenueDashboard } from '@/components/dashboard/finance/revenue-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function FinancePage() {
  const session = await requireDashboardCapability(
    'control_center.finance.read',
    '/dashboard/financeiro',
  );
  return (
    <RevenueDashboard
      canOpenStudent={hasAllCapabilities(session.capabilities, 'control_center.students.read')}
    />
  );
}
