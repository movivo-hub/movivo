import { ConnectorConsent } from '@/components/dashboard/marketing/social/connector-consent';

import { requireDashboardCapability } from '../_lib/session';

export default async function ConnectorConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ pedido?: string }>;
}) {
  const { pedido } = await searchParams;
  const request = typeof pedido === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(pedido) ? pedido : '';
  await requireDashboardCapability(
    ['control_center.marketing.read', 'control_center.marketing.write'],
    request ? `/dashboard/conectar?pedido=${request}` : '/dashboard',
  );
  return <ConnectorConsent request={request} />;
}
