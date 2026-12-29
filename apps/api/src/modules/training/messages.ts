import { whatsappBold as bold } from '../../core/text/whatsapp-format';

export function greetingFor(localTime: string): string {
  const hour = Number(localTime.slice(0, 2));
  if (hour >= 18 || hour < 4) return 'Boa noite';
  return hour < 12 ? 'Bom dia' : 'Boa tarde';
}

export function listTitles(titles: readonly string[]): string {
  if (titles.length <= 1) return titles[0] ?? '';
  return `${titles.slice(0, -1).join(', ')} e ${titles.at(-1)}`;
}

export interface DailyLink {
  firstName: string;
  greeting: string;
  titles: readonly string[];
  link: string;
  nutrition: boolean;
}

export function dailyLinkMessage({
  firstName,
  greeting,
  titles,
  link,
  nutrition,
}: DailyLink): string {
  const hello = `${greeting}, ${bold(firstName)}!`;
  if (titles.length === 0) {
    const meals = nutrition ? ', registrar suas refeições' : '';
    return `${hello} Hoje não tem treino no seu plano.\n\nAbra aqui para contar como você está${meals} e ver sua evolução: ${link}`;
  }
  return `${hello} Hoje no seu plano: ${bold(listTitles(titles))}.\n\nAbra aqui para ver o treino e registrar quando terminar: ${link}\n\nSe o dia apertou, tudo bem: conta pra gente e a gente ajusta a semana.`;
}
