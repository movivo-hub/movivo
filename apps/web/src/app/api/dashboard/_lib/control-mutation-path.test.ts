import { describe, expect, it } from 'vitest';

import { isAllowedControlMutationPath, isAllowedControlPutPath } from './control-mutation-path';

const ID = '11111111-1111-4111-8111-111111111111';

describe('allowlist de mutações do Control Center', () => {
  it.each([
    'ai/knowledge/review',
    'ai/knowledge/research/topic',
    'ai/knowledge/research/review',
    'ai/taco/import',
    `ai/knowledge/${ID}/retry`,
    `ai/knowledge/${ID}/archive`,
    `ai/knowledge/${ID}/delete`,
    `exceptions/${ID}/claim`,
    `exceptions/${ID}/approve`,
    `exceptions/${ID}/reject`,
    `exceptions/${ID}/resolve`,
    `exceptions/${ID}/request-adjustment`,
    `exceptions/${ID}/regenerate`,
    `exceptions/${ID}/review-hold`,
    `exceptions/${ID}/substitute`,
    'agents/profiles/HYROX/drafts',
    'agents/profiles/PERSONA_FEMALE/drafts',
    'agents/profiles/PERSONA_MALE/drafts',
    `methodology/documents/${ID}/test/cancel`,
    `agents/profiles/documents/${ID}/update`,
    `agents/profiles/documents/${ID}/test`,
    `agents/profiles/documents/${ID}/publish`,
    `agents/profiles/documents/${ID}/discard`,
    'ai/simulate',
    'ai/guardrails',
    'ai/exercise-catalog',
    'ai/exercise-catalog/retire',
    'ai/exercise-catalog/favorite',
    'ai/exercise-catalog/unfavorite',
    `conversations/${ID}/ai-attendance`,
    `conversations/${ID}/messages`,
    `conversations/${ID}/read`,
    'scripts/workout-daily-scan/run',
    'scripts/exercise-catalog-refresh/run',
  ])('autoriza somente a mutação conhecida %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    'overview',
    'ai/knowledge/delete-all',
    'ai/knowledge/upload',
    'ai/knowledge/not-a-uuid/archive',
    `ai/knowledge/${ID}/content`,
    'ai/methodology',
    `ai/methodology/${ID}/publish`,
    'ai/persona',
    `exceptions/${ID}`,
    `exceptions/${ID}/delete`,
    `exceptions/${ID}/approve/extra`,
    'agents/profiles/hyrox/drafts',
    'agents/profiles/PERSONA_OUTRA/drafts',
    'agents/profiles/HYROX_/drafts',
    'agents/profiles/documents/not-a-uuid/publish',
    `agents/profiles/documents/${ID}/delete`,
    `methodology/documents/${ID}/test/estimate`,
    `methodology/documents/${ID}/test/cancel/extra`,
    'exceptions/not-a-uuid/approve',
    'ai/exercise-catalog/favorites',
    'ai/exercise-catalog/favorite/extra',
    'ai/exercise-catalog/unfavorite-all',
    'ai/exercise-catalog/Favorite',
    'conversations',
    `conversations/${ID}`,
    `conversations/${ID}/photo`,
    `conversations/${ID}/messages/extra`,
    `conversations/${ID}/read/extra`,
    `conversations/${ID}/unread`,
    `conversations/${ID}/delete`,
    'conversations/not-a-uuid/messages',
    'ai/exercise-catalog/delete',
    'scripts',
    'scripts/run',
    'scripts//run',
    'scripts/workout-daily-scan',
    'scripts/workout-daily-scan/run/extra',
    'scripts/Workout/run',
    'scripts/../run',
    'scripts/a_b/run',
  ])('recusa o caminho não autorizado %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });
});

describe('allowlist de PUT do Control Center', () => {
  it.each(['FAST', 'STANDARD', 'REASONING', 'VISION'])(
    'autoriza trocar as rotas do nível %s',
    (tier) => {
      expect(isAllowedControlPutPath(`agents/tiers/${tier}`)).toBe(true);
    },
  );

  it('autoriza editar o protocolo em revisão de um caso (só com UUID)', () => {
    expect(isAllowedControlPutPath(`exceptions/${ID}/protocol`)).toBe(true);
  });

  it.each([
    'agents/tiers',
    'agents/tiers/fast',
    'agents/tiers/TRANSCRIBE',
    'agents/tiers/FAST/extra',
    'agents/costs',
    'exceptions/abc/approve',
    'exceptions/not-a-uuid/protocol',
    `exceptions/${ID}/protocol/extra`,
    `exceptions/${ID}/approve`,
  ])('recusa o caminho %s', (path) => {
    expect(isAllowedControlPutPath(path)).toBe(false);
  });
});

describe('rotas de escrita de Marketing', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each([
    'marketing/ad-spend',
    `marketing/ad-spend/${UUID}/reverse`,
    'marketing/influencers',
    `marketing/influencers/${UUID}/archive`,
    `marketing/influencers/${UUID}/coupons`,
    `marketing/influencers/${UUID}/contracts`,
    `marketing/influencers/${UUID}/payouts`,
    `marketing/influencers/${UUID}/emails`,
    `marketing/influencers/payouts/${UUID}/pay`,
    'marketing/coupons',
    `marketing/coupons/${UUID}/activate`,
    `marketing/coupons/${UUID}/deactivate`,
    `marketing/coupons/${UUID}/delete`,
  ])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    'marketing/web',
    'marketing/influencers/abc/archive',
    `marketing/influencers/${UUID}/delete`,
    `marketing/ad-spend/${UUID}`,
    `marketing/coupons/${UUID}/archive`,
    'marketing/coupons/abc/delete',
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });

  it.each([
    `marketing/influencers/${UUID}`,
    `marketing/influencers/coupons/${UUID}`,
    `marketing/influencers/contracts/${UUID}`,
    `marketing/coupons/${UUID}`,
  ])('libera PUT em %s', (path) => {
    expect(isAllowedControlPutPath(path)).toBe(true);
  });

  it.each(['marketing/influencers', `marketing/influencers/payouts/${UUID}`])(
    'recusa PUT em %s',
    (path) => {
      expect(isAllowedControlPutPath(path)).toBe(false);
    },
  );
});

describe('rotas de escrita do Financeiro', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each(['finance/expenses', `finance/expenses/${UUID}/reverse`])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    'finance/revenue',
    'finance/expenses/abc/reverse',
    `finance/expenses/${UUID}`,
    'finance/model-pricing',
    'finance/expenses/materialize-recurring',
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });
});

describe('rotas de escrita de Sócios', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each(['partners', `partners/documents/${UUID}/delete`])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each(['partners/people', `partners/documents/${UUID}`, 'partners/documents/abc/delete'])(
    'recusa POST em %s',
    (path) => {
      expect(isAllowedControlMutationPath(path)).toBe(false);
    },
  );

  it('libera PUT só nos dados de uma pessoa', () => {
    expect(isAllowedControlPutPath(`partners/people/${UUID}`)).toBe(true);
    expect(isAllowedControlPutPath('partners')).toBe(false);
  });
});

describe('rotas de escrita do Calendário editorial', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each([
    'marketing/social/posts',
    'marketing/social/metrics',
    'marketing/social/ai/suggest',
    `marketing/social/posts/${UUID}/status`,
    `marketing/social/posts/${UUID}/delete`,
    `marketing/social/media/${UUID}/delete`,
  ])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    'marketing/social',
    `marketing/social/posts/${UUID}`,
    'marketing/social/media/abc/delete',
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });

  it('libera PUT só no post e no perfil de uma rede conhecida', () => {
    expect(isAllowedControlPutPath(`marketing/social/posts/${UUID}`)).toBe(true);
    expect(isAllowedControlPutPath('marketing/social/profiles/INSTAGRAM')).toBe(true);
    expect(isAllowedControlPutPath('marketing/social/profiles/THREADS')).toBe(true);
    expect(isAllowedControlPutPath('marketing/social/profiles/minha-rede')).toBe(false);
    expect(isAllowedControlPutPath('marketing/social/profiles/INSTAGRAM/extra')).toBe(false);
  });

  it('cadastrar e remover rede', () => {
    expect(isAllowedControlMutationPath('marketing/social/profiles')).toBe(true);
    expect(isAllowedControlMutationPath('marketing/social/profiles/THREADS/archive')).toBe(true);
    expect(isAllowedControlMutationPath('marketing/social/profiles/threads/archive')).toBe(false);
  });
});

describe('rotas de escrita do Sistema', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each([
    'system/ops/queues/whatsapp-outbound/retry-failed',
    'system/ops/queues/whatsapp-outbound/pause',
    'system/ops/queues/whatsapp-outbound/jobs/123/retry',
    'system/ops/queues/whatsapp-outbound/jobs/abc:1/remove',
    'system/secrets/ANTHROPIC_API_KEY/test',
    'system/secrets/ANTHROPIC_API_KEY/remove',
    'system/cicd/runs/987654321/rerun',
    'system/cicd/runs/987654321/rerun-failed',
    'system/cicd/runs/987654321/cancel',
    'system/cicd/dispatch',
    'staff/invite',
    `staff/${UUID}/resend-invite`,
    `staff/${UUID}/deactivate`,
    `staff/${UUID}/activate`,
    `staff/${UUID}/reset-mfa`,
    `staff/${UUID}/revoke-sessions`,
    'integration/whatsapp/logout',
    'scripts/care-scan/run',
  ])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    'system/secrets/anthropic_api_key/test',
    'system/secrets/ANTHROPIC_API_KEY/reveal',
    'system/cicd/runs/abc/rerun',
    'staff/abc/deactivate',
    `staff/${UUID}/delete`,
    `staff/${UUID}/role`,
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });

  it('PUT só para gravar chave conhecida e mudar papel', () => {
    expect(isAllowedControlPutPath('system/secrets/OPENAI_API_KEY')).toBe(true);
    expect(isAllowedControlPutPath('system/secrets/openai')).toBe(false);
    expect(isAllowedControlPutPath(`staff/${UUID}/role`)).toBe(true);
    expect(isAllowedControlPutPath('staff/abc/role')).toBe(false);
  });
});

describe('rotas de escrita do assistente de ideias e do conector', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it.each([
    'marketing/social/assistant/chats',
    `marketing/social/assistant/chats/${UUID}/messages`,
    `marketing/social/assistant/chats/${UUID}/delete`,
    `marketing/social/assistant/chats/${UUID}/ideas/save`,
    'connector/consent',
    `connector/grants/${UUID}/revoke`,
  ])('libera POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(true);
  });

  it.each([
    `marketing/social/assistant/chats/${UUID}`,
    'marketing/social/assistant/chats/abc/messages',
    'connector/grants/abc/revoke',
    'connector/requests/abc',
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });

  it('PUT só para renomear ou arquivar uma conversa', () => {
    expect(isAllowedControlPutPath(`marketing/social/assistant/chats/${UUID}`)).toBe(true);
    expect(isAllowedControlPutPath('marketing/social/assistant/chats/abc')).toBe(false);
  });
});

describe('rotas de escrita das Provas', () => {
  const UUID = '11111111-1111-4111-8111-111111111111';

  it('libera PUT para editar o protocolo de suplementação e POST para pedir ajuste', () => {
    expect(isAllowedControlPutPath(`races/fueling/${UUID}`)).toBe(true);
    expect(isAllowedControlMutationPath(`races/fueling/${UUID}/regenerate`)).toBe(true);
  });

  it.each([
    'races/fueling/abc/regenerate',
    `races/fueling/${UUID}`,
    `races/fueling/${UUID}/regenerate/extra`,
    `races/students/${UUID}`,
    `races/fueling/by-case/${UUID}`,
  ])('recusa POST em %s', (path) => {
    expect(isAllowedControlMutationPath(path)).toBe(false);
  });

  it.each([
    'races/fueling/abc',
    `races/fueling/${UUID}/regenerate`,
    `races/fueling/by-case/${UUID}`,
  ])('recusa PUT em %s', (path) => {
    expect(isAllowedControlPutPath(path)).toBe(false);
  });
});
