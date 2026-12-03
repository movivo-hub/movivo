import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';

export function staffQueueAlertMessage(kindLabel: string, priorityLabel: string): string {
  return `Novo caso na fila MOVIVO\nTipo: ${kindLabel}\nPrioridade: ${priorityLabel}`;
}

export const BUBBLE_SEPARATOR = WHATSAPP_BUBBLE_SEPARATOR;

const paragraphs = (...parts: string[]) => parts.join('\n\n');

export function confirmationMessage(firstName: string | null): string {
  return paragraphs(
    firstName
      ? `Olá, ${firstName}! Suas respostas foram recebidas com sucesso. 💚`
      : 'Olá! Suas respostas foram recebidas com sucesso. 💚',
    'Agora, vamos preparar seu protocolo de treino e seu plano alimentar, ambos individualizados e personalizados de acordo com seus objetivos, necessidades e preferências.',
    'Em breve, você receberá tudo por aqui.',
  );
}

export function confirmationCareMessage(firstName: string | null = null): string {
  return paragraphs(
    firstName
      ? `${firstName}, recebemos suas respostas. Agradecemos a confiança.`
      : 'Recebemos suas respostas. Agradecemos a confiança.',
    'Por segurança, um profissional vai revisar algumas informações antes de liberar seus protocolos. É um cuidado que a gente tem sempre que algumas respostas pedem um olhar mais próximo.',
    'Assim que estiver tudo certo, avisamos por aqui. Se surgir alguma dúvida nesse meio-tempo, é só responder esta conversa.',
  );
}

export const PHONE_VERIFICATION_TEMPLATE = 'verificacao_numero';

export function phoneVerificationMessage(code: string): string {
  return (
    `Seu código de verificação da MOVIVO é *${code}*.\n` +
    'Ele vale por 10 minutos e confirma que este WhatsApp é seu.\n' +
    'Não compartilhe com ninguém, nem com quem disser ser da MOVIVO.\n' +
    'Se não foi você que pediu, é só ignorar esta mensagem.'
  );
}
