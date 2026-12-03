import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ControlCenterCapability as Capability,
  cicdDispatchInputSchema,
  DISPATCHABLE_WORKFLOWS,
  type CicdResponse,
} from '@movivo/shared';

import { AppConfigService } from '../../../core/config';
import { TenantDatabase } from '../../../core/database/tenant-database.service';
import { strictSafeParse } from '../../../core/validation/strict-input';
import { capabilitiesForRole } from '../../auth/capabilities';
import type { AuthenticatedUser } from '../../auth/jwt.strategy';
import { AuditService } from '../audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const API = 'https://api.github.com';

interface GithubRun {
  id: number;
  name?: string;
  display_title?: string;
  path?: string;
  head_branch?: string | null;
  head_sha: string;
  event: string;
  actor?: { login?: string } | null;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string | null;
  updated_at: string;
  html_url: string;
}

@Injectable()
export class CicdService {
  constructor(
    private readonly config: AppConfigService,
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
  ) {}

  private revision(): string {
    const value = process.env.MOVIVO_REVISION;
    return value && value !== 'unknown' ? value : 'local';
  }

  async overview(actor: AuthenticatedUser): Promise<CicdResponse> {
    const github = this.config.github;
    const canDeploy = capabilitiesForRole(actor.role).includes(Capability.SYSTEM_DEPLOY);
    const base = {
      configured: Boolean(github),
      repository: github?.repository ?? this.config.managedValue('GITHUB_REPOSITORY') ?? null,
      runningRevision: this.revision(),
      canDeploy,
    };
    if (!github) {
      return this.envelope({
        ...base,
        problem: 'Cadastre o token e o repositório em Integrações & Chaves → CI/CD (GitHub).',
        runs: [],
        workflows: [],
      });
    }
    try {
      const [runs, workflows] = await Promise.all([
        this.request<{ workflow_runs: GithubRun[] }>('GET', '/actions/runs?per_page=30'),
        this.request<{
          workflows: Array<{ id: number; name: string; path: string; state: string }>;
        }>('GET', '/actions/workflows?per_page=50'),
      ]);
      return this.envelope({
        ...base,
        problem: null,
        runs: runs.workflow_runs.map((run) => ({
          id: run.id,
          workflow: run.name ?? 'Workflow',
          workflowFile: (run.path ?? '').split('/').pop() ?? '',
          title: (run.display_title ?? '').slice(0, 200),
          branch: run.head_branch ?? null,
          sha: run.head_sha,
          event: run.event,
          actor: run.actor?.login ?? null,
          status: run.status,
          conclusion: run.conclusion,
          createdAt: run.created_at,
          startedAt: run.run_started_at ?? null,
          updatedAt: run.updated_at,
          url: run.html_url,
        })),
        workflows: workflows.workflows
          .filter((workflow) => workflow.state === 'active')
          .map((workflow) => {
            const file = workflow.path.split('/').pop() ?? '';
            return {
              id: workflow.id,
              name: workflow.name,
              file,
              dispatchable: (DISPATCHABLE_WORKFLOWS as readonly string[]).includes(file),
            };
          }),
      });
    } catch (error) {
      return this.envelope({
        ...base,
        problem: error instanceof Error ? error.message : 'Não foi possível ler o GitHub.',
        runs: [],
        workflows: [],
      });
    }
  }

  async rerun(actor: AuthenticatedUser, runId: number, failedOnly: boolean) {
    await this.request(
      'POST',
      `/actions/runs/${runId}/${failedOnly ? 'rerun-failed-jobs' : 'rerun'}`,
    );
    await this.log(actor, 'system.cicd.rerun', { runId, failedOnly });
    return this.envelope({ message: 'Execução enviada de novo para o GitHub Actions.' });
  }

  async cancel(actor: AuthenticatedUser, runId: number) {
    await this.request('POST', `/actions/runs/${runId}/cancel`);
    await this.log(actor, 'system.cicd.cancel', { runId });
    return this.envelope({ message: 'Cancelamento pedido ao GitHub Actions.' });
  }

  async dispatch(actor: AuthenticatedUser, body: unknown) {
    const parsed = strictSafeParse(cicdDispatchInputSchema, body);
    if (!parsed.success) throw new BadRequestException('Workflow não permitido pelo painel.');
    await this.request('POST', `/actions/workflows/${parsed.data.workflow}/dispatches`, {
      ref: parsed.data.ref,
    });
    await this.log(actor, 'system.cicd.dispatch', parsed.data);
    return this.envelope({
      message: `Deploy disparado a partir de ${parsed.data.ref}. Acompanhe na lista em alguns segundos.`,
    });
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const github = this.config.github;
    if (!github) throw new ServiceUnavailableException('GitHub não configurado.');
    let response: Response;
    try {
      response = await fetch(`${API}/repos/${github.repository}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${github.token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'movivo-control-center',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new BadGatewayException('O GitHub não respondeu (rede ou tempo esgotado).');
    }
    if (response.status === 401 || response.status === 403) {
      throw new BadGatewayException(
        'O GitHub recusou o token (inválido ou sem permissão de Actions).',
      );
    }
    if (response.status === 404) {
      throw new BadGatewayException(
        'Repositório ou execução não encontrado: confira o repositório.',
      );
    }
    if (!response.ok) throw new BadGatewayException(`O GitHub respondeu ${response.status}.`);
    if (response.status === 204 || response.status === 201 || response.status === 202) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  private log(actor: AuthenticatedUser, action: string, changes: Record<string, unknown>) {
    return this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action,
        entityType: 'system',
        entityId: actor.userId,
        changes,
      }),
    );
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
