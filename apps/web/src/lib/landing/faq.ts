import { TRIAL_DAYS, LANDING_PLANS, billingCadence, formatBRL, type LandingPlan } from './pricing';
import { RESPONSIBLE_PROFESSIONAL, crefLabel } from './site';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

function plansSentence(plans: readonly LandingPlan[]): string {
  const list = plans
    .map(
      (plan) =>
        `${plan.label.toLowerCase()} por ${formatBRL(plan.totalCents)} ${billingCadence(plan.months)}`,
    )
    .join(', ')
    .replace(/\s/g, ' ');
  return `Os planos disponíveis são: ${list}. Todos incluem o mesmo acompanhamento; o período muda só o valor.`;
}

export function buildFaq(plans: readonly LandingPlan[] = LANDING_PLANS): FaqItem[] {
  return [
    {
      id: 'teste-gratis',
      question: 'Como funciona o teste grátis?',
      answer: `Você usa a MOVIVO por ${TRIAL_DAYS} dias antes de decidir, com o plano completo e o acompanhamento no WhatsApp. Não é preciso cadastrar cartão e não há cobrança automática ao fim do teste: você só paga se escolher continuar.`,
    },
    {
      id: 'aplicativo',
      question: 'A MOVIVO é um aplicativo?',
      answer:
        'Não. A MOVIVO é um acompanhamento de treino e alimentação que acontece no WhatsApp. O plano, o treino do dia e os check-ins abrem em links na própria conversa, sem login e sem baixar nada.',
    },
    {
      id: 'quem-responde',
      question: 'Quem conversa comigo no WhatsApp?',
      answer:
        'Quem conversa com você pelo WhatsApp são os agentes especialistas da MOVIVO, um time de inteligência artificial treinado por profissionais. Eles estão disponíveis a qualquer hora, sempre seguindo a metodologia e as regras definidas por profissionais. Sinais de saúde, dores e situações fora dessas regras seguem para avaliação humana.',
    },
    {
      id: 'profissional',
      question: 'Existe acompanhamento profissional?',
      answer: `Sim. A metodologia e as regras de treino são definidas por profissionais registrados. O responsável técnico é ${RESPONSIBLE_PROFESSIONAL.fullName}, ${RESPONSIBLE_PROFESSIONAL.profession.toLowerCase()}, ${crefLabel(RESPONSIBLE_PROFESSIONAL)}. Casos sensíveis e sinais de saúde passam por avaliação humana.`,
    },
    {
      id: 'tempo',
      question: 'Quanto tempo por dia isso me toma?',
      answer:
        'Além do treino, só mensagens rápidas: abrir o treino do dia, registrar o que fez, mandar a foto da refeição e responder um check-in curto. Se o dia apertar, dá para pedir uma versão mais curta do treino.',
    },
    {
      id: 'pausa',
      question: 'E se eu ficar uns dias sem treinar?',
      answer:
        'Acontece. A MOVIVO percebe quando você some, chama você de volta sem sermão e ajuda a reorganizar a semana para você retomar de onde dá, sem recomeçar do zero.',
    },
    {
      id: 'experiencia',
      question: 'Preciso ter experiência treinando?',
      answer:
        'Não. O plano parte do seu nível atual, da sua rotina e do tempo que você tem. Serve para quem está começando e para quem já treina há anos.',
    },
    {
      id: 'academia',
      question: 'Preciso de academia?',
      answer:
        'Não necessariamente. Na anamnese você informa onde treina (academia completa, academia de condomínio, em casa, ao ar livre ou na pista) e o plano usa o que você tem.',
    },
    {
      id: 'modalidades',
      question: 'Posso escolher a modalidade? E combinar mais de uma?',
      answer:
        'Sim. Você escolhe entre musculação, corrida e HYROX, ou uma combinação entre as modalidades que você quiser praticar, estruturada para que a recuperação e a alimentação façam sentido e trabalhem juntas. Se pratica outro esporte, como futebol ou ciclismo, informe na anamnese: o plano considera essa carga.',
    },
    {
      id: 'nutricao',
      question: 'A nutrição está inclusa?',
      answer:
        'Sim. O plano alimentar e o acompanhamento da alimentação fazem parte da assinatura, sem custo extra. Treino e alimentação são planejados juntos.',
    },
    {
      id: 'adaptacao',
      question: 'O plano muda conforme a minha evolução?',
      answer:
        'Sim. A MOVIVO lê seus registros, check-ins e o que você conta na conversa. Quando a rotina, a disposição ou os resultados pedem, treino e alimentação são ajustados. A cada ciclo, há uma reavaliação e um novo plano.',
    },
    {
      id: 'como-funciona',
      question: 'Como funciona o acompanhamento pelo WhatsApp?',
      answer:
        'Você responde a uma anamnese online e recebe no WhatsApp o seu plano de treino e o seu plano alimentar. No dia a dia, o treino do dia chega por lá, você registra o que fez e as refeições (por foto, áudio ou texto), responde check-ins rápidos e tira dúvidas quando quiser. Toda semana, a sua evolução é revista e o plano é ajustado quando necessário.',
    },
    {
      id: 'preco',
      question: 'Quanto custa?',
      answer: plansSentence(plans),
    },
    {
      id: 'cancelamento',
      question: 'Posso cancelar?',
      answer:
        'Sim, a qualquer momento, em movivo.com.br/conta, sem precisar justificar. Depois de contratar, você também tem 7 dias para desistir com devolução do valor pago, como prevê o Código de Defesa do Consumidor.',
    },
    {
      id: 'saude',
      question: 'A MOVIVO substitui o acompanhamento de um profissional de saúde?',
      answer:
        'Não. A MOVIVO orienta treino e alimentação e não substitui consulta, avaliação ou acompanhamento de profissionais de saúde. É para maiores de 18 anos. Se você tem alguma condição de saúde, converse com um profissional de saúde antes de começar.',
    },
  ];
}
