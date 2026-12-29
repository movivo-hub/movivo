import { describe, expect, it, vi } from 'vitest';

import { toolSpecOf, type AgentTool, type ToolContext } from '../../../core/agents/agent-tool';
import { ToolGate } from '../../../core/agents/tool-gate';
import { agentTools, toolResultOf, type AgentToolPorts, type FlowReply } from './agent-tools';

const context = (currentMessage: string): ToolContext => ({
  userId: 'u1',
  correlationId: 'c1',
  today: '2026-12-21',
  now: new Date('2026-12-21T12:00:00Z'),
  timezone: 'America/Sao_Paulo',
  currentMessage,
});

function setup(message: string, reply: FlowReply = { status: 'INFORMED', reply: 'feito' }) {
  const ports = {
    flow: vi.fn<AgentToolPorts['flow']>(async () => reply),
    moveSession: vi.fn<AgentToolPorts['moveSession']>(async () => reply),
    recordWeight: vi.fn<AgentToolPorts['recordWeight']>(async () => reply),
    recordWorkout: vi.fn<AgentToolPorts['recordWorkout']>(async () => reply),
    shoppingList: vi.fn<AgentToolPorts['shoppingList']>(async () => reply),
    openCase: vi.fn<AgentToolPorts['openCase']>(async () => reply),
    evidence: vi.fn<AgentToolPorts['evidence']>(async () => []),
  };
  const tools: AgentTool[] = agentTools(ports);
  const gate = new ToolGate(
    tools,
    context(message),
    { claim: async () => true, release: async () => undefined, spend: async () => true },
    { info: vi.fn() },
  );
  let id = 0;
  const call = async (name: string, args: unknown) =>
    JSON.parse(
      await gate.call({ id: `c${(id += 1)}`, name, arguments: JSON.stringify(args) }, id, 1_000),
    ) as Record<string, unknown>;
  return { ports, tools, gate, call };
}

describe('resultado de um fluxo para o agente', () => {
  it.each([
    [
      { status: 'EXECUTED', reply: 'movido' },
      { status: 'DONE', confirmation: 'movido' },
    ],
    [
      { status: 'INFORMED', reply: null, facts: { dia: 1 } },
      { status: 'DONE', facts: { dia: 1 } },
    ],
    [
      { status: 'ASKED', reply: 'qual?' },
      { status: 'ASKED', literal: 'qual?' },
    ],
    [
      { status: 'ESCALATED', reply: 'na fila' },
      { status: 'FORWARDED', literal: 'na fila' },
    ],
    [
      { status: 'ASKED', reply: 'posso?', proposal: true },
      { status: 'PENDING_CONFIRMATION', literal: 'posso?' },
    ],
    [
      { status: 'ANSWERED', reply: null, facts: { mention: 'supino' } },
      { status: 'INFO', facts: { mention: 'supino' } },
    ],
    [
      { status: 'INFORMED', reply: 'anotado', alert: 'tem amendoim' },
      { status: 'DONE', facts: { resultado: 'anotado' }, literal: 'tem amendoim' },
    ],
  ])('%o', (outcome, expected) => {
    expect(toolResultOf(outcome)).toMatchObject(expected);
  });

  it('link de acesso vai direto ao aluno, e o encaminhamento parcial fica marcado', () => {
    const reply = `Encurtei: https://movivo.com.br/t/${'a'.repeat(24)}`;
    expect(toolResultOf({ status: 'EXECUTED', reply })).toEqual({
      status: 'DONE',
      facts: {},
      literal: reply,
    });
    expect(toolResultOf({ status: 'EXECUTED', reply: 'ok', forwarded: true })).toMatchObject({
      status: 'DONE',
      forwarded: true,
    });
  });

  it('atendimento pronto vai com as palavras do serviço, sem repetir nos dados', () => {
    expect(
      toolResultOf({ status: 'INFORMED', reply: 'link' }, { informed: 'INFO', verbatim: true }),
    ).toEqual({ status: 'INFO', facts: {}, literal: 'link' });
  });
});

describe('lista_de_compras', () => {
  it('manda a lista calculada para os dias e as opções pedidas', async () => {
    const { ports, call, gate } = setup('lista do mercado para 15 dias, variando as opções', {
      status: 'INFORMED',
      reply: 'Lista de compras para 15 dias',
    });
    expect(await call('lista_de_compras', { dias: 15, opcoes: 'TODAS' })).toEqual({
      status: 'INFO',
      enviadoAoAluno: 'Lista de compras para 15 dias',
    });
    expect(ports.shoppingList).toHaveBeenCalledWith({ days: 15, everyOption: true });
    expect(gate.literals()).toEqual(['Lista de compras para 15 dias']);
  });

  it('sem cardápio no plano, diz que não achou em vez de inventar', async () => {
    const { ports, call } = setup('me passa a lista do mercado');
    ports.shoppingList.mockResolvedValue(null);
    expect(await call('lista_de_compras', { dias: 7, opcoes: 'A' })).toMatchObject({
      status: 'NAO_ENCONTRADO',
    });
    expect(ports.shoppingList).toHaveBeenCalledWith({ days: 7, everyOption: false });
  });
});

describe('registrar_treino', () => {
  const planned = { dia: '2026-12-21', treino: 'DO_PLANO', modalidade: 'MUSCULACAO' };

  it('o treino que ele conta vira treino feito, com os números que ele disse', async () => {
    const said = 'treinei hoje, uns 50 min, esforço oito';
    const { ports, call } = setup(said, { status: 'EXECUTED', reply: 'Registrei' });
    expect(
      await call('registrar_treino', { ...planned, trecho: said, minutos: 50, esforco: 8 }),
    ).toEqual({ status: 'DONE', resultado: 'Registrei' });
    expect(ports.recordWorkout).toHaveBeenCalledWith({
      performedOn: '2026-12-21',
      plannedOn: '2026-12-21',
      modality: 'STRENGTH',
      partial: false,
      minutes: 50,
      rpe: 8,
      metrics: null,
      said,
    });
  });

  it.each([
    ['corri 5 km em 28 minutos', 5, { distanceMeters: 5_000 }],
    ['fiz 5,2 km', 5.2, { distanceMeters: 5_200 }],
    ['corri 800 metros', 0.8, { distanceMeters: 800 }],
    ['corri no parque', 5, null],
  ])('a distância só entra se ele disse: %s', async (trecho, distancia_km, metrics) => {
    const { ports, call } = setup(trecho);
    await call('registrar_treino', { ...planned, modalidade: 'CORRIDA', trecho, distancia_km });
    expect(ports.recordWorkout).toHaveBeenCalledWith(expect.objectContaining({ metrics }));
  });

  it('número que ele não disse fica em branco, sem recusar o registro', async () => {
    const { ports, call } = setup('corri 5 km ontem, só metade do treino');
    await call('registrar_treino', {
      trecho: 'corri 5 km ontem, só metade do treino',
      dia: '2026-12-20',
      treino: 'DO_PLANO',
      marcado_para: '2026-12-22',
      modalidade: 'CORRIDA',
      parcial: true,
      minutos: 40,
      esforco: 7,
    });
    expect(ports.recordWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        performedOn: '2026-12-20',
        plannedOn: '2026-12-22',
        modality: 'RUNNING',
        partial: true,
        minutes: null,
        rpe: null,
      }),
    );
  });

  it('treino por conta própria não procura a agenda', async () => {
    const { ports, call } = setup('fiz luta hoje por 1 hora, foi 9');
    await call('registrar_treino', {
      trecho: 'fiz luta hoje por 1 hora, foi 9',
      dia: '2026-12-21',
      treino: 'POR_CONTA',
      modalidade: 'OUTRO_ESPORTE',
      minutos: 60,
      esforco: 9,
    });
    expect(ports.recordWorkout).toHaveBeenCalledWith(
      expect.objectContaining({
        plannedOn: null,
        modality: 'EXTERNAL_SPORT',
        minutes: 60,
        rpe: 9,
      }),
    );
  });

  it.each(['2026-12-22', '2026-12-13'])('dia %s fica fora do prazo', async (dia) => {
    const { ports, call } = setup('treinei');
    expect(await call('registrar_treino', { ...planned, trecho: 'treinei', dia })).toMatchObject({
      status: 'FORA_DO_PRAZO',
    });
    expect(ports.recordWorkout).not.toHaveBeenCalled();
  });

  it('sem treino do plano no dia, devolve o caminho ao agente', async () => {
    const { ports, call } = setup('treinei');
    ports.recordWorkout.mockResolvedValue(null);
    expect(await call('registrar_treino', { ...planned, trecho: 'treinei' })).toMatchObject({
      status: 'NAO_ENCONTRADO',
      motivo: expect.stringContaining('POR_CONTA'),
    });
  });
});

describe('registrar_agua', () => {
  it('registra pela mesma rota de sempre, com o trecho do aluno', async () => {
    const { ports, call } = setup('bebi 500 ml agora', { status: 'INFORMED', reply: '500 ml' });
    expect(await call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 })).toEqual({
      status: 'DONE',
      resultado: '500 ml',
    });
    expect(ports.flow).toHaveBeenCalledWith({ intent: 'WATER_LOG', waterMl: 500 }, 'bebi 500 ml');
  });

  it('recusa quantidade impossível e trecho que o aluno não escreveu', async () => {
    const { ports, call } = setup('bebi água');
    expect(await call('registrar_agua', { trecho: 'bebi água', ml: 50_000 })).toMatchObject({
      status: 'INVALIDO',
    });
    expect(await call('registrar_agua', { trecho: 'bebi 2 litros', ml: 2_000 })).toMatchObject({
      status: 'INVALIDO',
    });
    expect(ports.flow).not.toHaveBeenCalled();
  });

  it.each([
    ['tomei 2 litros', 2_000, 'DONE'],
    ['tomei 3 copos', 600, 'DONE'],
    ['tomei 1,5 l', 1_500, 'DONE'],
    ['tomei um copo', 200, 'DONE'],
    ['tomei 2 garrafas de 1,5 litro', 3_000, 'DONE'],
    ['tomei 2 garrafas de 2L', 4_000, 'DONE'],
    ['bebi duas garrafinhas de 500', 1_000, 'DONE'],
    ['bebi três copos de 300 ml', 900, 'DONE'],
    ['tomei 500 ml', 5_000, 'INVALIDO'],
    ['bebi duas garrafinhas de 500', 3_000, 'INVALIDO'],
  ])('"%s" como %s ml: %s', async (trecho, ml, status) => {
    expect(await setup(trecho).call('registrar_agua', { trecho, ml })).toMatchObject({ status });
  });
});

describe('registros', () => {
  it('refeição vai para o diário; dia antigo fica fora do prazo', async () => {
    const { ports, call } = setup('almocei arroz. anteontem comi pizza');
    expect(await call('registrar_refeicao', { trecho: 'almocei arroz' })).toMatchObject({
      status: 'DONE',
    });
    expect(ports.flow).toHaveBeenCalledWith({ intent: 'FOOD_LOG' }, 'almocei arroz');
    expect(await call('registrar_refeicao', { trecho: 'anteontem comi pizza' })).toMatchObject({
      status: 'FORA_DO_PRAZO',
    });
    expect(ports.flow).toHaveBeenCalledTimes(1);
  });

  it('correção separa comida de cadastro', async () => {
    const { ports, call } = setup('foram 3 ovos');
    const trecho = 'foram 3 ovos';
    await call('corrigir_registro', { trecho, alvo: 'COMIDA', refeicao: 'BREAKFAST', ontem: true });
    await call('corrigir_registro', { trecho, alvo: 'COMIDA' });
    const other = await call('corrigir_registro', { trecho, alvo: 'CADASTRO' });
    expect(ports.flow.mock.calls.map(([intent]) => intent)).toEqual([
      { intent: 'FOOD_CORRECTION', mealSlot: 'BREAKFAST', mealDay: 'YESTERDAY' },
      { intent: 'FOOD_CORRECTION', mealSlot: undefined, mealDay: undefined },
      { intent: 'RECORD_UPDATE' },
    ]);
    expect(other.status).toBe('INFO');
  });

  it('peso só com o número que ele escreveu', async () => {
    const { ports, call } = setup('hoje pesei 82,5');
    expect(await call('registrar_peso', { trecho: 'pesei 82,5', kg: 82.5 })).toMatchObject({
      status: 'DONE',
    });
    expect(await call('registrar_peso', { trecho: 'pesei 82,5', kg: 85 })).toMatchObject({
      status: 'INVALIDO',
    });
    expect(ports.recordWeight.mock.calls).toEqual([[82.5]]);
  });

  it.each([
    ['pesei 82kg', 82],
    ['hoje deu 82,5kg', 82.5],
    ['deu 82.50 na balança', 82.5],
    ['82 e meio hoje', 82.5],
    ['82 quilos e meio', 82.5],
  ])('peso escrito como "%s"', async (trecho, kg) => {
    const { ports, call } = setup(trecho);
    expect(await call('registrar_peso', { trecho, kg })).toMatchObject({ status: 'DONE' });
    expect(ports.recordWeight).toHaveBeenCalledWith(kg);
  });

  it('consulta de calorias é informação, não registro', async () => {
    const { call, gate } = setup('quantas calorias tem a manga?', {
      status: 'ANSWERED',
      reply: '128 kcal',
    });
    expect(await call('consultar_calorias', { trecho: 'quantas calorias tem a manga?' })).toEqual({
      status: 'INFO',
      resultado: '128 kcal',
    });
    expect(gate.writesAttempted).toBe(0);
  });
});

describe('treino e agenda', () => {
  it('troca leva o que sai, o que entra e o motivo', async () => {
    const { ports, call } = setup('troca o supino por flexão');
    await call('trocar_exercicio', {
      trecho: 'troca o supino por flexão',
      sai: 'supino',
      entra: 'flexão',
      motivo: 'PREFERENCE',
    });
    expect(ports.flow).toHaveBeenCalledWith(
      {
        intent: 'EXERCISE_SWAP',
        exerciseMention: 'supino',
        swapTarget: 'flexão',
        swapReason: 'PREFERENCE',
      },
      'troca o supino por flexão',
    );
  });

  it.each([
    ['2026-12-22', '2026-12-24', 'DONE'],
    ['2026-12-20', '2026-12-24', 'FORA_DO_PRAZO'],
    ['2026-12-22', '2026-12-28', 'FORA_DO_PRAZO'],
    ['2026-12-28', '2026-12-24', 'DONE'],
    ['2027-01-04', '2026-12-24', 'FORA_DO_PRAZO'],
    ['2026-12-22', '2026-12-20', 'FORA_DO_PRAZO'],
    ['2026-12-22', '2026-12-22', 'INVALIDO'],
  ])('mover de %s para %s: %s', async (de, para, status) => {
    const { ports, call } = setup('passa para quinta');
    expect(await call('mover_sessao', { trecho: 'para quinta', de, para })).toMatchObject({
      status,
    });
    expect(ports.moveSession.mock.calls).toEqual(status === 'DONE' ? [[de, para]] : []);
  });

  it('treino movido chega ao aluno com os dias escritos pelo serviço', async () => {
    const { call } = setup('passa para quinta', {
      status: 'EXECUTED',
      reply: 'A foi para quinta.',
    });
    expect(
      await call('mover_sessao', {
        trecho: 'para quinta',
        de: '2026-12-22',
        para: '2026-12-24',
      }),
    ).toMatchObject({ status: 'DONE', enviadoAoAluno: 'A foi para quinta.' });
  });

  it('encurtar sem treino hoje é só informação', async () => {
    const { ports, call } = setup('só tenho 20 minutos');
    expect(
      await call('encurtar_treino', { trecho: 'só tenho 20 minutos', minutos: 20 }),
    ).toMatchObject({ status: 'INFO' });
    expect(ports.flow).toHaveBeenCalledWith(
      { intent: 'SHORT_ON_TIME', minutesAvailable: 20 },
      'só tenho 20 minutos',
    );
  });

  it('encurtar com minutos que ele não disse é recusado', async () => {
    const { ports, call } = setup('só tenho meia hora hoje');
    const trecho = 'só tenho meia hora';
    expect(await call('encurtar_treino', { trecho, minutos: 45 })).toMatchObject({
      status: 'INVALIDO',
    });
    expect(ports.flow).not.toHaveBeenCalled();
    expect(await call('encurtar_treino', { trecho, minutos: 30 })).toMatchObject({
      status: 'INFO',
    });
  });

  it('minutos escritos por extenso seguem para o serviço', async () => {
    const { ports, call } = setup('só tenho uns quarenta minutos');
    const trecho = 'só tenho uns quarenta minutos';
    expect(await call('encurtar_treino', { trecho, minutos: 40 })).toMatchObject({
      status: 'INFO',
    });
    expect(ports.flow).toHaveBeenCalledWith(
      { intent: 'SHORT_ON_TIME', minutesAvailable: 40 },
      trecho,
    );
  });

  it.each([
    ['adicionar_sessao', 'SESSION_ADD'],
    ['mudar_rotina', 'ROUTINE_CHANGE'],
  ])('%s só pergunta', async (name, intent) => {
    const { ports, call, gate } = setup('quero treinar sábado', {
      status: 'ASKED',
      reply: 'posso?',
      proposal: true,
    });
    expect(await call(name, { trecho: 'quero treinar sábado' })).toEqual({
      status: 'PENDING_CONFIRMATION',
      enviadoAoAluno: 'posso?',
    });
    expect(ports.flow).toHaveBeenCalledWith({ intent }, 'quero treinar sábado');
    expect(gate.writesCompleted).toBe(0);
  });
});

describe('equipe e atendimentos prontos', () => {
  it('caso para a equipe leva só o resumo; o resto é do servidor', async () => {
    const { ports, call, gate } = setup('quero mudar meu nutricionista', {
      status: 'ESCALATED',
      reply: null,
    });
    const args = { trecho: 'mudar meu nutricionista', resumo: 'Quer trocar de nutricionista.' };
    expect(await call('abrir_caso_para_equipe', args)).toEqual({ status: 'FORWARDED' });
    expect(ports.openCase).toHaveBeenCalledWith('Quer trocar de nutricionista.');
    expect(gate.forwarded).toBe(true);
    expect(await call('abrir_caso_para_equipe', { ...args, prioridade: 'URGENT' })).toMatchObject({
      status: 'INVALIDO',
    });
  });

  it('receita sai pela ponte, num balão próprio', async () => {
    const { ports, call } = setup('me passa a receita de panqueca', {
      status: 'ANSWERED',
      reply: 'Panqueca: 2 ovos',
    });
    expect(
      await call('usar_fluxo', {
        fluxo: 'RECEITA',
        trecho: 'receita de panqueca',
        prato: 'panqueca',
      }),
    ).toEqual({ status: 'INFO', enviadoAoAluno: 'Panqueca: 2 ovos' });
    expect(ports.flow.mock.calls[0]?.[0]).toMatchObject({
      intent: 'RECIPE_REQUEST',
      recipeDish: 'panqueca',
    });
  });

  it('fluxo fora da lista é recusado', async () => {
    const { ports, call } = setup('oi');
    expect(await call('usar_fluxo', { fluxo: 'EMERGENCIA', trecho: 'oi' })).toMatchObject({
      status: 'INVALIDO',
    });
    expect(ports.flow).not.toHaveBeenCalled();
  });
});

describe('contrato das ferramentas', () => {
  const tools = setup('x').tools;

  it('toda escrita pede o trecho do aluno, e nenhuma aceita identificador ou contato', () => {
    for (const tool of tools) {
      const { properties = {}, additionalProperties } = toolSpecOf(tool).parameters as {
        properties?: Record<string, unknown>;
        additionalProperties?: boolean;
      };
      const names = Object.keys(properties);
      expect(additionalProperties).toBe(false);
      if (tool.effect !== 'READ') expect(names).toContain('trecho');
      expect(names.filter((name) => /id$|uuid|email|telefone|cpf|aluno/i.test(name))).toEqual([]);
    }
  });

  it('nomes únicos', () => {
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
  });
});

describe('buscar_evidencia', () => {
  it('devolve os trechos, e depois dela nada mais é gravado', async () => {
    const { ports, call } = setup('bebi 500 ml. e de costas?');
    ports.evidence.mockResolvedValue([{ id: 'k', title: 'Volume', text: 'de 10 a 20 séries' }]);
    expect(await call('buscar_evidencia', { perguntas: ['Quantas séries de costas?'] })).toEqual({
      status: 'DONE',
      evidencia1: 'Volume: de 10 a 20 séries',
    });
    expect(await call('registrar_agua', { trecho: 'bebi 500 ml', ml: 500 })).toMatchObject({
      status: 'NEGADO',
    });
  });

  it('cinco trechos longos chegam inteiros o bastante e em JSON válido', async () => {
    const { ports, call } = setup('e de costas?');
    ports.evidence.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({
        id: `k${i}`,
        title: 'Volume',
        text: 'x'.repeat(2_000),
      })),
    );
    const found = await call('buscar_evidencia', { perguntas: ['Quantas séries de costas?'] });
    expect(Object.keys(found)).toHaveLength(6);
    expect(String(found.evidencia5).length).toBeGreaterThan(1_500);
  });

  it('sem trecho útil, diz que não encontrou', async () => {
    const { call } = setup('e de costas?');
    expect(await call('buscar_evidencia', { perguntas: ['Quantas séries?'] })).toMatchObject({
      status: 'NAO_ENCONTRADO',
    });
  });
});
