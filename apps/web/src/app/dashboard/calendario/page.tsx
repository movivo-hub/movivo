import { SocialCalendarDashboard } from '@/components/dashboard/marketing/social/social-calendar-dashboard';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../_lib/session';

export default async function SocialCalendarPage() {
  const session = await requireDashboardCapability(
    'control_center.marketing.read',
    '/dashboard/calendario',
  );
  return (
    <SocialCalendarDashboard
      canWrite={hasAllCapabilities(session.capabilities, 'control_center.marketing.write')}
    />
  );
}
