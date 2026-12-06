export interface ParsedPrompt {
  title: string;
  help?: string;
  low?: string;
  high?: string;
  optional: boolean;
}

const TRAILING_NOTE = /\s*\(([^()]*)\)\s*$/;
const SCALE_NOTE = /^1\s*=\s*([^,]+),\s*5\s*=\s*(.+)$/;

function sentence(text: string): string {
  const capital = text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

export function parsePrompt(prompt: string): ParsedPrompt {
  const match = TRAILING_NOTE.exec(prompt);
  if (!match) return { title: prompt.trim(), optional: false };
  const title = prompt.slice(0, match.index).trim();
  const note = (match[1] ?? '').trim();
  const scale = SCALE_NOTE.exec(note);
  if (scale) return { title, low: scale[1]?.trim(), high: scale[2]?.trim(), optional: false };
  const parts = note
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  const optional = parts.some((part) => part.toLocaleLowerCase('pt-BR') === 'opcional');
  const help = parts.filter((part) => part.toLocaleLowerCase('pt-BR') !== 'opcional').join('; ');
  return { title, optional, ...(help ? { help: sentence(help) } : {}) };
}
