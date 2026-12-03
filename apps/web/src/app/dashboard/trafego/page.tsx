import { TrafficDashboard } from '@/components/dashboard/marketing/traffic-dashboard';

import { requireDashboardCapability } from '../_lib/session';

export default async function TrafficPage() {
  await requireDashboardCapability('control_center.marketing.read', '/dashboard/trafego');
  return <TrafficDashboard />;
}
