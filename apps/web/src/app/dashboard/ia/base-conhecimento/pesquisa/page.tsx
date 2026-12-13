import { KnowledgeResearchPanel } from '@/components/dashboard/knowledge-research';
import { hasAllCapabilities } from '@/lib/control-center-access';

import { requireDashboardCapability } from '../../../_lib/session';

export default async function KnowledgeResearchPage() {
  const session = await requireDashboardCapability(
    'control_center.ai.config.read',
    '/dashboard/ia/base-conhecimento/pesquisa',
  );
  const canWrite = hasAllCapabilities(session.capabilities, 'control_center.ai.knowledge.write');
  return (
    <KnowledgeResearchPanel
      canRequest={canWrite}
      canReview={
        canWrite && hasAllCapabilities(session.capabilities, 'control_center.ai.knowledge.approve')
      }
    />
  );
}
