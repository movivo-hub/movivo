import { agentProfileKeySchema } from '@movivo/shared';

const UUID_SEGMENT = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';

const STATIC_MUTATIONS = new Set([
  'ai/simulate',
  'ai/faq',
  'ai/faq/rollback',
  'ai/faq/retire',
  'ai/exercise-catalog',
  'ai/exercise-catalog/retire',
  'ai/exercise-catalog/favorite',
  'ai/exercise-catalog/unfavorite',
  'ai/guardrails',
  'ai/guardrails/rollback',
  'ai/guardrails/retire',
  'ai/forbidden-topics',
  'ai/forbidden-topics/submit',
  'ai/forbidden-topics/approve',
  'ai/forbidden-topics/retire',
  'ai/knowledge/review',
  'ai/knowledge/research/topic',
  'ai/knowledge/research/review',
  'ai/taco/import',
  'ai/taco/foods',
  'integration/whatsapp/instance',
  'integration/whatsapp/logout',
  'exceptions/notifications/read',
  'marketing/ad-spend',
  'marketing/influencers',
  'marketing/coupons',
  'finance/expenses',
  'partners',
  'marketing/social/posts',
  'marketing/social/metrics',
  'marketing/social/profiles',
  'marketing/social/ai/suggest',
  'marketing/social/assistant/chats',
  'connector/consent',
  'system/cicd/dispatch',
  'staff/invite',
]);

const PARAMETERIZED_MUTATIONS = [
  new RegExp(`^ai/knowledge/${UUID_SEGMENT}/(?:retry|archive|delete)$`, 'i'),
  new RegExp(`^conversations/${UUID_SEGMENT}/(?:ai-attendance|messages|read)$`, 'i'),
  /^scripts\/[a-z0-9-]{1,80}\/run$/,
  new RegExp(
    `^exceptions/${UUID_SEGMENT}/(?:claim|approve|reject|resolve|request-adjustment|regenerate|review-hold|substitute)$`,
    'i',
  ),
  new RegExp(`^ai/taco/foods/${UUID_SEGMENT}/retire$`, 'i'),
  new RegExp(`^finance/expenses/${UUID_SEGMENT}/reverse$`, 'i'),
  new RegExp(`^partners/documents/${UUID_SEGMENT}/delete$`, 'i'),
  /^system\/ops\/queues\/[a-z0-9-]{1,60}\/(?:retry-failed|pause|resume)$/,
  /^system\/secrets\/[A-Z][A-Z0-9_]{2,63}\/(?:test|remove)$/,
  /^system\/cicd\/runs\/\d{1,20}\/(?:rerun|rerun-failed|cancel)$/,
  new RegExp(
    `^staff/${UUID_SEGMENT}/(?:resend-invite|deactivate|activate|reset-mfa|revoke-sessions)$`,
    'i',
  ),
  /^system\/ops\/queues\/[a-z0-9-]{1,60}\/jobs\/[\w:.%-]{1,200}\/(?:retry|remove)$/,
  new RegExp(`^marketing/social/posts/${UUID_SEGMENT}/(?:status|delete)$`, 'i'),
  new RegExp(`^marketing/social/media/${UUID_SEGMENT}/delete$`, 'i'),
  new RegExp(
    `^marketing/social/assistant/chats/${UUID_SEGMENT}/(?:messages|delete|ideas/save)$`,
    'i',
  ),
  new RegExp(`^connector/grants/${UUID_SEGMENT}/revoke$`, 'i'),
  /^marketing\/social\/profiles\/[A-Z][A-Z0-9_]{0,29}\/archive$/,
  new RegExp(`^protocols/${UUID_SEGMENT}/(?:manual|modalities)$`, 'i'),
  /^methodology\/domains\/[A-Z]{3,16}\/drafts$/,
  new RegExp(`^methodology/documents/${UUID_SEGMENT}/(?:update|test|publish|discard)$`, 'i'),
  new RegExp(`^methodology/documents/${UUID_SEGMENT}/test/cancel$`, 'i'),
  new RegExp(`^agents/profiles/(?:${agentProfileKeySchema.options.join('|')})/drafts$`),
  new RegExp(`^agents/profiles/documents/${UUID_SEGMENT}/(?:update|test|publish|discard)$`, 'i'),
  new RegExp(`^marketing/ad-spend/${UUID_SEGMENT}/reverse$`, 'i'),
  new RegExp(
    `^marketing/influencers/${UUID_SEGMENT}/(?:archive|coupons|contracts|payouts|emails)$`,
    'i',
  ),
  new RegExp(`^marketing/influencers/payouts/${UUID_SEGMENT}/pay$`, 'i'),
  new RegExp(`^marketing/coupons/${UUID_SEGMENT}/(?:activate|deactivate|delete)$`, 'i'),
  new RegExp(`^races/fueling/${UUID_SEGMENT}/regenerate$`, 'i'),
];

export function isAllowedControlPutPath(path: string): boolean {
  return (
    /^agents\/tiers\/(?:FAST|STANDARD|REASONING|VISION)$/.test(path) ||
    new RegExp(`^exceptions/${UUID_SEGMENT}/protocol$`, 'i').test(path) ||
    new RegExp(`^protocols/${UUID_SEGMENT}/(?:TRAINING|NUTRITION)$`, 'i').test(path) ||
    new RegExp(`^ai/taco/foods/${UUID_SEGMENT}$`, 'i').test(path) ||
    new RegExp(`^marketing/influencers/(?:coupons/|contracts/)?${UUID_SEGMENT}$`, 'i').test(path) ||
    new RegExp(`^marketing/coupons/${UUID_SEGMENT}$`, 'i').test(path) ||
    new RegExp(`^partners/people/${UUID_SEGMENT}$`, 'i').test(path) ||
    new RegExp(`^marketing/social/posts/${UUID_SEGMENT}$`, 'i').test(path) ||
    new RegExp(`^marketing/social/assistant/chats/${UUID_SEGMENT}$`, 'i').test(path) ||
    /^marketing\/social\/profiles\/[A-Z][A-Z0-9_]{0,29}$/.test(path) ||
    /^system\/secrets\/[A-Z][A-Z0-9_]{2,63}$/.test(path) ||
    new RegExp(`^staff/${UUID_SEGMENT}/role$`, 'i').test(path) ||
    new RegExp(`^races/fueling/${UUID_SEGMENT}$`, 'i').test(path)
  );
}

export function isAllowedControlMutationPath(path: string): boolean {
  return (
    STATIC_MUTATIONS.has(path) || PARAMETERIZED_MUTATIONS.some((pattern) => pattern.test(path))
  );
}
