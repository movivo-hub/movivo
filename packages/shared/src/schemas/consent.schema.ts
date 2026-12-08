import { z } from 'zod';

export const CONSENT_VERSIONS = {
  HEALTH_DATA: 'consent-health-2026-10-v4',
  MARKETING: 'consent-marketing-2026-08-v3',
  TERMS_OF_SERVICE: 'terms-2026-10-v2',
  AI_DISCLOSURE: 'ai-disclosure-2026-10-v2',
  BODY_PHOTOS: 'consent-body-photos-2026-12-v3',
  MENSTRUAL_CYCLE: 'consent-menstrual-cycle-2026-11-v2',
} as const;

export type ConsentTypeWithText = keyof typeof CONSENT_VERSIONS;

export const REVOCABLE_CONSENT_TYPES = [
  'HEALTH_DATA',
  'MARKETING',
  'BODY_PHOTOS',
  'MENSTRUAL_CYCLE',
] as const;
export type RevocableConsentType = (typeof REVOCABLE_CONSENT_TYPES)[number];

export function isRevocableConsent(type: ConsentTypeWithText): type is RevocableConsentType {
  return (REVOCABLE_CONSENT_TYPES as readonly string[]).includes(type);
}

export const RT_CREF_PLACEHOLDER = 'CREF nº ____';

export const HEALTH_DATA_CONSENT_V1 = {
  version: 'consent-health-2026-07-v1',
  title: 'Agora vamos falar da sua saúde',
  body: [
    'Para montar um treino seguro e adaptado a você, precisamos de algumas informações de saúde: histórico de lesões, respostas a um questionário de prontidão para atividade física (PAR-Q) e medicações de uso contínuo, se houver.',
    '**Para que usamos:** exclusivamente para elaborar e adaptar o seu protocolo de treino individualizado.',
    `**Quem acessa:** você e o profissional de Educação Física responsável, registrado no ${RT_CREF_PLACEHOLDER}, que usa inteligência artificial apenas como ferramenta de apoio — **a decisão e a supervisão são sempre do profissional**.`,
    '**Como protegemos:** seus dados de saúde são criptografados e isolados; ninguém fora da equipe responsável tem acesso.',
    '**Por quanto tempo:** mantemos seus dados de saúde enquanto você for cliente e, após o encerramento, pelo prazo necessário para cumprir obrigações legais e para defesa em eventual reclamação (até 5 anos). Depois disso, eles são anonimizados ou eliminados.',
    '**Você no controle:** pode revogar esta autorização quando quiser, sem custo, pelo WhatsApp da MOVIVO ou pelo e-mail do nosso Encarregado de Dados (informado na Política de Privacidade). A revogação interrompe novos tratamentos daqui pra frente.',
  ],
  label:
    'Autorizo a MOVIVO a tratar os meus dados de saúde para a finalidade de elaborar e adaptar o meu treino, conforme descrito acima e na Política de Privacidade.',
  required: true,
} as const;

export const WHATSAPP_OPERATIONAL_NOTICE = {
  id: 'WHATSAPP_OPERATIONAL_NOTICE',
  version: 'aviso-whatsapp-operacional-2026-10-v3',
  title: 'Como a MOVIVO fala com você',
  body: [
    'Seu plano, os links das sessões, os check-ins e a conversa com a MOVIVO acontecem no WhatsApp. É assim que a MOVIVO funciona. Ao continuar, você passa a receber neste número as mensagens necessárias para o serviço funcionar: seu plano de treino e de alimentação, respostas da conversa, check-ins, avisos de segurança, recados dos profissionais responsáveis e informações da sua assinatura.',
    'Essas mensagens não são propaganda e não podem ser desligadas separadamente, porque são necessárias para o serviço funcionar. Novidades e ofertas são diferentes. Na última opção abaixo, você decide se quer recebê-las.',
  ],
} as const;

export const CONSENT_TEXTS = {
  TERMS_OF_SERVICE: {
    version: CONSENT_VERSIONS.TERMS_OF_SERVICE,
    title: null,
    body: [],
    label:
      'Li e aceito os [Termos de Uso](/termos) e a [Política de Privacidade](/privacidade) da MOVIVO.',
    required: true,
  },
  HEALTH_DATA: {
    version: CONSENT_VERSIONS.HEALTH_DATA,
    title: 'Sobre a sua saúde',
    body: [
      'Para montar um plano seguro e adaptado a você, precisamos de informações de saúde: dores atuais (região, intensidade e se estão melhorando ou piorando), lesões e cirurgias, diagnósticos que você já tenha recebido, se você faz acompanhamento com médico ou fisioterapeuta, orientações profissionais de evitar algum movimento ou alimento, alergias e restrições alimentares, medicações de uso contínuo, medidas corporais e as respostas ao questionário de prontidão para atividade física (PAR-Q).',
      '**Para que usamos:** exclusivamente para elaborar, adaptar e acompanhar o seu plano de treino e de alimentação, e para identificar quando o seu caso precisa ser analisado por uma pessoa antes de qualquer ajuste.',
      '**Quem acessa:** você, os profissionais da MOVIVO registrados nos seus conselhos (CREF para treino, CRN para nutrição e CRM para saúde) conforme a área de cada caso, e a equipe técnica estritamente necessária à operação. A inteligência artificial é uma ferramenta de apoio: ela trabalha dentro de regras definidas e publicadas por esses profissionais e pode ajustar o seu plano automaticamente dentro desses limites. **Casos com sinal de segurança, ou fora dessas regras, são sempre analisados por uma pessoa, e você pode pedir revisão humana a qualquer momento.**',
      '**Como protegemos:** seus dados de saúde são criptografados e isolados; ninguém fora da equipe responsável tem acesso.',
      '**Por quanto tempo:** mantemos seus dados de saúde enquanto você for cliente e, após o encerramento, pelo prazo necessário para cumprir obrigações legais e para defesa em eventual reclamação (até 5 anos). Depois disso, eles são anonimizados ou eliminados.',
      '**Você no controle:** pode revogar esta autorização quando quiser, sem custo. No WhatsApp da MOVIVO, envie exatamente “REVOGAR CONSENTIMENTO DE SAÚDE”; ou contate o e-mail do nosso Encarregado de Dados (informado na Política de Privacidade). A revogação interrompe novos tratamentos daqui pra frente e, como o plano individualizado depende desses dados, também interrompe novos ajustes do seu plano.',
    ],
    label:
      'Autorizo a MOVIVO a tratar os meus dados de saúde para elaborar, adaptar e acompanhar o meu plano de treino e de alimentação, conforme descrito acima e na Política de Privacidade.',
    required: true,
  },
  AI_DISCLOSURE: {
    version: CONSENT_VERSIONS.AI_DISCLOSURE,
    title: 'Como o seu plano é feito',
    body: [
      'Seu plano é montado a partir da metodologia escrita por profissionais registrados nos seus conselhos (CREF, CRN e CRM). A inteligência artificial é a ferramenta que aplica essa metodologia ao seu caso, ajusta o plano dentro das regras publicadas por esses profissionais e conversa com você no dia a dia, mas nunca substitui o profissional.',
      'Sempre que as suas respostas indicarem que o seu caso precisa de um olhar humano, ou quando algo estiver fora das regras publicadas, nenhum ajuste é feito automaticamente: um profissional analisa antes. Você pode pedir revisão humana de qualquer orientação. A MOVIVO não faz diagnóstico e não substitui avaliação médica.',
    ],
    label:
      'Estou ciente de que a MOVIVO usa inteligência artificial como ferramenta, dentro de regras definidas por profissionais registrados, e de que posso pedir revisão humana.',
    required: true,
  },
  MARKETING: {
    version: CONSENT_VERSIONS.MARKETING,
    title: null,
    body: [],
    label:
      'Quero receber novidades, conteúdos e condições especiais da MOVIVO pelo WhatsApp e por e-mail. Isso é opcional, e posso cancelar quando quiser.',
    required: false,
  },
  BODY_PHOTOS: {
    version: CONSENT_VERSIONS.BODY_PHOTOS,
    title: 'Sobre as fotos do seu corpo',
    body: [
      'As fotos do corpo (frente, lados e costas) são opcionais. Elas servem para acompanhar a sua evolução de um ciclo para o outro, para uma estimativa visual da composição corporal, sempre em faixa e com margem de erro, nunca como diagnóstico, e para mostrar essa evolução a você no seu relatório mensal.',
      '**Ninguém da equipe vê as suas fotos.** A análise é feita por inteligência artificial com visão computacional. Os profissionais da MOVIVO recebem só o resultado em texto, como a faixa estimada e a comparação com o ciclo anterior, nunca a imagem.',
      '**No seu relatório mensal:** depois que você enviar fotos numa reavaliação, o relatório de evolução que você recebe pelo WhatsApp mostra a primeira foto e a mais recente de cada posição, lado a lado. O relatório vai só para o seu número e é montado na hora em que é enviado ou aberto: a MOVIVO não guarda uma cópia dele. A entrega passa pelo WhatsApp e pelo serviço que a MOVIVO contrata para enviar as mensagens, como as nossas conversas.',
      '**Como protegemos:** as fotos são criptografadas assim que chegam. Para a análise, elas são processadas por um fornecedor de inteligência artificial contratado pela MOVIVO, que pode processar os dados fora do Brasil, com as salvaguardas descritas na Política de Privacidade. As fotos nunca são usadas em divulgação nem compartilhadas para outros fins.',
      '**Por quanto tempo:** enquanto você mantiver esta autorização. Se você revogar, as fotos são apagadas na hora. Ao encerrar a conta, valem os prazos da Política de Privacidade.',
      '**Você no controle:** pode autorizar ou revogar quando quiser, sem custo, no próprio formulário de reavaliação, pelo WhatsApp da MOVIVO ou pelo e-mail do nosso Encarregado de Dados (informado na Política de Privacidade). A revogação apaga todas as fotos do corpo que você já enviou e impede novas análises. Não autorizar não muda nada no seu plano.',
    ],
    label:
      'Autorizo a MOVIVO a guardar as fotos do meu corpo, a analisá-las por inteligência artificial e a mostrá-las no meu relatório mensal para acompanhar a minha evolução, conforme descrito acima e na Política de Privacidade.',
    required: false,
  },
  MENSTRUAL_CYCLE: {
    version: CONSENT_VERSIONS.MENSTRUAL_CYCLE,
    title: 'Sobre o acompanhamento do seu ciclo menstrual',
    body: [
      'O acompanhamento do ciclo menstrual é opcional. Quando você conta pelo WhatsApp que a sua menstruação começou, guardamos a data para entender como você se sente ao longo do ciclo e adaptar intensidade, recuperação e alimentação ao que você relatar.',
      '**Lembretes de autocuidado:** com as datas registradas, estimamos pelo calendário as fases do seu ciclo e enviamos, pelo WhatsApp, lembretes e recomendações de autocuidado: quando a menstruação está perto de chegar, o período em que a tensão pré-menstrual é mais comum, a janela fértil estimada e quando a menstruação parece atrasada. São estimativas pelo calendário, não uma avaliação médica, e a janela fértil estimada não serve como método para evitar nem para planejar gravidez.',
      '**Quem acessa:** você e os profissionais da MOVIVO responsáveis pelo seu acompanhamento. A inteligência artificial usa essa informação como ferramenta de apoio, dentro das regras publicadas pelos profissionais.',
      '**Como protegemos:** as datas são criptografadas e nunca são compartilhadas com terceiros nem usadas em divulgação.',
      '**Por quanto tempo:** enquanto você for cliente e mantiver esta autorização.',
      '**Você no controle:** pode revogar quando quiser, sem custo. No WhatsApp da MOVIVO, envie exatamente “REVOGAR CICLO”. A revogação apaga as datas registradas e interrompe novos registros e os lembretes.',
    ],
    label:
      'Autorizo a MOVIVO a registrar as datas do meu ciclo menstrual para adaptar o meu acompanhamento e me enviar lembretes de autocuidado, conforme descrito acima e na Política de Privacidade.',
    required: false,
  },
} as const;

export const REQUIRED_CONSENT_TYPES = (Object.keys(CONSENT_TEXTS) as ConsentTypeWithText[]).filter(
  (type) => CONSENT_TEXTS[type].required,
);

export const recordConsentSchema = z.object({
  type: z.enum(['HEALTH_DATA', 'MARKETING', 'TERMS_OF_SERVICE', 'AI_DISCLOSURE', 'BODY_PHOTOS']),
  version: z.string().min(1).max(40),
  accepted: z.boolean(),
});

export type RecordConsentInput = z.infer<typeof recordConsentSchema>;

export const recordConsentsSchema = z.object({
  consents: z.array(recordConsentSchema).min(1).max(5),
});

export type RecordConsentsInput = z.infer<typeof recordConsentsSchema>;

export const photoConsentInputSchema = z.object({
  accepted: z.boolean(),
  version: z.string().min(1).max(40),
});

export type PhotoConsentInput = z.infer<typeof photoConsentInputSchema>;
