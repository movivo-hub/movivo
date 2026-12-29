import { CHAT_REPLY, FIXED_CHAT_REPLY_KINDS, paceClock, type FixedChatReply } from '@movivo/shared';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { addDays } from '../planning/calc/week-planner';
import type { StudentLinks } from '../training/training-link.service';
import type { LoggedWorkout } from '../training/workout-log';

export const EMERGENCY_MESSAGE =
  'O que você descreveu pode ser sério. Pare qualquer atividade agora e procure atendimento médico imediatamente (SAMU 192 ou o pronto-socorro mais próximo). Já avisei a equipe de profissionais da MOVIVO e vamos falar com você assim que possível.';

export const FORBIDDEN_TOPIC_MESSAGE =
  'Esse é um assunto que eu não trato por aqui, tudo bem? O meu foco é cuidar do seu treino, da sua alimentação, dos seus hábitos e dos seus objetivos. Me conta: como posso te ajudar com isso hoje?';

export const ESCALATED_MESSAGE =
  'Isso eu prefiro deixar com a equipe de profissionais da MOVIVO. Já encaminhei o seu caso com tudo que você contou, e eles retornam por aqui. Enquanto isso, vá com calma e priorize como você se sente.';

export const TECHNICAL_HOLD_MESSAGE =
  'Quero te responder isso com cuidado e não consegui fechar a resposta agora. A equipe da MOVIVO já está com a sua pergunta e te responde por aqui em breve.';

export const HUMAN_REVIEW_MESSAGE =
  'Combinado: pedi a revisão de uma pessoa da equipe de profissionais da MOVIVO. Ela vai olhar o que foi decidido e o motivo, e responde por aqui. Até lá, as mudanças automáticas no seu plano ficam em espera.';

export const TEAM_CONTACT_MESSAGE =
  'Que bom que você topou. Já avisei a equipe da MOVIVO: uma pessoa vai conversar com você por aqui, com calma e sem julgamento. Enquanto isso, sigo aqui com você.';

export const ALLERGY_EMERGENCY_MESSAGE =
  'Isso pode ser uma reação alérgica e merece atenção agora. Pare de comer o que causou, não treine e, se você tem um remédio para alergia indicado pelo seu médico, use como ele orientou. Se a garganta fechar, a voz mudar, os lábios ou a língua incharem, faltar ar ou você sentir tontura, ligue para o SAMU (192) ou vá ao pronto-socorro imediatamente. Já avisei a equipe da MOVIVO. Me conta como você está agora?';

export function allergenLoggedMessage(allergen: string): string {
  return `Atenção: na sua anamnese você contou que tem alergia a ${allergen}. Se aparecer qualquer sintoma (coceira, inchaço na boca, nos lábios ou na garganta, manchas na pele, falta de ar ou tontura), procure atendimento imediatamente, pelo SAMU (192) ou no pronto-socorro.`;
}

export const MENTAL_DISTRESS_MESSAGE =
  'Obrigado por confiar isso a mim. O que você está sentindo importa, e você não precisa passar por isso sem apoio. Se estiver em risco agora, ligue para o SAMU (192). Para conversar com alguém a qualquer hora, o CVV atende de graça pelo 188 ou pelo chat em cvv.org.br. Já avisei a equipe da MOVIVO, e eu continuo por aqui.';

export const EATING_CARE_MESSAGE =
  'Obrigado por confiar isso a mim. Dá para sentir que não está sendo fácil, e você não precisa lidar com isso só. Já avisei a equipe da MOVIVO, e uma pessoa da equipe pode conversar com você por aqui, com calma e sem julgamento. É só me dizer que você quer. Enquanto isso, eu continuo aqui.';

export function bloodPressureMessage(bp: { systolic: number; diastolic: number }): string {
  const value = `${bp.systolic} por ${bp.diastolic}`;
  const warning =
    'Se tiver dor de cabeça forte, dor no peito, falta de ar, visão embaçada, tontura ou fraqueza, ligue para o SAMU (192) ou vá ao pronto-socorro.';
  if (bp.systolic >= 180 || bp.diastolic >= 110) {
    return `${value} é uma pressão muito alta. Não treine hoje. Sente, descanse 5 minutos e meça de novo. Se continuar nesse nível, procure atendimento hoje mesmo. ${warning}`;
  }
  if (bp.systolic >= 160 || bp.diastolic >= 100) {
    return `${value} está bem acima do ideal. Hoje é melhor não treinar: descanse, meça de novo em repouso e fale com o médico que acompanha a sua pressão ainda esta semana. ${warning}`;
  }
  return `${value} está um pouco acima do ideal (até 13 por 8,5). Se você está sem sintomas e tomou o remédio como de costume, dá para treinar em intensidade leve a moderada: evite esforço máximo e não prenda a respiração nas séries. Meça de novo depois do treino e leve esses valores ao seu médico. ${warning}`;
}

export const PAIN_MESSAGE =
  'Obrigado por contar. Por segurança, vamos com calma: evite o movimento que provoca a dor até a equipe avaliar. Avisei os profissionais da MOVIVO e eles retornam por aqui. Se a dor piorar ou aparecer outro sintoma, procure atendimento.';

export const OUT_OF_SCOPE_MESSAGE =
  'Esse assunto foge do que eu acompanho por aqui. Posso te ajudar com treino (de qualquer modalidade), alimentação, hábitos, sono, recuperação e bem-estar. Me conta como estão os treinos ou o que você quer ajustar na sua rotina.';

export const greetingMessage = ({ name, article }: { name: string; article: 'a' | 'o' }) =>
  `Oi! Aqui é ${article} ${name}, assistente de IA da MOVIVO, com a equipe de profissionais por trás. Posso ajustar o seu treino, a semana ou a alimentação, ou tirar uma dúvida. Como posso ajudar?`;

export function sessionMovedMessage(
  moved: { title: string; day: string },
  swapped: { title: string; day: string } | null,
): string {
  const rest = swapped ? ` e ${swapped.title} foi para ${swapped.day}` : '';
  const link =
    moved.day === 'hoje'
      ? ' O link de hoje já abre esse treino.'
      : ' O resto da semana continua igual.';
  return `Fechado! ${moved.title} ficou para ${moved.day}${rest}.${link}`;
}

export function noFreeDayMessage(moving: string, occupant: string, day: string): string {
  return `O treino marcado para ${day} é ${occupant}, e não sobra outro dia livre nesta semana. Qual você prefere fazer nesse dia: ${moving} ou ${occupant}?`;
}

export function sessionRestoredMessage(
  title: string,
  day: string,
  replaced: string | null,
): string {
  const swap = replaced ? ` No lugar dele, ${replaced} sai desta semana.` : '';
  const link = day === 'hoje' ? ' O link de hoje já abre esse treino.' : '';
  return `Fechado! ${title} tinha ficado de fora desta semana e voltou para ${day}.${swap}${link}`;
}

export function confirmAvailabilityMessage(days: string): string {
  return `Pelo que entendi, nesta semana você pode treinar ${days}. Posso reorganizar os treinos nesses dias? Responda *sim* ou me diga os dias certos.`;
}

export const AVAILABILITY_KEPT_MESSAGE =
  'Tudo bem, deixei a sua semana como estava. Se quiser mudar só um treino de dia, é só me dizer qual e para quando.';

export const SCHEDULE_PROPOSAL_KEPT_MESSAGE = 'Tudo bem, deixei os seus treinos como estavam.';

export const SCHEDULE_PROPOSAL_STALE_MESSAGE =
  'A sua semana mudou desde que te perguntei, então não mexi em nada. Me conta de novo o que você quer mudar?';

export const SESSIONS_ON_SAME_DAY_MESSAGE =
  'Há mais de um treino nesse dia, então nenhum mudou de lugar.';

export const NO_SESSION_THAT_DAY_MESSAGE = 'Não há treino marcado nesse dia.';

export function dayTakenMessage(title: string, day: string): string {
  return `O dia pedido (${day}) já tem ${title}, então nenhum treino mudou de lugar.`;
}

export const PHOTO_CHECK_DISCARDED_MESSAGE =
  'Tudo bem, deixei isso de fora. Se faltou alguma coisa, é só me contar o que você comeu.';

export const SHORT_GREETING_MESSAGE = 'Oi! Como posso te ajudar hoje?';

export interface OpenWorkout {
  id: string;
  title: string | null;
  performedOn: string;
}

export function workoutOpenMessage(open: OpenWorkout, today: string): string {
  return `Seu treino ${openWorkoutName(open, today)} ficou aberto no link. Quanto tempo ele durou? Eu fecho por aqui para você.`;
}

export function workoutAbandonedMessage(open: OpenWorkout, today: string): string {
  return `Tudo bem, marquei o treino ${openWorkoutName(open, today)} como não feito, sem contar como treino. Quando quiser, me diz como seguimos.`;
}

export function workoutClosedMessage(open: OpenWorkout, today: string, minutes: number): string {
  return `Pronto, fechei o seu treino ${openWorkoutName(open, today)} com ${minutes} minutos. Já já chega o retorno do treino por aqui.`;
}

export const FALLBACK_MESSAGE = 'Recebi sua mensagem e já te respondo.';

const FIXED_CHAT_REPLIES: Readonly<Record<FixedChatReply, string>> = {
  FIXED_ESCALATED: ESCALATED_MESSAGE,
  FIXED_TECHNICAL: TECHNICAL_HOLD_MESSAGE,
  FIXED_FALLBACK: FALLBACK_MESSAGE,
  FIXED_FORBIDDEN_TOPIC: FORBIDDEN_TOPIC_MESSAGE,
};

export function chatReplySource(reply: string): FixedChatReply | typeof CHAT_REPLY {
  return (
    FIXED_CHAT_REPLY_KINDS.find((kind) => reply.includes(FIXED_CHAT_REPLIES[kind])) ?? CHAT_REPLY
  );
}

const WEEKDAY_NAMES: Record<string, string> = {
  MON: 'segunda',
  TUE: 'terça',
  WED: 'quarta',
  THU: 'quinta',
  FRI: 'sexta',
  SAT: 'sábado',
  SUN: 'domingo',
};

export function weekdayName(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][day] ?? '';
}

export function weekdayList(weekdays: readonly string[]): string {
  const names = weekdays.map((d) => WEEKDAY_NAMES[d] ?? d);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
}

const capitalizeFirst = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);

export function rescheduledMessage(
  items: readonly { title: string; date: string }[],
  dropped: readonly string[],
): string {
  const lines = items
    .map((i) => `- ${capitalizeFirst(weekdayName(i.date))}: ${i.title}`)
    .join('\n');
  const plural = dropped.length > 1;
  const out = dropped.length
    ? `${WHATSAPP_BUBBLE_SEPARATOR}${dropped.join(' e ')} não ${plural ? 'couberam' : 'coube'} nesta semana e ${plural ? 'ficaram' : 'ficou'} de fora. Sem problema: a gente segue do que dá.`
    : '';
  return `Fechado! Reorganizei a sua semana:\n${lines}${out}`;
}

export const NOTHING_TO_MOVE_MESSAGE =
  'Já vi aqui: o seu plano continua cabendo nessa agenda, não precisei mudar nada.';

export function shortenedMessage(
  title: string,
  minutes: number,
  link: string,
  requestedMinutes: number,
): string {
  const base = `Combinado: o treino de hoje (${title}) ficou em cerca de ${minutes} min, mantendo o que mais importa.`;
  const limit =
    minutes > requestedMinutes
      ? ` Esse é o máximo que consigo encurtar sozinho; se ainda não couber, é só me avisar que a equipe avalia.`
      : '';
  return `${base}${limit} Abra aqui: ${link}`;
}

export const ALREADY_FITS_MESSAGE = 'O treino de hoje já cabe nesse tempo, pode seguir como está.';

export function swappedMessage(
  from: string,
  to: string,
  scope: 'NEXT_SESSION' | 'PLAN',
  why: string,
): string {
  const when = scope === 'PLAN' ? 'no seu plano' : 'só no próximo treino';
  return `Troquei ${from} por ${to} ${when}. ${why}`;
}

export function swapScopeQuestion(from: string, to: string): string {
  return `Posso trocar ${from} por ${to}. Você quer fazer essa troca só no próximo treino, ou quer que eu atualize o seu protocolo com essa substituição?`;
}

export function swapTodayMessage(from: string, to: string, why: string): string {
  return `Combinado! No próximo treino, faça ${to} no lugar de ${from}. ${why} O seu protocolo continua como está.`;
}

export const SWAP_DECLINED_MESSAGE = 'Tudo bem, deixei o seu treino como está.';

export function swapQueuedMessage(from: string, to: string): string {
  return `Combinado! A troca de ${from} por ${to} no seu protocolo passa por uma checagem rápida da equipe e, em poucos minutos, te envio o protocolo atualizado.`;
}

export function swapPendingReviewMessage(from: string, to: string): string {
  return `Anotei a troca de ${from} por ${to} no seu protocolo. Um profissional da MOVIVO precisa revisar antes; assim que liberar, te envio o protocolo atualizado.`;
}

export function swapReleasedMessage(from: string, to: string, link: string): string {
  return `Pronto! Troquei ${from} por ${to} no seu protocolo. Aqui está o treino atualizado: ${link}`;
}

export const SWAP_REJECTED_MESSAGE =
  'A equipe avaliou a troca que você pediu e, por enquanto, o exercício continua como está no seu protocolo. Se quiser, me diga outro exercício que incomoda.';

export function protocolAmendedMessage(kind: 'TRAINING' | 'NUTRITION', link: string): string {
  const what = kind === 'TRAINING' ? 'o seu plano de treino' : 'o seu plano alimentar';
  return `A equipe da MOVIVO atualizou ${what}. Veja como ficou: ${link}`;
}

export const SWAP_NOT_FOUND_MESSAGE =
  'Qual exercício você quer trocar? Me diga o nome como aparece no seu treino.';

const listOf = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1] ?? ''}`;

export function swapNotInPlanMessage(
  mention: string,
  next: { title: string; names: readonly string[] } | null,
): string {
  if (!next || next.names.length === 0) {
    return `Não encontrei ${mention} no seu plano, e você não tem treino de musculação marcado nos próximos dias. Quando tiver, me diga o nome do exercício como aparece no treino.`;
  }
  return `Não encontrei ${mention} no seu plano atual. No seu próximo treino (${next.title}) você tem: ${listOf(next.names)}. Qual deles você quer trocar?`;
}

export function swapWhichMessage(names: readonly string[]): string {
  return `No seu treino tem ${listOf(names)}. Qual deles você quer trocar?`;
}

export function swapRequestedRefusedMessage(
  requested: string,
  why: 'UNSAFE' | 'DIFFERENT_MUSCLE' | 'NOT_FOUND',
  from: string,
): string {
  if (why === 'UNSAFE')
    return `${requested} não é uma boa opção para você agora, pelo que você contou na anamnese (lesões, local ou nível de treino).`;
  if (why === 'DIFFERENT_MUSCLE')
    return `${requested} trabalha outra musculatura e não manteria o estímulo de ${from}.`;
  return `Não tenho ${requested} na nossa base de exercícios.`;
}

export const SWAP_NO_EQUIVALENT_MESSAGE =
  'Não encontrei um equivalente seguro para esse exercício. Deixei com a equipe de profissionais da MOVIVO, que retorna por aqui.';

export const FOOD_CLARIFICATION_FALLBACK =
  'Não entendi bem o que você comeu. Pode me dizer os alimentos e, se souber, a quantidade?';

export const FOOD_QUERY_CLARIFICATION =
  'De qual alimento ou refeição você quer saber? Me diga o que é e, se souber, a quantidade.';

export const NO_SESSION_TODAY_MESSAGE =
  'Hoje você não tem treino marcado no plano, então não há o que encurtar.';

export function linkMessage({ day, reassessment, checkIn }: StudentLinks): string {
  return [
    `Aqui está o seu link: ${day}`,
    reassessment &&
      `A reavaliação do fim do ciclo também está aberta, leva uns 5 minutos: ${reassessment}`,
    checkIn && `O check-in da semana também está aberto, leva uns 3 minutos: ${checkIn}`,
  ]
    .filter(Boolean)
    .join(WHATSAPP_BUBBLE_SEPARATOR);
}

export function workoutReportMessage(link: string): string {
  return `Que bom que você contou! Registre aqui com as suas cargas, leva um minuto: ${link}`;
}

function trainedDay(date: string, today: string): string {
  if (date === today) return 'de hoje';
  if (date === addDays(today, -1)) return 'de ontem';
  return `do dia ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

export function openWorkoutName({ title, performedOn }: OpenWorkout, today: string): string {
  return `${trainedDay(performedOn, today)}${title ? ` (${title})` : ''}`;
}

const kilometers = (meters: number): string =>
  `${(meters / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km`;

function missingEffort({ minutes, rpe }: Pick<LoggedWorkout, 'minutes' | 'rpe'>): string {
  const effort = 'de 0 a 10, quanto foi puxado?';
  if (minutes === null) {
    return rpe === null ? ` Quanto tempo durou e, ${effort}` : ' Quanto tempo durou?';
  }
  return rpe === null ? ` ${capitalizeFirst(effort)}` : '';
}

export function workoutLoggedMessage(logged: LoggedWorkout, today: string): string {
  const { title, performedOn, partial, minutes, rpe, metrics, known, moved, stillPlanned } = logged;
  const { distanceMeters, avgPaceSecondsPerKm: pace } = metrics ?? {};
  const day = trainedDay(performedOn, today);
  const workout = title
    ? `o seu treino ${day} (${title})`
    : `o seu treino por conta própria ${day}`;
  const numbers = [
    distanceMeters ? kilometers(distanceMeters) : null,
    minutes === null ? null : `${minutes} minutos`,
    pace ? `ritmo de ${paceClock(pace)} por km` : null,
    rpe === null ? null : `esforço ${rpe} de 10`,
  ].filter(Boolean);
  return [
    known ? `${capitalizeFirst(workout)} está registrado` : `Registrei ${workout}`,
    partial ? ' como feito em parte' : '',
    numbers.length > 0 ? `: ${numbers.join(', ')}.` : '.',
    moved ? ` ${moved.title} passou para ${weekdayName(moved.to)}.` : '',
    stillPlanned ? ` ${stillPlanned}, marcado para hoje, continua na sua agenda.` : '',
    missingEffort(logged),
  ].join('');
}

export const UNREADABLE_PRINT_MESSAGE =
  'Não consegui ler os números desse print. Me conta qual foi o treino, quanto tempo durou e, se tiver, a distância, que eu registro por aqui.';
export const CHECK_PRINT_MESSAGE =
  'Se eu li algum número errado no print, me conta o certo que eu corrijo.';

export function oldPrintMessage(date: string): string {
  return `Vi pelo print que esse treino é do dia ${date.slice(8, 10)}/${date.slice(5, 7)}, então não registrei na sua semana. Se foi em outro dia, me conta quando foi.`;
}

export const ASK_AVAILABLE_DAYS_MESSAGE = 'Em quais dias você consegue treinar nesta semana?';

export const NO_NUTRITION_PLAN_MESSAGE =
  'Você ainda não tem um plano alimentar ativo por aqui. Assim que ele estiver pronto, eu consigo sugerir opções de refeição dentro dele.';

export function askMealMessage(labels: readonly string[]): string {
  return `Para qual refeição você quer a sugestão? No seu plano: ${labels.join(', ')}.`;
}

export const MEAL_SUGGESTION_FAILED_MESSAGE =
  'Não consegui fechar as quantidades dessa refeição agora. Me diga o alimento que você quer usar e mais ou menos quanto (ex.: "uma concha de lentilha") que eu calculo com você.';

interface MealOption {
  items: readonly { name: string; grams: number }[];
}

export function mealFromPlanMessage(meal: string, options: readonly MealOption[]): string {
  if (options.length === 0) return MEAL_SUGGESTION_FAILED_MESSAGE;
  const lines = options.map(
    ({ items }) => `- ${items.map(({ name, grams }) => `${grams} g de ${name}`).join(', ')}`,
  );
  return `Não consegui montar uma combinação nova agora, mas estas do seu plano já servem para ${meal.toLowerCase()}:\n${lines.join('\n')}\nSe faltar algum desses alimentos, me conta o que você tem aí que eu ajusto com você.`;
}

export const MEAL_SUGGESTION_UNCOUNTED_NOTE =
  'Essas quantidades são uma referência: não consegui fechar as calorias exatas dessa combinação agora. Se comer, me conta que eu registro certinho.';

export const RECIPE_FAILED_MESSAGE =
  'Não consegui fechar as quantidades dessa receita agora. Me diga o prato e para qual refeição você quer, que eu monto com você na medida do seu plano.';

export const RECIPE_CLOSE_ENOUGH_NOTE =
  'Esse prato não fecha certinho a refeição, mas essa é a versão que chega mais perto. Se comer, me conta que eu registro e ajusto o resto do dia com você.';

export const ASK_WATER_AMOUNT_MESSAGE = 'Quanto de água foi? Pode dizer em ml, copos ou garrafas.';

export const ASK_START_DAY_MESSAGE =
  'Combinado! Me diz em que dia você vai começar, que eu já deixo tudo pronto para esse dia.';

export function startDateMessage(day: string): string {
  return `Combinado, a gente começa ${day}. Até lá não vou te cobrar treino, e o seu calendário continua como está. Se quiser mudar algum treino de dia, é só me dizer.`;
}

export function slotPreferenceMessage(slot: string): string {
  return `Anotado: você prefere treinar ${slot}. O treino continua o mesmo e o link do dia chega no horário de sempre, então é só fazer no período que for melhor para você.`;
}
