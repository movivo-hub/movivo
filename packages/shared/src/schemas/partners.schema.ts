import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

const isoDate = z.iso.date({ error: 'Data deve ser válida e estar em `YYYY-MM-DD`.' });

export const TOTAL_SHARE_BASIS_POINTS = 10_000;

export const PARTNER_DISTRIBUTION_CAVEATS: readonly string[] = [
  'Usa a participação registrada hoje. Se houver vesting cadastrado, a tela mostra quanto cada sócio já conquistou, mas a divisão segue a participação total até o Acordo de Sócios ser formalizado.',
  'Guarde parte do resultado no caixa antes de distribuir: distribuir 100% do lucro de um mês bom é como se quebra uma empresa financiada pelo próprio caixa.',
  'Não é pró-labore nem dividendo declarado: é número gerencial. A forma de retirada e a implicação tributária no Simples Nacional (Anexo III) são definição do contador.',
];

export const COMPANY_DOCUMENT_CATEGORIES = [
  'CONTRATO_SOCIAL',
  'ACORDO_SOCIOS',
  'ATAS',
  'CERTIDOES',
  'FISCAL_CONTABIL',
  'CONTRATOS',
  'MARCA',
  'SOCIOS',
  'OUTROS',
] as const;
export type CompanyDocumentCategory = (typeof COMPANY_DOCUMENT_CATEGORIES)[number];

export const COMPANY_DOCUMENT_CATEGORY_LABELS: Record<CompanyDocumentCategory, string> = {
  CONTRATO_SOCIAL: 'Contrato social e alterações',
  ACORDO_SOCIOS: 'Acordo de sócios',
  ATAS: 'Atas e decisões',
  CERTIDOES: 'Certidões e licenças',
  FISCAL_CONTABIL: 'Fiscal e contábil',
  CONTRATOS: 'Contratos com terceiros',
  MARCA: 'Marca e propriedade intelectual',
  SOCIOS: 'Documentos dos sócios',
  OUTROS: 'Outros',
};

export const MAX_COMPANY_DOCUMENT_BYTES = 20 * 1024 * 1024;

export const COMPANY_DOCUMENT_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'odt',
  'xls',
  'xlsx',
  'ods',
  'csv',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'zip',
] as const;

export const partnerShareSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  shareBasisPoints: z.number().int(),
  validFrom: isoDate,
  validTo: isoDate.nullable(),
  notes: z.string().nullable(),
});
export type PartnerShare = z.infer<typeof partnerShareSchema>;

export const partnerVestingSchema = z.object({
  start: isoDate,
  cliffMonths: z.number().int(),
  totalMonths: z.number().int(),
  cliffDate: isoDate,
  fullDate: isoDate,
  vestedPercent: z.number(),
  vestedBasisPoints: z.number().int(),
  status: z.enum(['NOT_STARTED', 'IN_CLIFF', 'VESTING', 'FULLY_VESTED']),
});
export type PartnerVesting = z.infer<typeof partnerVestingSchema>;

export const partnerPersonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  documentLast4: z.string().nullable(),
  joinedOn: isoDate.nullable(),
  vestingStart: isoDate.nullable(),
  vestingCliffMonths: z.number().int().nullable(),
  vestingTotalMonths: z.number().int().nullable(),
  notes: z.string().nullable(),
  shareBasisPoints: z.number().int(),
  vesting: partnerVestingSchema.nullable(),
});
export type PartnerPerson = z.infer<typeof partnerPersonSchema>;

export const partnerCompositionSchema = z.object({
  validFrom: isoDate,
  validTo: isoDate.nullable(),
  reason: z.string().nullable(),
  createdByName: z.string().nullable(),
  createdAt: z.string(),
  partners: z.array(
    z.object({
      personId: z.uuid().nullable(),
      name: z.string(),
      shareBasisPoints: z.number().int(),
    }),
  ),
});
export type PartnerComposition = z.infer<typeof partnerCompositionSchema>;

export const companyDocumentSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  category: z.enum(COMPANY_DOCUMENT_CATEGORIES),
  description: z.string().nullable(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int(),
  documentDate: isoDate.nullable(),
  expiresOn: isoDate.nullable(),
  personId: z.uuid().nullable(),
  personName: z.string().nullable(),
  uploadedByName: z.string().nullable(),
  createdAt: z.string(),
});
export type CompanyDocument = z.infer<typeof companyDocumentSchema>;

const resultPoint = z.object({ label: z.string(), resultCents: z.number().int() });

export const partnersDashboardSchema = z.object({
  period: z.string(),
  today: isoDate,
  partners: z.array(partnerShareSchema.extend({ personId: z.uuid().nullable() })),
  totalBasisPoints: z.number().int(),
  currentValidFrom: isoDate.nullable(),
  people: z.array(partnerPersonSchema),
  history: z.array(partnerCompositionSchema),
  documents: z.array(companyDocumentSchema),
  results: z.object({
    lastMonth: resultPoint,
    currentMonth: resultPoint,
    yearToDate: resultPoint,
    last12Months: resultPoint,
  }),
  caveats: z.array(z.string()),
});
export type PartnersDashboard = z.infer<typeof partnersDashboardSchema>;

export const partnerDistributionResponseSchema = z.object({
  data: partnersDashboardSchema,
  meta: controlCenterMetaSchema,
});
export type PartnerDistributionResponse = z.infer<typeof partnerDistributionResponseSchema>;

export const replacePartnersSchema = z.object({
  validFrom: isoDate,
  mode: z.enum(['CHANGE', 'CORRECTION']).default('CHANGE'),
  partners: z
    .array(
      z.object({
        personId: z.uuid().nullish(),
        name: z.string().trim().min(1).max(160),
        shareBasisPoints: z.number().int().positive().max(TOTAL_SHARE_BASIS_POINTS),
        notes: z.string().trim().max(500).nullish(),
      }),
    )
    .min(1)
    .max(50),
  reason: z.string().trim().min(3).max(500),
});
export type ReplacePartnersInput = z.input<typeof replacePartnersSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));

export const partnerPersonInputSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    role: optionalText(160),
    email: z
      .union([z.literal(''), z.email({ error: 'E-mail inválido.' })])
      .nullish()
      .transform((value) => (value ? value : null)),
    phone: optionalText(40),
    document: z
      .string()
      .transform((value) => value.replace(/\D/g, ''))
      .refine((value) => value === '' || value.length === 11, { error: 'CPF deve ter 11 dígitos.' })
      .nullish(),
    joinedOn: isoDate.nullish(),
    vestingStart: isoDate.nullish(),
    vestingCliffMonths: z.number().int().min(0).max(120).nullish(),
    vestingTotalMonths: z.number().int().min(1).max(120).nullish(),
    notes: optionalText(1000),
  })
  .refine(
    (input) =>
      !input.vestingStart || (input.vestingTotalMonths != null && input.vestingCliffMonths != null),
    { error: 'Para usar vesting, informe carência e prazo total.', path: ['vestingTotalMonths'] },
  )
  .refine(
    (input) =>
      input.vestingCliffMonths == null ||
      input.vestingTotalMonths == null ||
      input.vestingCliffMonths <= input.vestingTotalMonths,
    { error: 'A carência não pode ser maior que o prazo total.', path: ['vestingCliffMonths'] },
  );
export type PartnerPersonInput = z.input<typeof partnerPersonInputSchema>;

export const companyDocumentInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(COMPANY_DOCUMENT_CATEGORIES),
  description: optionalText(1000),
  documentDate: z
    .union([z.literal(''), isoDate])
    .nullish()
    .transform((value) => (value ? value : null)),
  expiresOn: z
    .union([z.literal(''), isoDate])
    .nullish()
    .transform((value) => (value ? value : null)),
  personId: z
    .union([z.literal(''), z.uuid()])
    .nullish()
    .transform((value) => (value ? value : null)),
});
export type CompanyDocumentInput = z.input<typeof companyDocumentInputSchema>;

export const partnersWriteResponseSchema = z.object({
  data: z.object({}).loose(),
  meta: controlCenterMetaSchema,
});
