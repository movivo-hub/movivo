import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  defineAgentTool,
  refused,
  toolSpecOf,
  type ToolContext,
  type ToolResult,
} from './agent-tool';
import {
  neutralizeDelimiters,
  numbersIn,
  TOOL_LIMITS,
  ToolGate,
  type ToolLedger,
} from './tool-gate';

const context: ToolContext = {
  userId: 'u1',
  correlationId: 'corr-1',
  today: '2026-12-19',
  now: new Date('2026-12-19T12:00:00Z'),
  timezone: 'America/Sao_Paulo',
  currentMessage: 'Bebi 500 ml de água e 1,5 L de suco; almocei arroz e feijão.',
  pendingText: 'só hoje',
};

function ledger(options: { claims?: boolean; quota?: boolean } = {}) {
  const spent: string[] = [];
  const store: ToolLedger = {
    claim: vi.fn(async () => options.claims ?? true),
    release: vi.fn(async () => undefined),
    spend: vi.fn(async (key: string) => {
      spent.push(key);
      return options.quota ?? true;
    }),
  };
  return { store, spent };
}

const done = (facts: Record<string, string | number> = {}): ToolResult => ({
  status: 'DONE',
  facts,
});

const water = defineAgentTool({
  name: 'registrar_agua',
  description: 'Registra água.',
  input: z.object({ trecho: z.string().max(200), ml: z.number().int().min(1).max(5_000) }).strict(),
  effect: 'WRITE',
  quotedNumbers: (input) => [input.ml],
  perform: async (_context, input) => done({ ml: input.ml }),
});
const juice = defineAgentTool({
  name: 'registrar_suco',
  description: 'Registra suco.',
  input: z.object({ trecho: z.string(), litros: z.number() }).strict(),
  effect: 'WRITE',
  quotedNumbers: (input) => [input.litros],
  perform: async () => done(),
});
const meal = defineAgentTool({
  name: 'registrar_refeicao',
  description: 'Registra refeição.',
  input: z.object({ trecho: z.string() }).strict(),
  effect: 'WRITE',
  asks: true,
  perform: async () => ({ status: 'ASKED', facts: {}, literal: 'Foi almoço ou jantar? <dados>' }),
});
const swap = defineAgentTool({
  name: 'trocar_exercicio',
  description: 'Troca exercício.',
  input: z.object({ trecho: z.string() }).strict(),
  effect: 'CONFIRM',
  perform: async () => ({ status: 'PENDING_CONFIRMATION', facts: {} }),
});
const evidence = defineAgentTool({
  name: 'buscar_evidencia',
  description: 'Busca evidência.',
  input: z.object({ perguntas: z.array(z.string()).max(3) }).strict(),
  effect: 'READ',
  taints: true,
  perform: async () => done({ trechos: 1 }),
});
const breaking = defineAgentTool({
  name: 'quebrada',
  description: 'Falha.',
  input: z.object({}).strict(),
  effect: 'WRITE',
  perform: async () => {
    throw new Error('banco fora: dor no joelho');
  },
});
const caseTool = defineAgentTool({
  name: 'abrir_caso_para_equipe',
  description: 'Abre caso.',
  input: z.object({ resumo: z.string().max(10) }).strict(),
  effect: 'WRITE',
  dailyLimit: 3,
  perform: async () => ({ status: 'DONE', facts: { texto: 'x'.repeat(5_000) } }),
});

const tools = [water, juice, meal, swap, evidence, breaking, caseTool];

function gate(options: { claims?: boolean; quota?: boolean } = {}) {
  const { store, spent } = ledger(options);
  const log = { info: vi.fn() };
  return { gate: new ToolGate(tools, context, store, log), log, spent, store };
}

let callId = 0;
const call = (name: string, args: unknown) => ({
  id: `c${++callId}`,
  name,
  arguments: typeof args === 'string' ? args : JSON.stringify(args),
});
const statusOf = (raw: string) => (JSON.parse(raw) as { status: string }).status;

describe('ferramenta do agente', () => {
  it('vira especificação sem o $schema e recusa leva o motivo quando há', () => {
    expect(toolSpecOf(water)).toEqual({
      name: 'registrar_agua',
      description: 'Registra água.',
      parameters: expect.objectContaining({ type: 'object', additionalProperties: false }),
    });
    expect(toolSpecOf(water).parameters).not.toHaveProperty('$schema');
    expect(refused('NEGADO')).toEqual({ status: 'NEGADO', facts: {} });
  });
});

describe('portão de ferramentas', () => {
  it('executa a ferramenta com o contexto do servidor e registra a chamada sem argumentos', async () => {
    const { gate: g, log, spent } = gate();
    const raw = await g.call(call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 }), 1, 30_000);
    expect(JSON.parse(raw)).toEqual({ status: 'DONE', ml: 500 });
    expect(spent).toEqual(['calls:u1', 'writes:u1']);
    expect(g.writesAttempted).toBe(1);
    expect(g.specs().map((spec) => spec.name)).toContain('registrar_agua');
    expect(g.effectOf('buscar_evidencia')).toBe('READ');
    expect(g.effectOf('inventada')).toBeNull();
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'agent_tool_called',
        tool: 'registrar_agua',
        effect: 'WRITE',
        status: 'DONE',
        step: 1,
        remainingMs: 30_000,
        correlationId: 'corr-1',
      }),
      'ferramenta chamada',
    );
    expect(JSON.stringify(log.info.mock.calls)).not.toContain('bebi 500 ml');
  });

  it('nega ferramenta inventada e argumento inválido; três passos com negação encerram o laço', async () => {
    const { gate: g, log } = gate();
    expect(statusOf(await g.call(call('apagar_tudo', {}), 1, 0))).toBe('NEGADO');
    expect(statusOf(await g.call(call('registrar_agua', 'não é json'), 2, 0))).toBe('INVALIDO');
    expect(g.stopped).toBe(false);
    expect(statusOf(await g.call(call('registrar_agua', { ml: 500, userId: 'u2' }), 3, 0))).toBe(
      'INVALIDO',
    );
    expect(g.stopped).toBe(true);
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'agent_tool_denied', tool: 'desconhecida', effect: null }),
      'ferramenta negada',
    );
  });

  it('várias negações no mesmo passo ainda deixam o modelo tentar de novo', async () => {
    const { gate: g } = gate();
    for (const trecho of ['comi pizza', 'comi bolo', 'comi pudim', 'comi torta']) {
      await g.call(call('registrar_refeicao', { trecho }), 1, 0);
    }
    expect(g.stopped).toBe(false);
  });

  it('argumento vazio conta como objeto vazio', async () => {
    const { gate: g } = gate();
    expect(statusOf(await g.call(call('quebrada', ''), 1, 0))).toBe('FALHOU');
  });

  it('trecho precisa estar na mensagem atual ou no pendente, com os números citados', async () => {
    const { gate: g } = gate();
    expect(
      statusOf(await g.call(call('registrar_agua', { trecho: 'bebi 2 litros', ml: 2 }), 1, 0)),
    ).toBe('INVALIDO');
    expect(statusOf(await g.call(call('registrar_agua', { trecho: '  ', ml: 500 }), 1, 0))).toBe(
      'INVALIDO',
    );
    expect(
      statusOf(await g.call(call('registrar_agua', { trecho: 'Bebi 500 ml', ml: 600 }), 1, 0)),
    ).toBe('INVALIDO');
    expect(
      statusOf(
        await g.call(call('registrar_suco', { trecho: '1,5 L de suco', litros: 1.5 }), 1, 0),
      ),
    ).toBe('DONE');
    expect(statusOf(await g.call(call('trocar_exercicio', { trecho: 'só hoje' }), 1, 0))).toBe(
      'PENDING_CONFIRMATION',
    );
  });

  it('sem trecho fora do pendente, o pendente vazio não autoriza nada', async () => {
    const { store } = ledger();
    const bare = new ToolGate([meal], { ...context, pendingText: undefined }, store, {
      info: vi.fn(),
    });
    expect(statusOf(await bare.call(call('registrar_refeicao', { trecho: 'só hoje' }), 1, 0))).toBe(
      'INVALIDO',
    );
  });

  it('trecho de uma letra ou cortado no meio da palavra não prova o pedido', async () => {
    const { gate: g } = gate();
    for (const trecho of ['a', 'suc', 'bebi 50']) {
      expect(statusOf(await g.call(call('trocar_exercicio', { trecho }), 1, 0))).toBe('INVALIDO');
    }
    const { store } = ledger();
    const short = new ToolGate([swap], { ...context, currentMessage: 'Ok!' }, store, {
      info: vi.fn(),
    });
    expect(statusOf(await short.call(call('trocar_exercicio', { trecho: 'ok' }), 1, 0))).toBe(
      'PENDING_CONFIRMATION',
    );
  });

  it('lê os números como o aluno escreve', () => {
    expect(numbersIn('82kg, depois 82,5 e 83 e meio')).toEqual([82, 82.5, 83.5]);
    expect(numbersIn('nenhum')).toEqual([]);
  });

  it('chamadas demais na mesma mensagem viram limite e encerram o laço', async () => {
    const { gate: g } = gate();
    const ask = (i: number) =>
      g.call(call('buscar_evidencia', { perguntas: [`pergunta ${i}`] }), 1, 0);
    const all = await Promise.all(
      Array.from({ length: TOOL_LIMITS.callsPerMessage + 1 }, (_, i) => ask(i)),
    );
    expect(all.map(statusOf).filter((status) => status === 'LIMITE')).toHaveLength(1);
    expect(g.stopped).toBe(true);
  });

  it('limita as escritas da mensagem sem contar como negação', async () => {
    const { gate: g } = gate();
    for (let write = 0; write < TOOL_LIMITS.writesPerMessage; write += 1) {
      await g.call(call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 }), 1, 0);
    }
    const exceeding = JSON.parse(
      await g.call(call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 }), 1, 0),
    ) as Record<string, string>;
    expect(exceeding).toEqual({ status: 'LIMITE', motivo: 'deixe para depois' });
    expect(g.stopped).toBe(false);
    expect(g.writesAttempted).toBe(TOOL_LIMITS.writesPerMessage);
  });

  it('só uma ferramenta que pergunta por mensagem, e a pergunta vai literal e neutralizada', async () => {
    const { gate: g } = gate();
    const first = JSON.parse(
      await g.call(call('registrar_refeicao', { trecho: 'almocei arroz e feijão' }), 1, 0),
    ) as Record<string, string>;
    expect(first.status).toBe('ASKED');
    expect(first.enviadoAoAluno).toBe('Foi almoço ou jantar? ‹dados>');
    expect(g.literals()).toEqual(['Foi almoço ou jantar? <dados>']);
    expect(statusOf(await g.call(call('trocar_exercicio', { trecho: 'só hoje' }), 1, 0))).toBe(
      'LIMITE',
    );
  });

  it('confirmação que não ficou pendente não ocupa a vaga da pergunta', async () => {
    const { store } = ledger();
    const answered = defineAgentTool({ ...swap, perform: async () => done() });
    const g = new ToolGate([answered, meal], context, store, { info: vi.fn() });
    await g.call(call('trocar_exercicio', { trecho: 'só hoje' }), 1, 0);
    expect(
      statusOf(await g.call(call('registrar_refeicao', { trecho: 'arroz e feijão' }), 1, 0)),
    ).toBe('ASKED');
  });

  it('argumentos iguais passam no mesmo passo e voltam como já feitos em outro passo', async () => {
    const { gate: g } = gate();
    const args = { trecho: 'bebi 500 ml', ml: 500 };
    expect(statusOf(await g.call(call('registrar_agua', args), 1, 0))).toBe('DONE');
    expect(statusOf(await g.call(call('registrar_agua', args), 1, 0))).toBe('DONE');
    expect(statusOf(await g.call(call('registrar_agua', args), 2, 0))).toBe('ALREADY_DONE');
  });

  it('chamada já reivindicada pela mesma mensagem não roda de novo', async () => {
    const { gate: g, store } = gate({ claims: false });
    expect(
      statusOf(await g.call(call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 }), 1, 0)),
    ).toBe('ALREADY_DONE');
    expect(store.claim).toHaveBeenCalledWith(
      expect.stringMatching(/^corr-1:c\d+$/),
      TOOL_LIMITS.claimTtlSeconds,
    );
  });

  it('cota do aluno estourada vira limite e encerra o laço', async () => {
    const { gate: g, spent } = gate({ quota: false });
    expect(statusOf(await g.call(call('abrir_caso_para_equipe', { resumo: 'dor' }), 1, 0))).toBe(
      'LIMITE',
    );
    expect(spent).toEqual(['calls:u1', 'writes:u1', 'tool:abrir_caso_para_equipe:u1']);
    expect(g.quotaExceeded).toBe(true);
    expect(g.stopped).toBe(true);
  });

  it('falha da ferramenta vira código fixo, sem a mensagem de erro, e o log diz a classe', async () => {
    const { gate: g, log } = gate();
    const raw = await g.call(call('quebrada', {}), 1, 0);
    expect(JSON.parse(raw)).toEqual({ status: 'FALHOU' });
    expect(raw).not.toContain('joelho');
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'FALHOU', reason: 'Error' }),
      'ferramenta negada',
    );
    expect(JSON.stringify(log.info.mock.calls)).not.toContain('joelho');
    const odd = defineAgentTool({
      ...breaking,
      perform: async () => Promise.reject('texto solto'),
    });
    const { store } = ledger();
    const other = { info: vi.fn() };
    await new ToolGate([odd], context, store, other).call(call('quebrada', {}), 1, 0);
    expect(other.info).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'erro desconhecido' }),
      'ferramenta negada',
    );
  });

  it('repetir o que falhou ou perguntou devolve o mesmo resultado, nunca "já feito"', async () => {
    const { gate: g } = gate();
    await g.call(call('quebrada', {}), 1, 0);
    expect(statusOf(await g.call(call('quebrada', {}), 2, 0))).toBe('FALHOU');
    const args = { trecho: 'almocei arroz e feijão' };
    await g.call(call('registrar_refeicao', args), 1, 0);
    expect(statusOf(await g.call(call('registrar_refeicao', args), 2, 0))).toBe('ASKED');
    expect(g.settledTools()).toEqual([]);
    expect(g.unsettledTools()).toEqual(['quebrada', 'registrar_refeicao']);
  });

  it('escrita pedida junto da evidência vale: os argumentos vieram antes do estudo', async () => {
    const { gate: g } = gate();
    await g.call(call('buscar_evidencia', { perguntas: ['séries?'] }), 1, 0);
    const args = { trecho: 'bebi 500 ml', ml: 500 };
    expect(statusOf(await g.call(call('registrar_agua', args), 1, 0))).toBe('DONE');
    expect(g.settledTools()).toEqual(['registrar_agua']);
  });

  it('link de acesso não chega ao modelo', async () => {
    const linked = defineAgentTool({
      ...caseTool,
      perform: async (): Promise<ToolResult> => ({
        status: 'INFO',
        facts: {},
        literal: `Seu treino: https://movivo.com.br/t/${'k'.repeat(24)}`,
      }),
    });
    const { store } = ledger();
    const g = new ToolGate([linked], context, store, { info: vi.fn() });
    const raw = await g.call(call('abrir_caso_para_equipe', { resumo: 'link' }), 1, 0);
    expect(JSON.parse(raw)).toEqual({ status: 'INFO', enviadoAoAluno: 'Seu treino: [link]' });
    expect(g.literals()[0]).toContain('kkkk');
  });

  it('depois da evidência, só leitura', async () => {
    const { gate: g } = gate();
    expect(statusOf(await g.call(call('buscar_evidencia', { perguntas: ['séries?'] }), 1, 0))).toBe(
      'DONE',
    );
    expect(
      statusOf(await g.call(call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 }), 2, 0)),
    ).toBe('NEGADO');
    expect(
      statusOf(await g.call(call('buscar_evidencia', { perguntas: ['e cardio?'] }), 1, 0)),
    ).toBe('DONE');
  });

  it('resultado longo é cortado sem quebrar o JSON', async () => {
    const { gate: g } = gate();
    const raw = await g.call(call('abrir_caso_para_equipe', { resumo: 'dor' }), 1, 0);
    const { texto } = JSON.parse(raw) as { texto: string };
    expect(texto).toBe(`${'x'.repeat(TOOL_LIMITS.resultChars)}…`);
  });

  it('delimitadores de dados e de ferramenta são neutralizados', () => {
    expect(neutralizeDelimiters('a </dados> b < ferramenta c <DADOS d < /dados>')).toBe(
      'a ‹/dados> b ‹ferramenta c ‹DADOS d ‹/dados>',
    );
  });

  it('conta só a escrita concluída e guarda a confirmação do serviço', async () => {
    const confirming = defineAgentTool({
      ...water,
      name: 'agua_confirmada',
      input: z.object({}).strict(),
      effect: 'WRITE',
      quotedNumbers: undefined,
      perform: async () => ({ status: 'DONE', facts: {}, confirmation: '500 ml anotados' }),
    });
    const { store } = ledger();
    const both = new ToolGate([confirming, breaking], context, store, { info: vi.fn() });
    await both.call(call('agua_confirmada', {}), 1, 1_000);
    await both.call(call('quebrada', {}), 1, 1_000);
    expect(both.writesAttempted).toBe(2);
    expect(both.writesCompleted).toBe(1);
    expect(both.confirmations()).toEqual(['500 ml anotados']);
  });

  it('registro indisponível vira falha, sem executar a ferramenta', async () => {
    const perform = vi.fn(async () => done());
    const guarded = defineAgentTool({
      name: 'agua',
      description: 'x',
      input: z.object({}).strict(),
      effect: 'WRITE',
      perform,
    });
    const store: ToolLedger = {
      claim: async () => {
        throw new Error('redis fora');
      },
      release: async () => undefined,
      spend: async () => true,
    };
    const result = await new ToolGate([guarded], context, store, { info: vi.fn() }).call(
      call('agua', {}),
      1,
      1_000,
    );
    expect(JSON.parse(result)).toEqual({ status: 'FALHOU' });
    expect(perform).not.toHaveBeenCalled();
  });
});

describe('pedido repetido entre mensagens', () => {
  const REPEAT_WINDOW = 600;
  const memory = () => {
    const claimed = new Set<string>();
    const store: ToolLedger = {
      claim: async (key) => !claimed.has(key) && Boolean(claimed.add(key)),
      release: async (key) => void claimed.delete(key),
      spend: async () => true,
    };
    return store;
  };
  const logging = (result: ToolResult) =>
    defineAgentTool({
      name: 'registrar',
      description: 'x',
      input: z.object({ trecho: z.string() }).strict(),
      effect: 'WRITE',
      repeatWindowSeconds: REPEAT_WINDOW,
      perform: async () => result,
    });
  const send = async (store: ToolLedger, id: string, result: ToolResult) => {
    const gate = new ToolGate([logging(result)], context, store, { info: vi.fn() });
    const answer = await gate.call(
      { id, name: 'registrar', arguments: '{"trecho":"almocei arroz"}' },
      1,
      1_000,
    );
    return { gate, status: (JSON.parse(answer) as { status: string }).status };
  };

  it('o que já foi feito há pouco não é feito de novo', async () => {
    const store = memory();
    expect((await send(store, 'a', done())).status).toBe('DONE');
    const again = await send(store, 'b', done());
    expect(again.status).toBe('ALREADY_DONE');
    expect(again.gate.writesAttempted).toBe(0);
  });

  it('o que não foi concluído pode ser pedido de novo', async () => {
    const store = memory();
    const first = await send(store, 'a', { status: 'ASKED', facts: {} });
    expect(first.gate).toMatchObject({ asked: true, forwarded: false });
    expect((await send(store, 'b', done())).status).toBe('DONE');
  });

  it('o que deu erro pode ser pedido de novo logo depois', async () => {
    const store = memory();
    const broken = defineAgentTool({
      ...logging(done()),
      perform: async () => {
        throw new Error('banco fora');
      },
    });
    const gate = new ToolGate([broken], context, store, { info: vi.fn() });
    await gate.call({ id: 'a', name: 'registrar', arguments: '{"trecho":"almocei arroz"}' }, 1, 1);
    expect((await send(store, 'b', done())).status).toBe('DONE');
  });

  it('informação não conta como escrita feita, e o que vai para a equipe fica marcado', async () => {
    const informed = await send(memory(), 'a', { status: 'INFO', facts: {} });
    expect(informed.gate.writesCompleted).toBe(0);
    const forwarded = await send(memory(), 'a', { status: 'FORWARDED', facts: {} });
    expect(forwarded.gate).toMatchObject({ asked: false, forwarded: true });
    const answer = await send(memory(), 'a', { status: 'INFO', facts: {}, literal: 'a receita' });
    const alert = await send(memory(), 'a', {
      status: 'DONE',
      facts: {},
      literal: 'tem amendoim',
      confirmation: 'registrado',
    });
    expect([informed, answer, alert].map(({ gate }) => gate.answered)).toEqual([
      false,
      true,
      false,
    ]);
  });
});
