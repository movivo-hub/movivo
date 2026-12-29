import { describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../config';
import {
  type DataClass,
  type GatewayRequest,
  type MessagePart,
  type ModelVendor,
  type ModelVendorClient,
  type TierRoute,
  TierUnavailableError,
  type VendorRequest,
  type VendorResult,
  VendorError,
} from './ai.types';
import { ModelGateway, type ModelRunRecord, type ModelRunRecorder } from './model-gateway';
import type { ModelTierConfig } from './model-tier-config';

class FakeVendor implements ModelVendorClient {
  readonly calls: VendorRequest[] = [];
  constructor(
    readonly vendor: ModelVendor,
    private readonly behavior: (call: number) => VendorResult | Error,
    private readonly opts: { health?: boolean; key?: boolean } = {},
  ) {}
  hasCredentials() {
    return this.opts.key ?? true;
  }
  canProcess(dataClass: DataClass) {
    return dataClass === 'NON_HEALTH' || (this.opts.health ?? true);
  }
  async complete(request: VendorRequest): Promise<VendorResult> {
    this.calls.push(request);
    const outcome = this.behavior(this.calls.length);
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }
}

const ok = (text: string): VendorResult => ({
  text,
  usage: { tokensInput: 100, tokensCached: 0, tokensOutput: 50 },
});

const route = (vendor: ModelVendor, model: string, vision = false): TierRoute => ({
  vendor,
  model,
  maxOutputTokens: 1_000,
  timeoutMs: 1_000,
  temperature: 0.2,
  vision,
});

function setup(vendors: FakeVendor[], routes: TierRoute[]) {
  const runs: ModelRunRecord[] = [];
  const recorder = {
    record: vi.fn(async (run: ModelRunRecord) => {
      runs.push(run);
      return `run-${runs.length}`;
    }),
  } as unknown as ModelRunRecorder;
  const tiers = { routesFor: vi.fn(async () => routes) } as unknown as ModelTierConfig;
  const config = { llm: { usdBrlRate: 5 } } as unknown as AppConfigService;
  const logger = { setContext: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const gateway = new ModelGateway(vendors, tiers, recorder, config, logger as never);
  return { gateway, runs, recorder, logger };
}

const request: GatewayRequest = {
  tier: 'STANDARD',
  taskId: 'teste.tarefa',
  promptVersion: 'abc123',
  userId: '11111111-1111-4111-8111-111111111111',
  system: 'Você é um especialista.',
  messages: [
    {
      role: 'user',
      content:
        'Meu telefone é +5511988887777 e o e-mail maria@example.com. Lesão no ombro direito desde 17/12/2026.',
    },
  ],
  json: true,
};

describe('ModelGateway', () => {
  it('usa a primeira rota saudável e registra custo, tokens e versão do prompt', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => ok('{"ok":true}'));
    const { gateway, runs } = setup([deepseek], [route('DEEPSEEK', 'deepseek-v4-pro')]);
    const result = await gateway.complete(request);
    expect(result).toMatchObject({ text: '{"ok":true}', vendor: 'DEEPSEEK', modelRunId: 'run-1' });
    expect(runs[0]).toMatchObject({
      status: 'COMPLETED',
      taskId: 'teste.tarefa',
      promptVersion: 'abc123',
      tokensInput: 100,
      tokensOutput: 50,
    });
    expect(runs[0]?.costBrl).toBeGreaterThan(0);
  });

  it('o esforço de raciocínio da rota chega ao fornecedor, e sem esforço nada é enviado', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => ok('{}'));
    const { gateway } = setup([deepseek], []);
    const plain = route('DEEPSEEK', 'm');
    await gateway.complete({
      ...request,
      routeOverride: { ...plain, reasoningEffort: 'high' },
    });
    await gateway.complete({ ...request, routeOverride: plain });
    expect(deepseek.calls[0]?.reasoningEffort).toBe('high');
    expect(deepseek.calls[1]).not.toHaveProperty('reasoningEffort');
  });

  it('resposta cortada chega marcada a quem pediu', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', (call) => ({
      ...ok('meio'),
      ...(call === 1 ? { truncated: true } : {}),
    }));
    const { gateway } = setup([deepseek], [route('DEEPSEEK', 'm')]);
    expect(await gateway.complete(request)).toMatchObject({ text: 'meio', truncated: true });
    expect(await gateway.complete(request)).not.toHaveProperty('truncated');
  });

  it('tira contato da mensagem antes de sair, preserva lesão e data e não guarda o conteúdo no registro', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => ok('{}'));
    const { gateway, runs } = setup([deepseek], [route('DEEPSEEK', 'm')]);
    await gateway.complete(request);
    const sent = JSON.stringify(deepseek.calls[0]?.messages);
    expect(sent).not.toContain('988887777');
    expect(sent).not.toContain('maria@example.com');
    expect(sent).toContain('Lesão no ombro direito desde 17/12/2026.');
    expect(JSON.stringify(runs[0]?.inputSnapshot)).not.toContain('Lesão');
  });

  it('em mensagem com partes, tira o contato do texto e mantém a marca de cache', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => ok('{}'));
    const { gateway } = setup([deepseek], [route('DEEPSEEK', 'm')]);
    await gateway.complete({
      ...request,
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: 'ficha de maria@example.com', cache: true }],
        },
      ],
    });
    const [part] = deepseek.calls[0]?.messages[0]?.content as MessagePart[];
    expect(part).toMatchObject({ type: 'text', cache: true });
    expect(JSON.stringify(part)).not.toContain('maria@example.com');
  });

  it('faz failover em limite de taxa e registra qual rota respondeu', async () => {
    const deepseek = new FakeVendor(
      'DEEPSEEK',
      () => new VendorError('RATE_LIMIT', 'DEEPSEEK', '429'),
    );
    const openai = new FakeVendor('OPENAI', () => ok('{}'));
    const { gateway, runs } = setup(
      [deepseek, openai],
      [route('DEEPSEEK', 'a'), route('OPENAI', 'b')],
    );
    const result = await gateway.complete(request);
    expect(result.vendor).toBe('OPENAI');
    expect(runs.at(-1)).toMatchObject({
      status: 'COMPLETED',
      attempt: 2,
      inputSnapshot: { failover: 'DEEPSEEK:VENDOR_RATE_LIMIT:a' },
    });
  });

  it('sem recusa no caminho, o registro não fala de troca de fornecedor', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => ok('{}'));
    const { gateway, runs } = setup([deepseek], [route('DEEPSEEK', 'm')]);
    await gateway.complete(request);
    expect(runs.at(-1)?.inputSnapshot).not.toHaveProperty('failover');
  });

  it('se todos recusam, a falha diz quem recusou e por quê', async () => {
    const deepseek = new FakeVendor('DEEPSEEK', () => new VendorError('AUTH', 'DEEPSEEK', '402'));
    const openai = new FakeVendor('OPENAI', () => new VendorError('SERVER', 'OPENAI', '503'));
    const { gateway, runs } = setup(
      [deepseek, openai],
      [route('DEEPSEEK', 'a'), route('OPENAI', 'b')],
    );
    await expect(gateway.complete(request)).rejects.toBeInstanceOf(TierUnavailableError);
    expect(runs.at(-1)).toMatchObject({
      status: 'FAILED',
      vendor: null,
      inputSnapshot: { failover: 'DEEPSEEK:VENDOR_AUTH:a,OPENAI:VENDOR_SERVER:b' },
    });
  });

  it('nunca envia dado de saúde a fornecedor sem diligência aprovada', async () => {
    const blocked = new FakeVendor('DEEPSEEK', () => ok('{}'), { health: false });
    const approved = new FakeVendor('ANTHROPIC', () => ok('{}'));
    const { gateway } = setup(
      [blocked, approved],
      [route('DEEPSEEK', 'a'), route('ANTHROPIC', 'b')],
    );
    const result = await gateway.complete(request);
    expect(blocked.calls).toHaveLength(0);
    expect(result.vendor).toBe('ANTHROPIC');
  });

  it('pedido com imagem só vai para modelo com visão', async () => {
    const textOnly = new FakeVendor('DEEPSEEK', () => ok('{}'));
    const vision = new FakeVendor('OPENAI', () => ok('{}'));
    const { gateway } = setup(
      [textOnly, vision],
      [route('DEEPSEEK', 'a'), route('OPENAI', 'b', true)],
    );
    await gateway.complete({
      ...request,
      tier: 'VISION',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'O que tem no prato?' },
            { type: 'image', mediaType: 'image/jpeg', base64: 'AAAA' },
          ],
        },
      ],
    });
    expect(textOnly.calls).toHaveLength(0);
    expect(vision.calls).toHaveLength(1);
  });

  it('erro do chamador (4xx) aborta sem failover', async () => {
    const first = new FakeVendor('DEEPSEEK', () => new VendorError('CLIENT', 'DEEPSEEK', '400'));
    const second = new FakeVendor('OPENAI', () => ok('{}'));
    const { gateway, runs } = setup(
      [first, second],
      [route('DEEPSEEK', 'a'), route('OPENAI', 'b')],
    );
    await expect(gateway.complete(request)).rejects.toBeInstanceOf(VendorError);
    expect(second.calls).toHaveLength(0);
    expect(runs.at(-1)).toMatchObject({ status: 'FAILED', errorCode: 'VENDOR_CLIENT' });
  });

  it('com ferramentas, o 4xx de um fornecedor passa para o próximo', async () => {
    const first = new FakeVendor('DEEPSEEK', () => new VendorError('CLIENT', 'DEEPSEEK', '400'));
    const second = new FakeVendor('OPENAI', () => ok('oi'));
    Object.assign(first, { supportsTools: () => true });
    Object.assign(second, { supportsTools: () => true });
    const { gateway } = setup([first, second], [route('DEEPSEEK', 'a'), route('OPENAI', 'b')]);
    const tools = [{ name: 'x', description: 'x', parameters: {} }];
    expect((await gateway.complete({ ...request, tools })).vendor).toBe('OPENAI');
  });

  it('chamadas da mesma execução ficam ligadas no registro', async () => {
    const { gateway, runs } = setup(
      [new FakeVendor('DEEPSEEK', () => ok('{}'))],
      [route('DEEPSEEK', 'a')],
    );
    await gateway.complete({ ...request, executionId: 'e1' });
    expect(runs[0]?.inputSnapshot).toMatchObject({ loopId: 'e1' });
  });

  it('a falha registra quanto o aluno esperou', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValueOnce(1_000);
    const { gateway, runs } = setup([], [route('DEEPSEEK', 'a')]);
    now.mockReturnValue(6_000);
    await expect(gateway.complete(request)).rejects.toThrow();
    now.mockRestore();
    expect(runs[0]).toMatchObject({ status: 'FAILED', latencyMs: 5_000 });
  });

  it('registro que falha não descarta a resposta paga nem chama outro fornecedor', async () => {
    const first = new FakeVendor('DEEPSEEK', () => ok('pronto'));
    const second = new FakeVendor('OPENAI', () => ok('de novo'));
    const { gateway, recorder, logger } = setup(
      [first, second],
      [route('DEEPSEEK', 'deepseek-v4-pro'), route('OPENAI', 'gpt-6.1-sol')],
    );
    vi.mocked(recorder.record).mockRejectedValue(new Error('coluna curta'));

    await expect(gateway.complete(request)).resolves.toMatchObject({
      text: 'pronto',
      vendor: 'DEEPSEEK',
      modelRunId: null,
    });
    expect(second.calls).toHaveLength(0);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it('erro de rede tem um retry na mesma rota antes do failover', async () => {
    const flaky = new FakeVendor('DEEPSEEK', (call) =>
      call === 1 ? new VendorError('TRANSIENT', 'DEEPSEEK', 'rede') : ok('{}'),
    );
    const { gateway } = setup([flaky], [route('DEEPSEEK', 'a')]);
    const result = await gateway.complete(request);
    expect(result.vendor).toBe('DEEPSEEK');
    expect(flaky.calls).toHaveLength(2);
  });

  it('sem rota elegível, falha com TierUnavailableError e registra a falha', async () => {
    const noKey = new FakeVendor('DEEPSEEK', () => ok('{}'), { key: false });
    const { gateway, runs } = setup([noKey], [route('DEEPSEEK', 'a')]);
    await expect(gateway.complete(request)).rejects.toBeInstanceOf(TierUnavailableError);
    expect(runs.at(-1)).toMatchObject({ status: 'FAILED' });
  });
});

describe('rotas dedicadas (assistente de ideias)', () => {
  it('ignoram o tier e passam para a reserva quando a principal está sobrecarregada', async () => {
    const gemini = new FakeVendor('GEMINI', (call) =>
      call === 1 ? new VendorError('SERVER', 'GEMINI', '503') : ok('{"reply":"oi"}'),
    );
    const { gateway, runs } = setup([gemini], [route('DEEPSEEK', 'pago')]);
    const result = await gateway.complete({
      ...request,
      dataClass: 'NON_HEALTH',
      routeOverrides: [
        route('GEMINI', 'gemini-3.8-flash'),
        route('GEMINI', 'gemini-3.5-flash-lite'),
      ],
    });
    expect(result.model).toBe('gemini-3.5-flash-lite');
    expect(gemini.calls.map((call) => call.model)).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
    expect(runs.at(-1)).toMatchObject({ status: 'COMPLETED', vendor: 'GEMINI', attempt: 2 });
  });
});
