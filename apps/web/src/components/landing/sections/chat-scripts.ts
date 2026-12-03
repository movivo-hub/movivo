import { movivoAssets } from '@/lib/landing/assets';

import type { ChatItem } from '../ui/whatsapp';

const TRAINING_PDF = 'protocolo-de-treino-ana-souza.pdf';
const NUTRITION_PDF = 'plano-alimentar-ana-souza.pdf';
const LINK = 'movivo.com.br/hoje/k7Q2';
const FROM = 'Leg press 45°';
const TO = 'Agachamento búlgaro';

const PF_PHOTO = {
  kind: 'image',
  from: 'you',
  src: movivoAssets.photos.lunch,
  alt: 'Foto do almoço: arroz integral, frango grelhado, beterraba, legumes cozidos e salada',
  caption: 'almoço',
} as const;

const FOOD_LOG: readonly ChatItem[] = [
  {
    kind: 'text',
    from: 'movivo',
    time: '12:49',
    text: 'Registrei seu almoço:\n- 130 g de arroz integral\n- 150 g de peito de frango grelhado\n- 70 g de beterraba cozida\n- 60 g de cenoura cozida\n- 50 g de chuchu cozido\n- 40 g de alface\n\nEssa refeição teve:\nCalorias: 454 kcal\nProteínas: 54 g\nCarboidratos: 46 g\nGorduras: 5 g',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '12:49',
    text: 'Hoje até agora: 1.018 kcal (meta ~2.100) · 86 g de proteína (meta 130)',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '12:49',
    text: 'As porções são estimadas pela foto: se algo não bate, me diga que eu corrijo.',
  },
];

const PROTOCOLS_READY: readonly ChatItem[] = [
  {
    kind: 'text',
    from: 'movivo',
    time: '18:40',
    text: 'Ana, seu protocolo de treino e dieta estão prontos.\n\nSe algo não combinar com a sua rotina ou preferências pessoais, é só nos avisar que a gente faz os ajustes para você.',
  },
  {
    kind: 'doc',
    from: 'movivo',
    time: '18:40',
    fileName: TRAINING_PDF,
    meta: '6 páginas · PDF · 248 kB',
    caption: '*Protocolo de treino*: sua semana e cada sessão em detalhe.',
  },
  {
    kind: 'doc',
    from: 'movivo',
    time: '18:40',
    fileName: NUTRITION_PDF,
    meta: '5 páginas · PDF · 214 kB',
    caption: '*Protocolo alimentar*: metas do dia, refeições e orientações.',
  },
];

export const HERO_CHAT: readonly ChatItem[] = [
  { kind: 'day', label: 'Ontem' },
  ...PROTOCOLS_READY,
  {
    kind: 'text',
    from: 'you',
    time: '18:52',
    text: 'Amei! Só uma coisa: na minha academia o leg press vive ocupado. Dá pra trocar?',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '18:52',
    text: `Posso trocar ${FROM} por ${TO}. Você quer fazer essa troca só no treino de hoje, ou quer que eu atualize o seu protocolo com essa substituição?`,
  },
  { kind: 'text', from: 'you', time: '18:53', text: 'Atualiza o protocolo, por favor' },
  {
    kind: 'text',
    from: 'movivo',
    time: '18:53',
    text: `Combinado! A troca de ${FROM} por ${TO} no seu protocolo passa por uma checagem rápida da equipe e, em poucos minutos, te envio o protocolo atualizado.`,
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '18:58',
    text: `Pronto! Troquei ${FROM} por ${TO} no seu protocolo. Aqui está o treino atualizado: ${LINK}`,
  },
  {
    kind: 'doc',
    from: 'movivo',
    time: '18:58',
    fileName: TRAINING_PDF,
    meta: '6 páginas · PDF · 249 kB',
    caption: '*Protocolo de treino atualizado*: substitui a versão anterior.',
  },
  { kind: 'day', label: 'Hoje' },
  { ...PF_PHOTO, time: '12:48' },
  ...FOOD_LOG,
];

export const PLAN_DELIVERED_CHAT: readonly ChatItem[] = [
  { kind: 'day', label: 'Hoje' },
  ...PROTOCOLS_READY,
];

export const DAILY_CHAT: readonly ChatItem[] = [
  { kind: 'day', label: 'Hoje' },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:02',
    text: 'Bom dia, *Ana*! Hoje no seu plano: *Força A · Empurrar*.',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:02',
    text: `Abra aqui para ver o treino e registrar quando terminar: ${LINK}`,
  },
  { ...PF_PHOTO, time: '12:48' },
  ...FOOD_LOG.slice(0, 2),
];

export const ADJUST_CHAT: readonly ChatItem[] = [
  { kind: 'day', label: 'Hoje' },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:02',
    text: 'Bom dia, *Ana*! Hoje no seu plano: *Força A · Empurrar*.',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:02',
    text: 'Se o dia apertou, tudo bem: conta pra gente e a gente ajusta a semana.',
  },
  {
    kind: 'text',
    from: 'you',
    time: '07:14',
    text: 'Hoje só tenho uns 30 min 😩 dá pra encurtar?',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:14',
    text: `Combinado: o treino de hoje (Força A · Empurrar) ficou em cerca de 30 min, mantendo o que mais importa. Abra aqui: ${LINK}`,
  },
];

export const MEAL_ADAPT_CHAT: readonly ChatItem[] = [
  { kind: 'day', label: 'Hoje' },
  {
    kind: 'text',
    from: 'you',
    time: '07:10',
    text: 'acabou o ovo aqui 😅 o que eu como no café?',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:10',
    text: 'Sem problema! O que você tem em casa agora?',
  },
  {
    kind: 'text',
    from: 'you',
    time: '07:11',
    text: 'pão francês, queijo branco, iogurte natural e banana',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:11',
    text: 'Dá pra montar um café equivalente com o que você tem. Fica assim:',
  },
  {
    kind: 'text',
    from: 'movivo',
    time: '07:11',
    text: '- 50 g de pão francês\n- 40 g de queijo minas frescal\n- 170 g de iogurte natural\n- 90 g de banana\n≈ 449 kcal · 19 g de proteína · 61 g de carboidrato · 15 g de gordura',
  },
];
