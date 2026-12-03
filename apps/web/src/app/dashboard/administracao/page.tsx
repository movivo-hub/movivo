import { AdministrationDashboard } from '@/components/dashboard/system/administration-dashboard';

import { requireDashboardCapability } from '../_lib/session';

export default async function AdministrationPage() {
  await requireDashboardCapability('control_center.staff.manage', '/dashboard/administracao');
  return <AdministrationDashboard />;
}
