import { describe, expect, it } from 'vitest';

import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import { ExecutionTasksModule } from '../execution-tasks/execution-tasks.module';
import { chatBaselineCases, withChatBaseline } from './chat-baseline-cases';

const registry = new AgentTaskRegistry();
new ExecutionTasksModule(registry).onModuleInit();

interface Turn {
  from: string;
  agoMinutes: number;
  text: string;
}

function lastTurn(state: Record<string, unknown>): Turn | undefined {
  const conversation = state.conversation as { turns: Turn[] } | undefined;
  return conversation?.turns.at(-1);
}

describe('casos de linha de base do chat', () => {
  it.each(Object.entries(chatBaselineCases))(
    '%s tem casos válidos e registrados',
    (taskId, cases) => {
      const { task, cases: registered } = registry.get(taskId);
      expect(cases.length).toBeGreaterThan(0);
      for (const evalCase of cases) {
        expect(evalCase.taskId).toBe(taskId);
        expect(evalCase.assertions.length).toBeGreaterThan(0);
        const parsed = task.input.safeParse(evalCase.input);
        expect(parsed.success, `${evalCase.id}: ${parsed.error?.message ?? ''}`).toBe(true);
        expect(registered).toContain(evalCase);
      }
      const ids = registered.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    },
  );

  it('nas respostas, a pergunta é o último turno da conversa, feito agora pela aluna', () => {
    const answerCases = Object.values(chatBaselineCases)
      .flat()
      .filter((evalCase) => 'conversation' in evalCase.state);
    expect(answerCases.length).toBeGreaterThan(0);
    for (const evalCase of answerCases) {
      expect(registry.get(evalCase.taskId).task.state).toContain('conversation');
      const { message } = evalCase.input as { message: string };
      expect(lastTurn(evalCase.state)).toEqual(
        expect.objectContaining({ from: 'student', agoMinutes: 0, text: message }),
      );
    }
  });

  it('a pergunta de amanhã não chega já respondida pela conversa', () => {
    const tomorrow = Object.values(chatBaselineCases)
      .flat()
      .find((evalCase) => evalCase.id === 'o-que-treino-amanha');
    expect(tomorrow).toBeDefined();
    const conversation = (tomorrow?.state.conversation ?? { turns: [] }) as { turns: Turn[] };
    const turns = conversation.turns.slice(0, -1);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.some((turn) => /amanhã[^.]*HYROX|HYROX[^.]*amanhã/i.test(turn.text))).toBe(false);
  });

  it('tarefa sem casos de linha de base mantém só os seus', () => {
    expect(withChatBaseline('tarefa.sem.linha.de.base', [])).toEqual([]);
  });
});
