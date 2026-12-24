import { AiQualityDashboard } from '@/components/dashboard/system/ai-quality-dashboard';

import { requireDashboardCapability } from '../../_lib/session';

export default async function AiQualityPage() {
  await requireDashboardCapability('control_center.system.read', '/dashboard/sistema/qualidade');
  return <AiQualityDashboard />;
}
