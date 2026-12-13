import {
  controlCenterCancellationsResponseSchema,
  type ControlCenterCancellationsResponse,
  studentEvolutionSchema,
  type StudentEvolution,
  tacoCatalogResponseSchema,
  tacoFoodsResponseSchema,
  type TacoFoodInput,
  type ImportTacoInput,
  type TacoCatalogResponse,
  type TacoFoodsResponse,
  agentCostsSchema,
  agentsOverviewSchema,
  exceptionActionResponseSchema,
  exceptionDecisionsResponseSchema,
  exceptionDetailSchema,
  exceptionExamFileSchema,
  exceptionListResponseSchema,
  anamnesisAnswersViewSchema,
  swapOptionsResponseSchema,
  type SwapOptions,
  exceptionsSummarySchema,
  type AnamnesisAnswersView,
  type ExceptionScope,
  type ExceptionsSummary,
  type AgentCosts,
  type AgentsOverview,
  type ExceptionDecision,
  type ExceptionDetail,
  type ExceptionListItem,
  agentProfileResponseSchema,
  agentProfilesOverviewSchema,
  agentProfileTestResponseSchema,
  type AgentProfileKey,
  type AgentProfileUpdate,
  protocolAdjustmentResponseSchema,
  protocolRegenerationResponseSchema,
  manualProtocolResponseSchema,
  modalityProtocolResponseSchema,
  type ManualProtocolRequest,
  type ModalityProtocolRequest,
  protocolReviewSchema,
  type EditProtocolRequest,
  type ProtocolReview,
  type ModelTierName,
  type SaveTierRoutesRequest,
  auditSearchResponseSchema,
  configSimulationResponseSchema,
  exerciseCatalogResponseSchema,
  type ExerciseCatalogResponse,
  type FavoriteExerciseCatalogEntryInput,
  type PublishExerciseCatalogEntryInput,
  type RetireExerciseCatalogEntryInput,
  faqEntriesResponseSchema,
  l1GuardrailsResponseSchema,
  type AuditSearchQuery,
  type AuditSearchResponse,
  type ConfigSimulationResponse,
  type FaqEntriesResponse,
  type L1GuardrailsResponse,
  knowledgeDocumentsResponseSchema,
  knowledgeResearchResponseSchema,
  type KnowledgeResearchResponse,
  type ResearchKnowledgeTopicInput,
  type ReviewKnowledgeSuggestionInput,
  knowledgeDocumentContentResponseSchema,
  type KnowledgeDocumentContentResponse,
  type KnowledgeDocumentsResponse,
  type ReviewKnowledgeDocumentInput,
  type PublishFaqEntryInput,
  type PublishL1GuardrailInput,
  type RollbackFaqEntryInput,
  type RetireFaqEntryInput,
  type RetireL1GuardrailInput,
  type RollbackL1GuardrailInput,
  type SimulateAgentConfigInput,
  controlCenterComplianceResponseSchema,
  controlCenterFinanceResponseSchema,
  controlCenterMarketingResponseSchema,
  controlCenterMarketingInsightsResponseSchema,
  controlCenterWebAnalyticsResponseSchema,
  type ControlCenterMarketingInsightsResponse,
  type ControlCenterWebAnalyticsResponse,
  type MarketingPeriodDays,
  controlCenterOverviewResponseSchema,
  overviewDigestResponseSchema,
  controlCenterStudentDetailResponseSchema,
  controlCenterStudentsResponseSchema,
  controlCenterConversationsResponseSchema,
  controlCenterConversationMessagesResponseSchema,
  controlCenterConversationAiAttendanceResponseSchema,
  controlCenterConversationReadResponseSchema,
  controlCenterConversationSendResponseSchema,
  type ControlCenterConversationsResponse,
  type ControlCenterConversationMessagesResponse,
  type ControlCenterConversationAiAttendanceResponse,
  type ControlCenterConversationReadResponse,
  type ControlCenterConversationSendResponse,
  controlCenterSystemResponseSchema,
  type ControlCenterComplianceResponse,
  controlCenterCampaignsResponseSchema,
  type ControlCenterCampaignsResponse,
  type ControlCenterFinanceResponse,
  type ControlCenterMarketingResponse,
  type ControlCenterOverviewResponse,
  type OverviewDigestResponse,
  type ControlCenterStudentDetailResponse,
  type ControlCenterStudentsResponse,
  type ControlCenterSystemResponse,
  partnerDistributionResponseSchema,
  type PartnerDistributionResponse,
  controlCenterIntegrationResponseSchema,
  type ControlCenterIntegrationResponse,
  type CreateWhatsappInstanceInput,
  controlCenterScriptsResponseSchema,
  controlCenterScriptRunResponseSchema,
  type ControlCenterScriptsResponse,
  type ControlCenterScriptRunResponse,
  resultDashboardResponseSchema,
  revenueDashboardResponseSchema,
  type ResultDashboardResponse,
  type RevenueDashboardResponse,
  fuelingProtocolViewSchema,
  fuelingTrialViewSchema,
  raceAssessmentSchema,
  raceDetailsSchema,
  raceViewSchema,
  type FuelingProtocol,
  type FuelingProtocolView,
  type FuelingTrialView,
  type RaceAssessment,
  type RaceDetails,
  type RaceView,
} from '@movivo/shared';
import { looksPortuguese } from './api-message';

interface Parser<T> {
  parse(value: unknown): T;
}

export type KnowledgeDocumentStatus =
  | 'QUARANTINED'
  | 'QUEUED'
  | 'PROCESSING'
  | 'READY_FOR_REVIEW'
  | 'APPROVED'
  | 'INDEXING'
  | 'PUBLISHED'
  | 'REJECTED'
  | 'FAILED'
  | 'ARCHIVED'
  | 'PENDING';

export interface KnowledgeDocumentView {
  id: string;
  title: string;
  topic: string;
  sourceUrl: string | null;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: KnowledgeDocumentStatus;
  uploadedBy: string | null;
  reviewer: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  retainedUntil: string | null;
  blobAvailable: boolean;
  chunkCount: number;
  category?: string | null;
  logicalKey?: string | null;
  version?: number | string | null;
  author?: string | null;
  license?: string | null;
  stage?: string | null;
  errorCode?: string | null;
  canRetry?: boolean;
  processingStage?: string | null;
  processingError?: string | null;
  statusUpdatedAt?: string | null;
}

export interface KnowledgeDocumentsViewResponse extends Omit<KnowledgeDocumentsResponse, 'data'> {
  data: Omit<KnowledgeDocumentsResponse['data'], 'documents'> & {
    documents: KnowledgeDocumentView[];
  };
}

export class ControlCenterApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const KNOWLEDGE_STATUSES = new Set<KnowledgeDocumentStatus>([
  'QUARANTINED',
  'QUEUED',
  'PROCESSING',
  'READY_FOR_REVIEW',
  'APPROVED',
  'INDEXING',
  'PUBLISHED',
  'REJECTED',
  'FAILED',
  'ARCHIVED',
  'PENDING',
]);
function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

const knowledgeDocumentsViewResponseSchema: Parser<KnowledgeDocumentsViewResponse> = {
  parse(value) {
    const strict = knowledgeDocumentsResponseSchema.safeParse(value);
    if (strict.success) {
      const documents = strict.data.data.documents.map((entry) => ({
        ...entry,
        processingStage: optionalString(entry.stage),
        processingError: optionalString(entry.errorCode),
      })) as unknown as KnowledgeDocumentView[];
      return {
        ...strict.data,
        data: { ...strict.data.data, documents },
      } as unknown as KnowledgeDocumentsViewResponse;
    }
    if (!isRecord(value) || !isRecord(value.data) || !Array.isArray(value.data.documents)) {
      throw new Error('Resposta de documentos inválida.');
    }
    const documents = value.data.documents.map((entry) => {
      if (
        !isRecord(entry) ||
        typeof entry.status !== 'string' ||
        !KNOWLEDGE_STATUSES.has(entry.status as KnowledgeDocumentStatus)
      ) {
        throw new Error('Documento inválido.');
      }
      const requiredStrings = [
        'id',
        'title',
        'topic',
        'originalFilename',
        'mimeType',
        'sha256',
        'createdAt',
      ] as const;
      if (requiredStrings.some((key) => typeof entry[key] !== 'string')) {
        throw new Error('Documento incompleto.');
      }
      return {
        ...entry,
        processingStage: optionalString(entry.processingStage ?? entry.stage),
        processingError: optionalString(entry.processingError ?? entry.errorCode),
      } as unknown as KnowledgeDocumentView;
    });
    const base = value as unknown as KnowledgeDocumentsViewResponse;
    return { ...base, data: { ...base.data, documents } };
  },
};

async function request<T>(path: string, schema: Parser<T>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/dashboard/control/${path}`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? 'Seu papel não pode acessar este setor.'
          : 'Não foi possível carregar este setor.';
    throw new ControlCenterApiError(response.status, message);
  }
  try {
    return schema.parse(value);
  } catch {
    throw new ControlCenterApiError(502, 'O setor devolveu dados fora do contrato esperado.');
  }
}

export const parseControlCenterOverview = (value: unknown) =>
  controlCenterOverviewResponseSchema.parse(value);
export const parseControlCenterMarketing = (value: unknown) =>
  controlCenterMarketingResponseSchema.parse(value);
export const parseControlCenterStudents = (value: unknown) =>
  controlCenterStudentsResponseSchema.parse(value);
export const parseControlCenterStudent = (value: unknown) =>
  controlCenterStudentDetailResponseSchema.parse(value);
export const parseControlCenterSystem = (value: unknown) =>
  controlCenterSystemResponseSchema.parse(value);
export const parseControlCenterFinance = (value: unknown) =>
  controlCenterFinanceResponseSchema.parse(value);
export const parseControlCenterCompliance = (value: unknown) =>
  controlCenterComplianceResponseSchema.parse(value);

export function getOverview(signal?: AbortSignal): Promise<ControlCenterOverviewResponse> {
  return request('overview', controlCenterOverviewResponseSchema, signal);
}

export function getOverviewDigest(signal?: AbortSignal): Promise<OverviewDigestResponse> {
  return request('overview/digest', overviewDigestResponseSchema, signal);
}

export function getMarketing(signal?: AbortSignal): Promise<ControlCenterMarketingResponse> {
  return request('marketing', controlCenterMarketingResponseSchema, signal);
}

export function getCancellations(
  days: MarketingPeriodDays,
  signal?: AbortSignal,
): Promise<ControlCenterCancellationsResponse> {
  return request(
    `marketing/cancellations?days=${days}`,
    controlCenterCancellationsResponseSchema,
    signal,
  );
}

export function getWebAnalytics(
  days: MarketingPeriodDays,
  { refresh = false, signal }: { refresh?: boolean; signal?: AbortSignal } = {},
): Promise<ControlCenterWebAnalyticsResponse> {
  return request(
    `marketing/web?days=${days}${refresh ? '&refresh=1' : ''}`,
    controlCenterWebAnalyticsResponseSchema,
    signal,
  );
}

export function getMarketingInsights(
  days: MarketingPeriodDays,
  signal?: AbortSignal,
): Promise<ControlCenterMarketingInsightsResponse> {
  return request(
    `marketing/insights?days=${days}`,
    controlCenterMarketingInsightsResponseSchema,
    signal,
  );
}

export function getCampaigns(signal?: AbortSignal): Promise<ControlCenterCampaignsResponse> {
  return request('campaigns', controlCenterCampaignsResponseSchema, signal);
}

export function getStudents(signal?: AbortSignal): Promise<ControlCenterStudentsResponse> {
  return request('students', controlCenterStudentsResponseSchema, signal);
}

export function getStudent(
  id: string,
  signal?: AbortSignal,
): Promise<ControlCenterStudentDetailResponse> {
  return request(
    `students/${encodeURIComponent(id)}`,
    controlCenterStudentDetailResponseSchema,
    signal,
  );
}

export function getConversations(
  signal?: AbortSignal,
): Promise<ControlCenterConversationsResponse> {
  return request('conversations', controlCenterConversationsResponseSchema, signal);
}

export function getConversationMessages(
  studentId: string,
  before?: string,
  signal?: AbortSignal,
): Promise<ControlCenterConversationMessagesResponse> {
  const query = before ? `?before=${encodeURIComponent(before)}` : '';
  return request(
    `conversations/${encodeURIComponent(studentId)}/messages${query}`,
    controlCenterConversationMessagesResponseSchema,
    signal,
  );
}

export function getNewerConversationMessages(
  studentId: string,
  after: string,
  signal?: AbortSignal,
): Promise<ControlCenterConversationMessagesResponse> {
  return request(
    `conversations/${encodeURIComponent(studentId)}/messages?after=${encodeURIComponent(after)}`,
    controlCenterConversationMessagesResponseSchema,
    signal,
  );
}

export function getConversationMessage(
  studentId: string,
  messageId: string,
  signal?: AbortSignal,
): Promise<ControlCenterConversationMessagesResponse> {
  return request(
    `conversations/${encodeURIComponent(studentId)}/messages?id=${encodeURIComponent(messageId)}`,
    controlCenterConversationMessagesResponseSchema,
    signal,
  );
}

const CONVERSATION_ACTION_MESSAGES = {
  forbidden: 'Seu papel não pode pausar o atendimento nem escrever para o aluno.',
  fallback: 'Não foi possível concluir a operação.',
  contract: 'A operação devolveu dados fora do contrato esperado.',
};

export function setConversationAiPaused(
  studentId: string,
  paused: boolean,
): Promise<ControlCenterConversationAiAttendanceResponse> {
  return mutate(
    `conversations/${encodeURIComponent(studentId)}/ai-attendance`,
    { paused },
    controlCenterConversationAiAttendanceResponseSchema,
    CONVERSATION_ACTION_MESSAGES,
  );
}

export function markConversationRead(
  studentId: string,
  upTo?: string,
): Promise<ControlCenterConversationReadResponse> {
  return mutate(
    `conversations/${encodeURIComponent(studentId)}/read`,
    upTo ? { upTo } : {},
    controlCenterConversationReadResponseSchema,
    CONVERSATION_ACTION_MESSAGES,
  );
}

export function sendConversationMessage(
  studentId: string,
  text: string,
): Promise<ControlCenterConversationSendResponse> {
  return mutate(
    `conversations/${encodeURIComponent(studentId)}/messages`,
    { text },
    controlCenterConversationSendResponseSchema,
    CONVERSATION_ACTION_MESSAGES,
  );
}

export function getSystemSummary(signal?: AbortSignal): Promise<ControlCenterSystemResponse> {
  return request('system', controlCenterSystemResponseSchema, signal);
}

export function getFinanceSummary(signal?: AbortSignal): Promise<ControlCenterFinanceResponse> {
  return request('finance', controlCenterFinanceResponseSchema, signal);
}

export function getRevenueDashboard(signal?: AbortSignal): Promise<RevenueDashboardResponse> {
  return request('finance/revenue', revenueDashboardResponseSchema, signal);
}

export function getResultDashboard(signal?: AbortSignal): Promise<ResultDashboardResponse> {
  return request('finance/result', resultDashboardResponseSchema, signal);
}

export function getComplianceSummary(
  signal?: AbortSignal,
): Promise<ControlCenterComplianceResponse> {
  return request('compliance', controlCenterComplianceResponseSchema, signal);
}

export function getAuditEvents(
  query: AuditSearchQuery,
  signal?: AbortSignal,
): Promise<AuditSearchResponse> {
  const params = new URLSearchParams();
  if (query.actorId) params.set('actorId', query.actorId);
  if (query.action) params.set('action', query.action);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return request(`audit?${params.toString()}`, auditSearchResponseSchema, signal);
}

async function mutate<T>(
  path: string,
  body: unknown,
  schema: Parser<T>,
  messages: { forbidden: string; fallback: string; contract: string } = {
    forbidden: 'Seu papel pode ver a configuração, mas não publicar.',
    fallback: 'Não foi possível concluir a publicação.',
    contract: 'A publicação devolveu dados fora do contrato esperado.',
  },
): Promise<T> {
  const isForm = body instanceof FormData;
  const response = await fetch(`/api/dashboard/control/${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: isForm
      ? { Accept: 'application/json' }
      : { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? messages.forbidden
          : response.status === 413
            ? 'O texto enviado é grande demais para ser salvo de uma vez.'
            : messages.fallback;
    throw new ControlCenterApiError(response.status, message);
  }
  try {
    return schema.parse(value);
  } catch {
    throw new ControlCenterApiError(502, messages.contract);
  }
}

export function simulateAgentConfig(
  input: SimulateAgentConfigInput,
): Promise<ConfigSimulationResponse> {
  return mutate('ai/simulate', input, configSimulationResponseSchema);
}

export function getFaqEntries(signal?: AbortSignal): Promise<FaqEntriesResponse> {
  return request('ai/faq', faqEntriesResponseSchema, signal);
}

export function publishFaqEntry(input: PublishFaqEntryInput): Promise<FaqEntriesResponse> {
  return mutate('ai/faq', input, faqEntriesResponseSchema);
}

export function rollbackFaqEntry(input: RollbackFaqEntryInput): Promise<FaqEntriesResponse> {
  return mutate('ai/faq/rollback', input, faqEntriesResponseSchema);
}

export function retireFaqEntry(input: RetireFaqEntryInput): Promise<FaqEntriesResponse> {
  return mutate('ai/faq/retire', input, faqEntriesResponseSchema);
}

export function getExerciseCatalog(signal?: AbortSignal): Promise<ExerciseCatalogResponse> {
  return request('ai/exercise-catalog', exerciseCatalogResponseSchema, signal);
}

export function publishExerciseCatalogEntry(
  input: PublishExerciseCatalogEntryInput,
): Promise<ExerciseCatalogResponse> {
  return mutate('ai/exercise-catalog', input, exerciseCatalogResponseSchema);
}

export function retireExerciseCatalogEntry(
  input: RetireExerciseCatalogEntryInput,
): Promise<ExerciseCatalogResponse> {
  return mutate('ai/exercise-catalog/retire', input, exerciseCatalogResponseSchema);
}

export function favoriteExerciseCatalogEntry(
  input: FavoriteExerciseCatalogEntryInput,
): Promise<ExerciseCatalogResponse> {
  return mutate('ai/exercise-catalog/favorite', input, exerciseCatalogResponseSchema);
}

export function unfavoriteExerciseCatalogEntry(
  input: FavoriteExerciseCatalogEntryInput,
): Promise<ExerciseCatalogResponse> {
  return mutate('ai/exercise-catalog/unfavorite', input, exerciseCatalogResponseSchema);
}

export function getL1Guardrails(signal?: AbortSignal): Promise<L1GuardrailsResponse> {
  return request('ai/guardrails', l1GuardrailsResponseSchema, signal);
}

export function publishL1Guardrail(input: PublishL1GuardrailInput): Promise<L1GuardrailsResponse> {
  return mutate('ai/guardrails', input, l1GuardrailsResponseSchema);
}

export function rollbackL1Guardrail(
  input: RollbackL1GuardrailInput,
): Promise<L1GuardrailsResponse> {
  return mutate('ai/guardrails/rollback', input, l1GuardrailsResponseSchema);
}

export function retireL1Guardrail(input: RetireL1GuardrailInput): Promise<L1GuardrailsResponse> {
  return mutate('ai/guardrails/retire', input, l1GuardrailsResponseSchema);
}

export function getKnowledgeDocuments(
  signal?: AbortSignal,
): Promise<KnowledgeDocumentsViewResponse> {
  return request('ai/knowledge', knowledgeDocumentsViewResponseSchema, signal);
}

export function getKnowledgeDocumentContent(
  id: string,
  signal?: AbortSignal,
): Promise<KnowledgeDocumentContentResponse> {
  return request(
    `ai/knowledge/${encodeURIComponent(id)}/content`,
    knowledgeDocumentContentResponseSchema,
    signal,
  );
}

export function uploadKnowledgeArticle(file: File): Promise<KnowledgeDocumentsViewResponse> {
  const form = new FormData();
  form.set('file', file, file.name);
  return mutate('ai/knowledge/upload', form, knowledgeDocumentsViewResponseSchema, {
    forbidden: 'Seu papel não pode enviar artigos.',
    fallback: 'Não foi possível enviar este artigo.',
    contract: 'A resposta ao enviar o artigo veio fora do contrato esperado.',
  });
}

const RESEARCH_MESSAGES = {
  forbidden: 'Seu papel não pode alterar a pesquisa de evidências.',
  fallback: 'Não foi possível concluir esta ação da pesquisa.',
  contract: 'A pesquisa de evidências respondeu fora do contrato esperado.',
};

export function getKnowledgeResearch(signal?: AbortSignal): Promise<KnowledgeResearchResponse> {
  return request('ai/knowledge/research', knowledgeResearchResponseSchema, signal);
}

export function requestKnowledgeResearch(
  input: ResearchKnowledgeTopicInput,
): Promise<KnowledgeResearchResponse> {
  return mutate(
    'ai/knowledge/research/topic',
    input,
    knowledgeResearchResponseSchema,
    RESEARCH_MESSAGES,
  );
}

export function reviewKnowledgeSuggestion(
  input: ReviewKnowledgeSuggestionInput,
): Promise<KnowledgeResearchResponse> {
  return mutate(
    'ai/knowledge/research/review',
    input,
    knowledgeResearchResponseSchema,
    RESEARCH_MESSAGES,
  );
}

export function getTacoCatalog(signal?: AbortSignal): Promise<TacoCatalogResponse> {
  return request('ai/taco', tacoCatalogResponseSchema, signal);
}

export function getTacoFoods(signal?: AbortSignal): Promise<TacoFoodsResponse> {
  return request('ai/taco/foods', tacoFoodsResponseSchema, signal);
}

export function importTacoCsv(input: ImportTacoInput): Promise<TacoCatalogResponse> {
  return mutate('ai/taco/import', input, tacoCatalogResponseSchema, {
    forbidden: 'Seu papel não pode importar a TACO.',
    fallback: 'Não foi possível importar a TACO.',
    contract: 'A resposta da importação veio fora do contrato esperado.',
  });
}

const FOOD_MESSAGES = {
  forbidden: 'Seu papel não pode alterar a base de alimentos.',
  fallback: 'Não foi possível salvar o alimento.',
  contract: 'A base de alimentos respondeu fora do contrato esperado.',
};

export function createTacoFood(input: TacoFoodInput): Promise<TacoFoodsResponse> {
  return mutate('ai/taco/foods', input, tacoFoodsResponseSchema, FOOD_MESSAGES);
}

export function deleteTacoFood(id: string): Promise<TacoFoodsResponse> {
  return mutate(`ai/taco/foods/${id}/retire`, {}, tacoFoodsResponseSchema, {
    ...FOOD_MESSAGES,
    fallback: 'Não foi possível excluir o alimento.',
  });
}

export async function updateTacoFood(id: string, input: TacoFoodInput): Promise<TacoFoodsResponse> {
  const response = await fetch(`/api/dashboard/control/ai/taco/foods/${id}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? FOOD_MESSAGES.forbidden
          : FOOD_MESSAGES.fallback;
    throw new ControlCenterApiError(response.status, message);
  }
  const parsed = tacoFoodsResponseSchema.safeParse(value);
  if (!parsed.success) throw new ControlCenterApiError(502, FOOD_MESSAGES.contract);
  return parsed.data;
}

export function deleteKnowledgeDocument(id: string): Promise<KnowledgeDocumentsViewResponse> {
  return mutate(
    `ai/knowledge/${encodeURIComponent(id)}/delete`,
    {},
    knowledgeDocumentsViewResponseSchema,
    {
      forbidden: 'Seu papel não pode excluir artigos.',
      fallback: 'Não foi possível excluir este artigo.',
      contract: 'A resposta ao excluir o artigo veio fora do contrato esperado.',
    },
  );
}

export function reviewKnowledgeDocument(
  input: ReviewKnowledgeDocumentInput,
): Promise<KnowledgeDocumentsViewResponse> {
  return mutate('ai/knowledge/review', input, knowledgeDocumentsViewResponseSchema);
}

export function retryKnowledgeDocument(id: string): Promise<KnowledgeDocumentsViewResponse> {
  return mutate(
    `ai/knowledge/${encodeURIComponent(id)}/retry`,
    {},
    knowledgeDocumentsViewResponseSchema,
  );
}

export function archiveKnowledgeDocument(
  id: string,
  note: string,
): Promise<KnowledgeDocumentsViewResponse> {
  return mutate(
    `ai/knowledge/${encodeURIComponent(id)}/archive`,
    { note },
    knowledgeDocumentsViewResponseSchema,
  );
}

export function getPartnerDistribution(signal?: AbortSignal): Promise<PartnerDistributionResponse> {
  return request('partners', partnerDistributionResponseSchema, signal);
}

export function getIntegration(signal?: AbortSignal): Promise<ControlCenterIntegrationResponse> {
  return request('integration', controlCenterIntegrationResponseSchema, signal);
}

export function createWhatsappInstance(
  input: CreateWhatsappInstanceInput,
): Promise<ControlCenterIntegrationResponse> {
  return mutate('integration/whatsapp/instance', input, controlCenterIntegrationResponseSchema);
}

export function getSystemScripts(signal?: AbortSignal): Promise<ControlCenterScriptsResponse> {
  return request('scripts', controlCenterScriptsResponseSchema, signal);
}

export function runSystemScript(
  id: string,
  userIds?: readonly string[],
): Promise<ControlCenterScriptRunResponse> {
  const body = userIds?.length ? { userIds: [...userIds] } : {};
  return mutate(`scripts/${id}/run`, body, controlCenterScriptRunResponseSchema, {
    forbidden: 'Seu papel não pode executar scripts do sistema.',
    fallback: 'Não foi possível executar o script.',
    contract: 'A execução devolveu dados fora do contrato esperado.',
  });
}

export function getExceptions(
  status?: 'OPEN' | 'IN_REVIEW' | 'RESOLVED',
  scope?: ExceptionScope,
  signal?: AbortSignal,
): Promise<ExceptionListItem[]> {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (scope) query.set('scope', scope);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return request(`exceptions${suffix}`, exceptionListResponseSchema, signal);
}

export function getExceptionsSummary(signal?: AbortSignal): Promise<ExceptionsSummary> {
  return request('exceptions/summary', exceptionsSummarySchema, signal);
}

export function markNotificationsRead(): Promise<ExceptionsSummary> {
  return mutate('exceptions/notifications/read', {}, exceptionsSummarySchema, {
    forbidden: 'Seu papel não pode marcar as notificações.',
    fallback: 'Não foi possível marcar as notificações como lidas.',
    contract: 'O resumo das notificações veio fora do contrato esperado.',
  });
}

export function getException(id: string, signal?: AbortSignal): Promise<ExceptionDetail> {
  return request(`exceptions/${id}`, exceptionDetailSchema, signal);
}

export function getExceptionDecisions(
  id: string,
  signal?: AbortSignal,
): Promise<ExceptionDecision[]> {
  return request(`exceptions/${id}/decisions`, exceptionDecisionsResponseSchema, signal);
}

export function getExceptionAnamnesis(
  id: string,
  signal?: AbortSignal,
): Promise<AnamnesisAnswersView> {
  return request(`exceptions/${id}/anamnesis`, anamnesisAnswersViewSchema, signal);
}

export function getSwapOptions(id: string, signal?: AbortSignal): Promise<SwapOptions> {
  return request(`exceptions/${id}/swap-options`, swapOptionsResponseSchema, signal);
}

export function substituteExercise(id: string, toExerciseId: string) {
  return mutate(
    `exceptions/${id}/substitute`,
    { toExerciseId },
    exceptionActionResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function getExceptionExamFile(id: string, signal?: AbortSignal) {
  return request(`exceptions/${id}/exam-file`, exceptionExamFileSchema, signal);
}

const EXCEPTION_MESSAGES = {
  forbidden: 'Este caso é de outro domínio profissional.',
  fallback: 'Não foi possível concluir a ação neste caso.',
  contract: 'A resposta veio fora do contrato esperado.',
};

export function claimException(id: string) {
  return mutate(`exceptions/${id}/claim`, {}, exceptionActionResponseSchema, EXCEPTION_MESSAGES);
}

export function approveException(id: string, note?: string) {
  return mutate(
    `exceptions/${id}/approve`,
    note ? { note } : {},
    exceptionActionResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function rejectException(id: string, note: string) {
  return mutate(
    `exceptions/${id}/reject`,
    { note },
    exceptionActionResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function resolveException(id: string, note: string) {
  return mutate(
    `exceptions/${id}/resolve`,
    { note },
    exceptionActionResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function getExceptionProtocol(id: string, signal?: AbortSignal): Promise<ProtocolReview> {
  return request(`exceptions/${id}/protocol`, protocolReviewSchema, signal);
}

export function requestProtocolAdjustment(id: string, instruction: string) {
  return mutate(
    `exceptions/${id}/request-adjustment`,
    { instruction },
    protocolAdjustmentResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function regenerateProtocol(id: string) {
  return mutate(
    `exceptions/${id}/regenerate`,
    {},
    protocolRegenerationResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function startManualProtocol(studentId: string, input: ManualProtocolRequest) {
  return mutate(
    `protocols/${studentId}/manual`,
    input,
    manualProtocolResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export function requestModalityProtocol(studentId: string, input: ModalityProtocolRequest) {
  return mutate(
    `protocols/${studentId}/modalities`,
    input,
    modalityProtocolResponseSchema,
    EXCEPTION_MESSAGES,
  );
}

export interface ProtocolEditIssue {
  path: readonly (string | number)[];
  message: string;
}

export class ProtocolEditError extends ControlCenterApiError {
  constructor(
    status: number,
    message: string,
    readonly issues: readonly string[],
    readonly details: readonly ProtocolEditIssue[] = issues.map((text) => ({
      path: [],
      message: text,
    })),
  ) {
    super(status, message);
  }
}

function protocolEditIssuesOf(value: unknown): ProtocolEditIssue[] {
  if (!isRecord(value) || !Array.isArray(value.issues)) return [];
  return value.issues.flatMap((issue) =>
    isRecord(issue) && typeof issue.message === 'string'
      ? [
          {
            path: Array.isArray(issue.path)
              ? issue.path.filter(
                  (part): part is string | number =>
                    typeof part === 'string' || typeof part === 'number',
                )
              : typeof issue.path === 'string'
                ? issue.path.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
                : [],
            message: issue.message,
          },
        ]
      : [],
  );
}

export async function saveExceptionProtocol(
  id: string,
  input: EditProtocolRequest,
): Promise<ProtocolReview> {
  const response = await fetch(`/api/dashboard/control/exceptions/${id}/protocol`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const details = protocolEditIssuesOf(value);
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? EXCEPTION_MESSAGES.forbidden
          : 'Não foi possível salvar o protocolo.';
    throw new ProtocolEditError(
      response.status,
      message,
      details.map((issue) => issue.message),
      details,
    );
  }
  const parsed = protocolReviewSchema.safeParse(value);
  if (!parsed.success) throw new ControlCenterApiError(502, EXCEPTION_MESSAGES.contract);
  return parsed.data;
}

export function getAgents(signal?: AbortSignal): Promise<AgentsOverview> {
  return request('agents', agentsOverviewSchema, signal);
}

export function getAgentCosts(days: number, signal?: AbortSignal): Promise<AgentCosts> {
  return request(`agents/costs?days=${days}`, agentCostsSchema, signal);
}

const PROFILE_MESSAGES = {
  forbidden: 'Só contas ADMIN editam as fichas dos agentes.',
  fallback: 'Não foi possível concluir a ação na ficha.',
  contract: 'A resposta veio fora do contrato esperado.',
};

export async function getAgentProfiles(signal?: AbortSignal) {
  return (await request('agents/profiles', agentProfilesOverviewSchema, signal)).data;
}

export async function openAgentProfileDraft(agent: AgentProfileKey) {
  return (
    await mutate(
      `agents/profiles/${agent}/drafts`,
      {},
      agentProfileResponseSchema,
      PROFILE_MESSAGES,
    )
  ).data;
}

export async function updateAgentProfile(id: string, input: AgentProfileUpdate) {
  return (
    await mutate(
      `agents/profiles/documents/${id}/update`,
      input,
      agentProfileResponseSchema,
      PROFILE_MESSAGES,
    )
  ).data;
}

export async function testAgentProfile(id: string) {
  return (
    await mutate(
      `agents/profiles/documents/${id}/test`,
      {},
      agentProfileTestResponseSchema,
      PROFILE_MESSAGES,
    )
  ).data;
}

export async function publishAgentProfile(id: string) {
  return (
    await mutate(
      `agents/profiles/documents/${id}/publish`,
      {},
      agentProfileResponseSchema,
      PROFILE_MESSAGES,
    )
  ).data;
}

export function discardAgentProfile(id: string) {
  return mutate(
    `agents/profiles/documents/${id}/discard`,
    {},
    { parse: (value: unknown) => value },
    PROFILE_MESSAGES,
  );
}

export async function saveTierRoutes(
  tier: ModelTierName,
  input: SaveTierRoutesRequest,
): Promise<AgentsOverview['tiers']> {
  const response = await fetch(`/api/dashboard/control/agents/tiers/${tier}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? 'Seu papel não pode trocar o modelo de um nível.'
          : 'Não foi possível salvar as rotas.';
    throw new ControlCenterApiError(response.status, message);
  }
  const parsed = agentsOverviewSchema.shape.tiers.safeParse(value);
  if (!parsed.success)
    throw new ControlCenterApiError(502, 'A resposta veio fora do contrato esperado.');
  return parsed.data;
}

export function getActiveProtocol(
  studentId: string,
  kind: 'TRAINING' | 'NUTRITION',
  signal?: AbortSignal,
): Promise<ProtocolReview> {
  return request(`protocols/${studentId}/${kind}`, protocolReviewSchema, signal);
}

export async function amendActiveProtocol(
  studentId: string,
  input: EditProtocolRequest,
): Promise<void> {
  const response = await fetch(`/api/dashboard/control/protocols/${studentId}/${input.kind}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const value = (await response.json().catch(() => null)) as unknown;
  if (response.ok) return;
  const details = protocolEditIssuesOf(value);
  const message =
    isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
      ? value.message
      : response.status === 403
        ? EXCEPTION_MESSAGES.forbidden
        : 'Não foi possível salvar a emenda do protocolo.';
  throw new ProtocolEditError(
    response.status,
    message,
    details.map((issue) => issue.message),
    details,
  );
}

export function getStudentRaces(studentId: string, signal?: AbortSignal): Promise<RaceView[]> {
  return request(`races/students/${encodeURIComponent(studentId)}`, raceViewSchema.array(), signal);
}

export interface RaceFuelingCaseView {
  protocol: FuelingProtocolView;
  race: RaceDetails | null;
  assessment: RaceAssessment | null;
  trials: FuelingTrialView[];
}

const raceFuelingCaseSchema: Parser<RaceFuelingCaseView> = {
  parse(value) {
    if (!isRecord(value) || !Array.isArray(value.trials)) {
      throw new Error('Resposta do protocolo de prova inválida.');
    }
    return {
      protocol: fuelingProtocolViewSchema.parse(value.protocol),
      race: value.race == null ? null : raceDetailsSchema.parse(value.race),
      assessment: value.assessment == null ? null : raceAssessmentSchema.parse(value.assessment),
      trials: value.trials.map((trial) => fuelingTrialViewSchema.parse(trial)),
    };
  },
};

export function getRaceFuelingByCase(
  caseId: string,
  signal?: AbortSignal,
): Promise<RaceFuelingCaseView> {
  return request(
    `races/fueling/by-case/${encodeURIComponent(caseId)}`,
    raceFuelingCaseSchema,
    signal,
  );
}

const RACE_FUELING_MESSAGES = {
  forbidden: 'Só o nutricionista (CRN) revisa o protocolo de prova.',
  fallback: 'Não foi possível concluir a ação no protocolo de prova.',
  contract: 'A resposta veio fora do contrato esperado.',
};

export async function saveRaceFueling(
  protocolId: string,
  protocol: FuelingProtocol,
): Promise<FuelingProtocolView> {
  const response = await fetch(
    `/api/dashboard/control/races/fueling/${encodeURIComponent(protocolId)}`,
    {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ protocol }),
    },
  );
  const value = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const message =
      isRecord(value) && typeof value.message === 'string' && looksPortuguese(value.message)
        ? value.message
        : response.status === 403
          ? RACE_FUELING_MESSAGES.forbidden
          : 'Não foi possível salvar o protocolo de prova.';
    throw new ControlCenterApiError(response.status, message);
  }
  const parsed = fuelingProtocolViewSchema.safeParse(value);
  if (!parsed.success) throw new ControlCenterApiError(502, RACE_FUELING_MESSAGES.contract);
  return parsed.data;
}

export function regenerateRaceFueling(
  protocolId: string,
  instruction: string,
): Promise<{ status: 'QUEUED' }> {
  return mutate(
    `races/fueling/${encodeURIComponent(protocolId)}/regenerate`,
    { instruction },
    {
      parse(value: unknown) {
        if (isRecord(value) && value.status === 'QUEUED') return { status: 'QUEUED' as const };
        throw new Error('Resposta inválida.');
      },
    },
    RACE_FUELING_MESSAGES,
  );
}

export function getStudentEvolution(id: string, signal?: AbortSignal): Promise<StudentEvolution> {
  return request(`students/${encodeURIComponent(id)}/evolution`, studentEvolutionSchema, signal);
}
