import { legalReleaseMatchesConsent } from '@/lib/legal-release';

export const SECTION_IDS = {
  top: 'topo',
  problem: 'o-problema',
  solution: 'a-solucao',
  howItWorks: 'como-funciona',
  whatsapp: 'whatsapp',
  modalities: 'modalidades',
  nutrition: 'nutricao',
  followUp: 'acompanhamento',
  audience: 'para-quem',
  pricing: 'planos',
  trust: 'quem-esta-por-tras',
  faq: 'perguntas-frequentes',
  finalCta: 'comecar',
} as const;

export const PRICING_HASH = `#${SECTION_IDS.pricing}`;

export const NAV_LINKS = [
  { label: 'Como funciona', href: `#${SECTION_IDS.howItWorks}` },
  { label: 'Modalidades', href: `#${SECTION_IDS.modalities}` },
  { label: 'Nutrição', href: `#${SECTION_IDS.nutrition}` },
  { label: 'Planos', href: PRICING_HASH },
] as const;

export const FOOTER_COLUMNS = [
  {
    title: 'Produto',
    links: [
      { label: 'Como funciona', href: `#${SECTION_IDS.howItWorks}` },
      { label: 'Pelo WhatsApp', href: `#${SECTION_IDS.whatsapp}` },
      { label: 'Planos', href: PRICING_HASH },
      { label: 'Perguntas frequentes', href: `#${SECTION_IDS.faq}` },
    ],
  },
  {
    title: 'Acompanhamento',
    links: [
      { label: 'Modalidades', href: `#${SECTION_IDS.modalities}` },
      { label: 'Nutrição integrada', href: `#${SECTION_IDS.nutrition}` },
      { label: 'Acompanhamento contínuo', href: `#${SECTION_IDS.followUp}` },
    ],
  },
  {
    title: 'MOVIVO',
    links: [
      { label: 'Para quem é', href: `#${SECTION_IDS.audience}` },
      { label: 'Quem está por trás', href: `#${SECTION_IDS.trust}` },
    ],
  },
] as const;

export const SOCIAL = {
  instagram: { handle: '@movivo.club', url: 'https://www.instagram.com/movivo.club/' },
} as const;

export const LEGAL_LINKS: { terms: string | null; privacy: string | null } = {
  terms: legalReleaseMatchesConsent ? '/termos' : null,
  privacy: legalReleaseMatchesConsent ? '/privacidade' : null,
};

export const CONTACT_URL: string | null = 'https://ig.me/m/movivo.club';

export interface Credential {
  area: string;
  degree: string;
  inProgress?: boolean;
}

export interface ResponsibleProfessional {
  name: string;
  fullName: string;
  role: string;
  position: string;
  profession: string;
  crefNumber: string | null;
  summary: string;
  tagline: string;
  bio: string;
  education: readonly Credential[];
  specialization: readonly Credential[];
  practice: { years: string; label: string; text: string };
  sport: readonly string[];
  teaching: string;
  motto: string;
  pillars: readonly string[];
  pillarsNote: string;
}

export const RESPONSIBLE_PROFESSIONAL: ResponsibleProfessional = {
  name: 'Leonardo',
  fullName: 'Leonardo Rodrigues Brito',
  role: 'Responsável técnico',
  position: 'Sócio e responsável técnico',
  profession: 'Profissional de Educação Física',
  crefNumber: '206778-G/SP',
  summary: 'Responsável pela metodologia baseada em ciência da MOVIVO.',
  tagline: 'Ciência, prática e experiência aplicadas à saúde e à performance.',
  bio: 'Atuação multidisciplinar em saúde, educação e performance humana, unindo formação acadêmica, experiência como professor e mais de 15 anos de treino na prática.',
  education: [
    { area: 'Educação Física', degree: 'Bacharelado' },
    { area: 'Enfermagem', degree: 'Bacharelado' },
    { area: 'Medicina', degree: 'Graduação em andamento', inProgress: true },
    { area: 'Nutrição', degree: 'Graduação em andamento', inProgress: true },
  ],
  specialization: [
    { area: 'Fisiologia do Exercício', degree: 'Pós-graduação' },
    { area: 'Nutrição Esportiva', degree: 'Pós-graduação' },
    {
      area: 'Fisiologia e Fisiopatologia',
      degree: 'Pós-graduação em andamento · UNIFESP',
      inProgress: true,
    },
    { area: 'Urgência e emergência', degree: 'Formação e experiência' },
  ],
  practice: {
    years: '15+',
    label: 'anos de musculação',
    text: 'Mantém uma rotina estruturada de treino e usa a própria prática como extensão do estudo de fisiologia, treinamento e performance: o exercício entendido não só nos livros, mas no treino, na preparação, na recuperação e na experiência real de quem treina.',
  },
  sport: [
    'Maratona',
    'Meia maratona',
    'Corrida de rua',
    'Fisiculturismo amador',
    'Judô',
    'Futebol amador',
  ],
  teaching:
    'Professor no ensino superior e na educação profissional, participou da formação de milhares de alunos e profissionais, principalmente em saúde, treinamento e atendimento de urgência e emergência.',
  motto: 'Conhecimento é poder e salva vidas.',
  pillars: ['Ciência', 'Experiência', 'Prática', 'Aplicabilidade'],
  pillarsNote:
    'Conhecimento só ganha valor quando pode ser aplicado: entender não só o que fazer, mas por que, quando e como fazer.',
};

export function crefLabel(professional: ResponsibleProfessional): string {
  return professional.crefNumber
    ? `Regulamentado CREF sob o nº ${professional.crefNumber}`
    : 'Regulamentado pelo CREF';
}
