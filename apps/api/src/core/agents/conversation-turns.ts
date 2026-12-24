import type { GatewayMessage, MessagePart } from '../ai/ai.types';
import { scrubFreeText, scrubStructured } from '../ai/pii-scrubber';
import type { StateContext } from './agent-context';
import type { StateSlice } from './agent-task';
import { studentSheet } from './student-sheet';

export const TURNS_NOTE = `# Conversa
A primeira mensagem traz a ficha do aluno. Depois vêm as mensagens desta conversa no WhatsApp como turnos reais, da mais antiga para a mais recente; cada mensagem do aluno começa com a data e a hora locais entre colchetes, e a última é a que você responde agora. Junto dela vêm o bloco "Hoje" (agora, agenda, refeições e observações recentes) e a entrada da tarefa. "Conversa", na memória da ficha, resume o que é mais antigo que esses turnos.`;

export const TURNS_PROMPT_SUFFIX = 'turns';

export interface Turn {
  from: 'student' | 'coach';
  at?: string;
  text: string;
  guarded?: boolean;
}

const stamped = (turn: Turn, text: string) =>
  turn.from === 'student' && turn.at ? `[${turn.at}] ${text}` : text;

interface WindowSlice {
  turns?: readonly Turn[];
  summary?: string | null;
}

type Slices = Partial<Record<StateSlice, unknown>>;
type Attachment = Extract<MessagePart, { type: 'image' | 'document' }>;

export function turnsSlices(slices: readonly StateSlice[]): StateSlice[] {
  return slices.map((slice) => (slice === 'conversation' ? 'conversationWindow' : slice));
}

export function historyMessages(
  turns: readonly Turn[],
  scrub: (text: string) => string,
): GatewayMessage[] {
  return turns.map((turn) => ({
    role: turn.from === 'student' ? 'user' : 'assistant',
    content: stamped(turn, scrub(turn.text)),
  }));
}

export function splitWindow(slices: Slices): { turns: readonly Turn[]; slices: Slices } {
  const { conversationWindow, ...rest } = slices;
  if (conversationWindow === undefined) return { turns: [], slices };
  const { turns = [], ...window } = conversationWindow as WindowSlice;
  return { turns, slices: { ...rest, conversation: window } };
}

function partsOf(content: GatewayMessage['content']): MessagePart[] {
  return typeof content === 'string' ? [{ type: 'text', text: content }] : content;
}

export function joinTurns(messages: readonly GatewayMessage[]): GatewayMessage[] {
  const out: GatewayMessage[] = [];
  for (const message of messages) {
    const last = out.at(-1);
    if (last?.role === message.role) {
      last.content = [...partsOf(last.content), ...partsOf(message.content)];
    } else {
      out.push({ role: message.role, content: message.content });
    }
  }
  return out;
}

const asData = (text: string) => `<dados>\n${text}\n</dados>`;

export function turnsMessages(
  state: StateContext,
  input: unknown,
  attachments: readonly Attachment[] = [],
): GatewayMessage[] {
  const identity = state.identity ?? {};
  const window = splitWindow(state.slices);
  const slices: Slices = Object.fromEntries(
    Object.entries(window.slices).map(([slice, value]) => [
      slice,
      scrubStructured(value, identity),
    ]),
  );
  const { sheet, day } = studentSheet(slices, state.now);
  const entry = JSON.stringify(scrubStructured(input, identity));
  return joinTurns([
    { role: 'user', content: [{ type: 'text', text: asData(sheet), cache: true }] },
    ...historyMessages(window.turns, (text) => scrubFreeText(text, identity)),
    {
      role: 'user',
      content: [{ type: 'text', text: asData(`${day}\n\n# Entrada\n${entry}`) }, ...attachments],
    },
  ]);
}
