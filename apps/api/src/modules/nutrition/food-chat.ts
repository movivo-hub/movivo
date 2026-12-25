import { MEAL_SLOT_LABELS, type MealSlot } from '@movivo/shared';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { litersLabel, type DayTotals } from './meal-routine';

const num = (value: number) => Math.round(value).toLocaleString('pt-BR');

export interface ListedItem {
  label: string;
  grams: number;
}

const listOf = (items: readonly ListedItem[]) =>
  items.map((item) => `- ${num(item.grams)} g de ${item.label}`).join('\n');

export function macroLines(totals: DayTotals): string {
  return [
    `Calorias: ${num(totals.energyKcal)} kcal`,
    `Proteínas: ${num(totals.proteinG)} g`,
    `Carboidratos: ${num(totals.carbsG)} g`,
    `Gorduras: ${num(totals.fatG)} g`,
  ].join('\n');
}

const namesOf = (labels: readonly string[]) =>
  labels.length <= 1
    ? (labels[0] ?? '')
    : `${labels.slice(0, -1).join(', ')} e ${labels.at(-1) as string}`;

export function unmatchedNotes(unmatchedLabels: readonly string[]): string[] {
  return unmatchedLabels.length > 0
    ? [
        `Não consegui calcular ${namesOf(unmatchedLabels)}: ${unmatchedLabels.length > 1 ? 'esses itens ficaram' : 'esse item ficou'} fora dos números. Se puder, me diga de outro jeito (o tipo ou a marca) que eu acerto.`,
      ]
    : [];
}

function todayLine(day: {
  totals: DayTotals;
  targetKcal: number | null;
  targetProteinG: number | null;
}): string {
  return `Hoje até agora: ${num(day.totals.energyKcal)} kcal${day.targetKcal ? ` (meta ~${num(day.targetKcal)})` : ''} · ${num(day.totals.proteinG)} g de proteína${day.targetProteinG ? ` (meta ${num(day.targetProteinG)})` : ''}`;
}

export function mealWithArticle(meal: MealSlot): string {
  const label = MEAL_SLOT_LABELS[meal].toLowerCase();
  return `${meal === 'SUPPER' ? 'sua' : 'seu'} ${label}`;
}

export function foodLogMessage(input: {
  meal: MealSlot;
  items: readonly ListedItem[];
  mealTotals: DayTotals;
  day: { totals: DayTotals; targetKcal: number | null; targetProteinG: number | null };
  comment: string | null;
  portionsEstimated: boolean;
  unmatchedLabels?: readonly string[];
  otherDay?: boolean;
  withDay?: boolean;
}): string {
  const { meal, items, mealTotals, day, comment } = input;
  const blocks = [
    `Registrei ${mealWithArticle(meal)}:\n${listOf(items)}\n\nEssa refeição teve:\n${macroLines(mealTotals)}`,
  ];
  if (!input.otherDay && input.withDay !== false) blocks.push(todayLine(day));
  if (comment) blocks.push(comment);
  const notes = unmatchedNotes(input.unmatchedLabels ?? []);
  if (input.portionsEstimated) {
    notes.push('As porções são estimadas pela foto: se algo não bate, me diga que eu corrijo.');
  }
  if (notes.length > 0) blocks.push(notes.join(' '));
  return blocks.join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function foodQueryMessage(input: {
  items: readonly ListedItem[];
  totals: DayTotals;
  portionsEstimated: boolean;
  unmatchedLabels: readonly string[];
}): string {
  const blocks = [`Pelos meus cálculos:\n${listOf(input.items)}\n\n${macroLines(input.totals)}`];
  const notes = unmatchedNotes(input.unmatchedLabels);
  if (input.portionsEstimated) notes.push('As porções são uma estimativa pela foto.');
  if (notes.length > 0) blocks.push(notes.join(' '));
  blocks.push(
    'Foi só uma consulta: não registrei nada no seu dia. Se você comer, é só me dizer "comi" que eu registro.',
  );
  return blocks.join(WHATSAPP_BUBBLE_SEPARATOR);
}

const PHOTO_KCAL_CEILING: Readonly<Record<MealSlot, number>> = {
  BREAKFAST: 1_400,
  MORNING_SNACK: 1_000,
  LUNCH: 2_000,
  AFTERNOON_SNACK: 1_000,
  DINNER: 2_000,
  SUPPER: 1_000,
  PRE_WORKOUT: 900,
  POST_WORKOUT: 1_100,
};
const PLANNED_MULTIPLE = 3;

export function photoLooksImplausible(input: {
  meal: MealSlot;
  energyKcal: number;
  plannedKcal: number | null;
}): boolean {
  const ceiling = Math.max(
    PHOTO_KCAL_CEILING[input.meal],
    input.plannedKcal ? input.plannedKcal * PLANNED_MULTIPLE : 0,
  );
  return input.energyKcal > ceiling;
}

export function photoPortionCheckMessage(input: {
  meal: MealSlot;
  items: readonly ListedItem[];
  energyKcal: number;
}): string {
  return [
    `Pela foto, estimei para ${mealWithArticle(input.meal)}:
${listOf(input.items)}

Isso daria cerca de ${num(input.energyKcal)} kcal, bem acima do comum para essa refeição. Antes de registrar, confere as quantidades?`,
    'Se estiver certo, é só responder "sim". Se não, me diz o que foi e quanto (ex.: "2 pães de queijo e café com 1 colher de açúcar").',
  ].join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function foodLogRemovedMessage(input: {
  meal: MealSlot;
  day: { totals: DayTotals; targetKcal: number | null; targetProteinG: number | null };
  otherDay?: boolean;
}): string {
  const base = `Pronto, apaguei o registro do seu ${MEAL_SLOT_LABELS[input.meal].toLowerCase()}.`;
  return input.otherDay ? base : [base, todayLine(input.day)].join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function waterMessage(addedMl: number, totalMl: number, targetMl: number | null): string {
  const base = `Anotei +${num(addedMl)} ml de água. Hoje: ${litersLabel(totalMl)}`;
  return targetMl ? `${base} de ${litersLabel(targetMl)} da sua meta.` : `${base}.`;
}

const inMeal = (meal: MealSlot) =>
  `${meal === 'SUPPER' ? 'na' : 'no'} ${MEAL_SLOT_LABELS[meal].toLowerCase()}`;

const ofMeal = (meal: MealSlot) =>
  `${meal === 'SUPPER' ? 'da' : 'do'} ${MEAL_SLOT_LABELS[meal].toLowerCase()}`;

export function mealQuestionMessage(
  labels: readonly string[],
  choices: readonly MealSlot[],
  logged: readonly MealSlot[] = [],
): string {
  const options = choices.map(
    (slot, index) =>
      `${index + 1}. ${MEAL_SLOT_LABELS[slot]}${logged.includes(slot) ? ' (junto do que já registrei)' : ''}`,
  );
  return [
    `Anotei: ${namesOf(labels)}.\nQual refeição é essa?\n${options.join('\n')}`,
    'Me responde com o número ou o nome da refeição.',
  ].join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function photoOfLoggedMealMessage(meal: MealSlot): string {
  return `Essa foto é ${ofMeal(meal)} que você já me contou, então não contei de novo. Se for de outra refeição, me diz qual.`;
}

export function photoExtrasMessage(meal: MealSlot, extras: readonly ListedItem[]): string {
  return [
    `Essa foto é ${ofMeal(meal)} que você já me contou. Nela vi também:\n${listOf(extras)}`,
    'Comeu junto? Responde "sim" que eu incluo, ou "não" que eu deixo de fora.',
  ].join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function unchangedMealMessage(meal: MealSlot, items: readonly ListedItem[]): string {
  const label = MEAL_SLOT_LABELS[meal].toLowerCase();
  const logged =
    meal === 'SUPPER' ? `Sua ${label} está registrada` : `Seu ${label} está registrado`;
  return [
    `${logged} assim:\n${listOf(items)}`,
    'Me diz o que eu acerto: o alimento e a quantidade certa.',
  ].join(WHATSAPP_BUBBLE_SEPARATOR);
}

export const MERGED_MEAL_NOTE = 'Essa refeição estava contada duas vezes. Deixei um registro só.';

export function queuedMealQuestionMessage(labels: readonly string[]): string {
  return `Anotei também: ${namesOf(labels)}. Assim que você me disser a refeição do registro anterior, eu pergunto a deste.`;
}

export function assumedMealNote(meal: MealSlot): string {
  return `Como não tive sua resposta, coloquei ${inMeal(meal)}, pelo horário em que você mandou. Se foi outra refeição, é só me dizer que eu corrijo.`;
}

export function alreadyLoggedMessage(meal: MealSlot): string {
  return `Isso já está registrado ${inMeal(meal)}. Se faltou alguma coisa, é só me contar.`;
}
