import { whatsappBold as bold } from '../../core/text/whatsapp-format';

export function dunningMessage(checkoutUrl: string): string {
  return (
    'Oi! Notei que o pagamento da sua assinatura não passou desta vez. 💚 Seu acesso segue ' +
    'liberado por enquanto, quando puder, é só atualizar por aqui: ' +
    checkoutUrl +
    '\nQualquer dúvida, me chama. Você pode cancelar quando quiser, sem burocracia.'
  );
}

export function firstPaymentFailedMessage(checkoutUrl: string): string {
  return (
    'Oi! O pagamento da sua assinatura MOVIVO não foi concluído, então ela ainda não está ' +
    'ativa. Se quiser seguir, é só gerar um novo pagamento por aqui: ' +
    checkoutUrl +
    '\nQualquer dúvida, me chama. Você pode cancelar quando quiser, sem burocracia.'
  );
}

export function paymentConfirmationMessage(cancelUrl: string): string {
  return (
    'Pagamento confirmado 💚 Sua assinatura MOVIVO está ativa e seu acesso continua liberado. ' +
    'Sua orientação de treino segue supervisionada por profissional de Educação Física ' +
    'registrado no CREF. Você pode gerenciar ou cancelar sua assinatura por aqui: ' +
    cancelUrl +
    '\nQualquer dúvida, me chama por aqui.'
  );
}

export function subscriptionAccessMessage(portalUrl: string): string {
  return (
    'Claro! Aqui está o seu link para gerenciar ou cancelar a assinatura MOVIVO, sem burocracia:\n' +
    `${portalUrl}\n\n` +
    'Se precisar de ajuda com qualquer coisa, é só me chamar por aqui. 💚'
  );
}

export function checkoutLinkMessage(checkoutUrl: string): string {
  return (
    'Aqui está um novo link para ativar a sua assinatura MOVIVO:\n' +
    `${checkoutUrl}\n\n` +
    'Você pode cancelar quando quiser, sem burocracia. Continue se movendo. 👊🏼'
  );
}

export type ConversionTouchpoint = 'day7' | 'day10' | 'day13' | 'day14' | 'winback';

export function trialEndedMessage(
  firstName: string,
  checkoutUrl: string,
  cancelUrl: string,
): string {
  return (
    `${bold(firstName)}, seus 7 dias gratuitos com a MOVIVO chegaram ao fim. 💚\n\n` +
    'Para continuar com o acompanhamento MOVIVO, é só ativar sua assinatura:\n' +
    `${checkoutUrl}\n\n` +
    'Você pode cancelar quando quiser, sem burocracia:\n' +
    `${cancelUrl}\n\n` +
    'Continue se movendo. 👊🏼'
  );
}

export function planEndedMessage(
  firstName: string,
  planLabel: string,
  checkoutUrl: string,
  cancelUrl: string,
): string {
  return (
    `${bold(firstName)}, seu plano ${bold(planLabel.toLowerCase())} MOVIVO chegou ao fim. 💚\n\n` +
    'Para continuar com o acompanhamento MOVIVO, é só renovar sua assinatura:\n' +
    `${checkoutUrl}\n\n` +
    'Você pode cancelar quando quiser, sem burocracia:\n' +
    `${cancelUrl}\n\n` +
    'Continue se movendo. 👊🏼'
  );
}

export function winbackMessage(checkoutUrl: string): string {
  return (
    'Vi que seu período de experiência terminou e você decidiu não seguir agora, tudo bem, ' +
    'sem pressão! 🙏 Só pra eu melhorar: o que faltou pra fazer sentido? (preço, tempo, ' +
    'rotina...) Se quiser voltar, o plano que você escolheu continua aqui: ' +
    checkoutUrl +
    '\nDe qualquer forma, valeu por treinar com a gente. 💚'
  );
}
