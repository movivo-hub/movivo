import { QueuesDashboard } from '@/components/dashboard/system/queues-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../../_lib/session';

export default async function QueuesPage() {
  const session = await requireDashboardCapability(
    'control_center.system.read',
    '/dashboard/sistema/filas',
  );
  return (
    <QueuesDashboard
      canOperate={hasAllCapabilities(session.capabilities, 'control_center.system.operate')}
    />
  );
}
