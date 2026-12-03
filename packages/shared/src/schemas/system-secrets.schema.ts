import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const SECRET_GROUPS = [
  'AI',
  'WHATSAPP',
  'PAYMENT',
  'EMAIL',
  'ANALYTICS',
  'WEARABLES',
  'CICD',
  'OBSERVABILITY',
] as const;
export type SecretGroup = (typeof SECRET_GROUPS)[number];

export const SECRET_GROUP_LABELS: Record<SecretGroup, string> = {
  AI: 'Inteligência artificial',
  WHATSAPP: 'WhatsApp (Evolution)',
  PAYMENT: 'Pagamentos (Asaas)',
  EMAIL: 'E-mail (Resend)',
  ANALYTICS: 'Analytics (PostHog)',
  WEARABLES: 'Relógios (Strava)',
  CICD: 'CI/CD (GitHub)',
  OBSERVABILITY: 'Observabilidade (Grafana Cloud)',
};

export interface SecretDefinition {
  key: string;
  label: string;
  group: SecretGroup;
  kind: 'SECRET' | 'SETTING';
  description: string;
  where: string;
  pattern: string;
  patternHint: string;
  testable: boolean;
}

export const SECRET_CATALOG: readonly SecretDefinition[] = [
  {
    key: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek',
    group: 'AI',
    kind: 'SECRET',
    description: 'Agentes de IA: conversas com os alunos, planos e revisões.',
    where: 'platform.deepseek.com → API keys',
    pattern: '^sk-[A-Za-z0-9]{20,}$',
    patternHint: 'Começa com sk-',
    testable: true,
  },
  {
    key: 'ANTHROPIC_API_KEY',
    label: 'Anthropic (Claude)',
    group: 'AI',
    kind: 'SECRET',
    description: 'Agentes de IA, quando o DeepSeek não responde.',
    where: 'console.anthropic.com → API keys',
    pattern: '^sk-ant-[A-Za-z0-9_-]{20,}$',
    patternHint: 'Começa com sk-ant-',
    testable: true,
  },
  {
    key: 'OPENAI_API_KEY',
    label: 'OpenAI',
    group: 'AI',
    kind: 'SECRET',
    description: 'Agentes de IA (reserva), transcrição de áudio e busca na base de conhecimento.',
    where: 'platform.openai.com → API keys',
    pattern: '^sk-[A-Za-z0-9_-]{20,}$',
    patternHint: 'Começa com sk-',
    testable: true,
  },
  {
    key: 'GROQ_API_KEY',
    label: 'Groq',
    group: 'AI',
    kind: 'SECRET',
    description: 'Transcrição de áudio (reserva).',
    where: 'console.groq.com → API keys',
    pattern: '^gsk_[A-Za-z0-9]{20,}$',
    patternHint: 'Começa com gsk_',
    testable: true,
  },
  {
    key: 'GEMINI_API_KEY',
    label: 'Google Gemini',
    group: 'AI',
    kind: 'SECRET',
    description: 'Assistente de ideias e sugestões do calendário editorial.',
    where: 'aistudio.google.com → Get API key',
    pattern: '^(?:AIza[0-9A-Za-z_-]{30,}|AQ\\.[0-9A-Za-z_.-]{30,})$',
    patternHint: 'Começa com AQ. ou AIza',
    testable: true,
  },
  {
    key: 'GEMINI_MODEL',
    label: 'Modelo do Gemini',
    group: 'AI',
    kind: 'SETTING',
    description: 'Modelo do assistente de ideias.',
    where: 'ai.google.dev → Modelos',
    pattern: '^gemini-[a-z0-9.-]{2,60}$',
    patternHint: 'Ex.: gemini-3.8-flash',
    testable: true,
  },
  {
    key: 'GEMINI_FALLBACK_MODEL',
    label: 'Modelo reserva do Gemini',
    group: 'AI',
    kind: 'SETTING',
    description: 'Modelo do assistente de ideias quando o principal está sobrecarregado.',
    where: 'ai.google.dev → Modelos',
    pattern: '^gemini-[a-z0-9.-]{2,60}$',
    patternHint: 'Ex.: gemini-3.5-flash-lite',
    testable: true,
  },
  {
    key: 'EVOLUTION_API_KEY',
    label: 'Chave da Evolution',
    group: 'WHATSAPP',
    kind: 'SECRET',
    description: 'Acesso ao servidor da Evolution (envio e status do WhatsApp).',
    where: 'Variável AUTHENTICATION_API_KEY do servidor da Evolution',
    pattern: '^[A-Za-z0-9_-]{16,}$',
    patternHint: 'Letras, números, - e _ (mín. 16)',
    testable: true,
  },
  {
    key: 'EVOLUTION_WEBHOOK_TOKEN',
    label: 'Token do webhook da Evolution',
    group: 'WHATSAPP',
    kind: 'SECRET',
    description: 'Confere que as mensagens recebidas vêm mesmo da Evolution.',
    where: 'Valor que vocês escolhem (mín. 43 caracteres); a API reconfigura o webhook sozinha.',
    pattern: '^[A-Za-z0-9_-]{43,}$',
    patternHint: 'Letras, números, - e _ (mín. 43)',
    testable: false,
  },
  {
    key: 'ASAAS_API_KEY',
    label: 'Chave do Asaas',
    group: 'PAYMENT',
    kind: 'SECRET',
    description: 'Cria cobranças e assinaturas.',
    where: 'Asaas → Integrações → Chave de API',
    pattern: '^\\$?aact_\\S{20,}$',
    patternHint: 'Começa com $aact_',
    testable: true,
  },
  {
    key: 'ASAAS_WEBHOOK_SECRET',
    label: 'Token do webhook do Asaas',
    group: 'PAYMENT',
    kind: 'SECRET',
    description: 'Confere que os avisos de pagamento vêm mesmo do Asaas.',
    where: 'O mesmo valor cadastrado no webhook, no painel do Asaas.',
    pattern: '^\\S{32,255}$',
    patternHint: '32 a 255 caracteres, sem espaços',
    testable: false,
  },
  {
    key: 'RESEND_API_KEY',
    label: 'Chave do Resend',
    group: 'EMAIL',
    kind: 'SECRET',
    description: 'Envio de e-mails pela plataforma.',
    where: 'resend.com → API Keys',
    pattern: '^re_[A-Za-z0-9_]{10,}$',
    patternHint: 'Começa com re_',
    testable: true,
  },
  {
    key: 'POSTHOG_PERSONAL_API_KEY',
    label: 'Chave pessoal do PostHog',
    group: 'ANALYTICS',
    kind: 'SECRET',
    description: 'Leitura do tráfego do site para Marketing.',
    where: 'PostHog → Settings → Personal API keys (escopo query:read)',
    pattern: '^phx_[A-Za-z0-9_-]{20,}$',
    patternHint: 'Começa com phx_',
    testable: true,
  },
  {
    key: 'POSTHOG_PROJECT_ID',
    label: 'ID do projeto do PostHog',
    group: 'ANALYTICS',
    kind: 'SETTING',
    description: 'Número do projeto de onde o tráfego é lido.',
    where: 'PostHog → Settings → Project → Project ID',
    pattern: '^\\d{1,12}$',
    patternHint: 'Só números',
    testable: true,
  },
  {
    key: 'STRAVA_CLIENT_SECRET',
    label: 'Client secret do Strava',
    group: 'WEARABLES',
    kind: 'SECRET',
    description: 'Conexão do relógio do aluno pelo Strava.',
    where: 'strava.com/settings/api',
    pattern: '^\\S{20,}$',
    patternHint: 'Mín. 20 caracteres',
    testable: false,
  },
  {
    key: 'STRAVA_WEBHOOK_VERIFY_TOKEN',
    label: 'Token do webhook do Strava',
    group: 'WEARABLES',
    kind: 'SECRET',
    description: 'Confere que os avisos de treino vêm mesmo do Strava.',
    where: 'Valor que vocês escolhem ao assinar o webhook (mín. 32 caracteres).',
    pattern: '^\\S{32,}$',
    patternHint: 'Mín. 32 caracteres',
    testable: false,
  },
  {
    key: 'GITHUB_TOKEN',
    label: 'Token do GitHub',
    group: 'CICD',
    kind: 'SECRET',
    description: 'Lista e aciona o GitHub Actions (CI e deploy) em Sistema → CI/CD.',
    where:
      'github.com/settings/personal-access-tokens → fine-grained, só este repositório, Actions: leitura e escrita',
    pattern: '^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$',
    patternHint: 'Começa com github_pat_',
    testable: true,
  },
  {
    key: 'GITHUB_REPOSITORY',
    label: 'Repositório',
    group: 'CICD',
    kind: 'SETTING',
    description: 'Repositório do código no formato dono/nome.',
    where: 'Ex.: movivo-hub/movivo',
    pattern: '^[\\w.-]+/[\\w.-]+$',
    patternHint: 'dono/nome',
    testable: true,
  },
  {
    key: 'GRAFANA_OTLP_ENDPOINT',
    label: 'Endpoint OTLP',
    group: 'OBSERVABILITY',
    kind: 'SETTING',
    description: 'Para onde vão logs, métricas e rastros.',
    where: 'Grafana Cloud → seu stack → OpenTelemetry → Endpoint',
    pattern: '^https://\\S+$',
    patternHint: 'https://otlp-gateway-….grafana.net/otlp',
    testable: false,
  },
  {
    key: 'GRAFANA_OTLP_INSTANCE_ID',
    label: 'Instance ID',
    group: 'OBSERVABILITY',
    kind: 'SETTING',
    description: 'Identificador do stack (usuário da autenticação).',
    where: 'Grafana Cloud → seu stack → OpenTelemetry → Instance ID',
    pattern: '^\\d{3,12}$',
    patternHint: 'Só números',
    testable: false,
  },
  {
    key: 'GRAFANA_OTLP_TOKEN',
    label: 'Token do Grafana Cloud',
    group: 'OBSERVABILITY',
    kind: 'SECRET',
    description: 'Permissão para enviar logs, métricas e rastros.',
    where: 'Grafana Cloud → seu stack → OpenTelemetry → Generate token',
    pattern: '^\\S{20,}$',
    patternHint: 'Mín. 20 caracteres',
    testable: true,
  },
];

export const secretEntrySchema = z.object({
  key: z.string(),
  configured: z.boolean(),
  source: z.enum(['PANEL', 'SERVER', 'MISSING']),
  value: z.string().nullable(),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
  lastTest: z.object({ ok: z.boolean(), message: z.string(), at: z.string() }).nullable(),
});
export type SecretEntry = z.infer<typeof secretEntrySchema>;

export const systemSecretsResponseSchema = z.object({
  data: z.object({
    entries: z.array(secretEntrySchema),
    serverManaged: z.array(z.object({ label: z.string(), configured: z.boolean() })),
    canWrite: z.boolean(),
  }),
  meta: controlCenterMetaSchema,
});
export type SystemSecretsResponse = z.infer<typeof systemSecretsResponseSchema>;

export const secretWriteInputSchema = z.object({
  value: z.string().min(1).max(4096),
  skipTest: z.boolean().default(false),
});
export type SecretWriteInput = z.input<typeof secretWriteInputSchema>;

export const secretActionResponseSchema = z.object({
  data: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
