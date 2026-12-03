import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  COMPANY_DOCUMENT_CATEGORIES,
  COMPANY_DOCUMENT_EXTENSIONS,
  MAX_COMPANY_DOCUMENT_BYTES,
  PARTNER_DISTRIBUTION_CAVEATS,
  TOTAL_SHARE_BASIS_POINTS,
  companyDocumentInputSchema,
  partnerPersonInputSchema,
  replacePartnersSchema,
  type CompanyDocumentCategory,
  type PartnerComposition,
  type PartnerDistributionResponse,
  type PartnerPerson,
  type PartnerVesting,
} from '@movivo/shared';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import {
  companyDocumentBlobs,
  companyDocuments,
  partnerPeople,
  partners,
  staff,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { strictSafeParse } from '../../core/validation/strict-input';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { AuditService } from './audit.service';
import { FinanceDashboardService } from './finance-dashboard/finance-dashboard.service';

const TIMEZONE = 'America/Sao_Paulo' as const;

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  zip: 'application/zip',
};

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

function todayInSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date());
}

export function addMonths(date: string, months: number): string {
  const [year = 2026, month = 1, day = 1] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

function monthsBetween(start: string, end: string): number {
  const [sy = 0, sm = 1, sd = 1] = start.split('-').map(Number);
  const [ey = 0, em = 1, ed = 1] = end.split('-').map(Number);
  let months = (ey - sy) * 12 + (em - sm);
  if (ed < sd) months -= 1;
  return months;
}

export function computeVesting(
  person: {
    vestingStart: string | null;
    vestingCliffMonths: number | null;
    vestingTotalMonths: number | null;
  },
  shareBasisPoints: number,
  today: string,
): PartnerVesting | null {
  const { vestingStart: start, vestingCliffMonths: cliff, vestingTotalMonths: total } = person;
  if (!start || cliff == null || !total) return null;
  const cliffDate = addMonths(start, cliff);
  const fullDate = addMonths(start, total);
  const elapsed = today < start ? -1 : monthsBetween(start, today);
  let fraction = 0;
  let status: PartnerVesting['status'] = 'VESTING';
  if (elapsed < 0) status = 'NOT_STARTED';
  else if (elapsed < cliff) status = 'IN_CLIFF';
  else if (elapsed >= total) {
    status = 'FULLY_VESTED';
    fraction = 1;
  } else fraction = elapsed / total;
  return {
    start,
    cliffMonths: cliff,
    totalMonths: total,
    cliffDate,
    fullDate,
    vestedPercent: Math.round(fraction * 1000) / 10,
    vestedBasisPoints: Math.round(shareBasisPoints * fraction),
    status,
  };
}

function decodeFilename(raw: string): string {
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  return decoded.includes('�') ? raw : decoded;
}

@Injectable()
export class PartnersService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly cipher: HealthCipherService,
    private readonly finance: FinanceDashboardService,
  ) {}

  async distribution(): Promise<PartnerDistributionResponse> {
    const today = todayInSaoPaulo();
    const { rows, people, documents } = await this.db.runAsSystem(async (tx) => {
      const allRows = await tx
        .select({
          id: partners.id,
          name: partners.name,
          shareBasisPoints: partners.shareBasisPoints,
          validFrom: partners.validFrom,
          validTo: partners.validTo,
          notes: partners.notes,
          personId: partners.personId,
          changeReason: partners.changeReason,
          createdAt: partners.createdAt,
          createdByName: staff.name,
        })
        .from(partners)
        .leftJoin(staff, eq(staff.id, partners.createdBy))
        .orderBy(desc(partners.validFrom), desc(partners.shareBasisPoints), asc(partners.name));
      const peopleRows = await tx.select().from(partnerPeople).orderBy(asc(partnerPeople.name));
      const documentRows = await tx
        .select({
          id: companyDocuments.id,
          title: companyDocuments.title,
          category: companyDocuments.category,
          description: companyDocuments.description,
          fileName: companyDocuments.fileName,
          mimeType: companyDocuments.mimeType,
          sizeBytes: companyDocuments.sizeBytes,
          documentDate: companyDocuments.documentDate,
          expiresOn: companyDocuments.expiresOn,
          personId: companyDocuments.personId,
          personName: partnerPeople.name,
          uploadedByName: staff.name,
          createdAt: companyDocuments.createdAt,
        })
        .from(companyDocuments)
        .leftJoin(partnerPeople, eq(partnerPeople.id, companyDocuments.personId))
        .leftJoin(staff, eq(staff.id, companyDocuments.uploadedBy))
        .where(isNull(companyDocuments.deletedAt))
        .orderBy(desc(companyDocuments.createdAt));
      return { rows: allRows, people: peopleRows, documents: documentRows };
    });

    const current = rows.filter((row) => row.validTo === null);
    const shareByPerson = new Map(
      current.map((row) => [row.personId ?? row.name, row.shareBasisPoints]),
    );

    const history = new Map<string, PartnerComposition>();
    for (const row of rows) {
      const entry = history.get(row.validFrom) ?? {
        validFrom: row.validFrom,
        validTo: row.validTo,
        reason: row.changeReason,
        createdByName: row.createdByName,
        createdAt: row.createdAt.toISOString(),
        partners: [],
      };
      entry.partners.push({
        personId: row.personId,
        name: row.name,
        shareBasisPoints: row.shareBasisPoints,
      });
      history.set(row.validFrom, entry);
    }

    const peopleView: PartnerPerson[] = people
      .map((person) => {
        const share = shareByPerson.get(person.id) ?? 0;
        return {
          id: person.id,
          name: person.name,
          role: person.role,
          email: person.email,
          phone: person.phone,
          documentLast4: person.documentLast4,
          joinedOn: person.joinedOn,
          vestingStart: person.vestingStart,
          vestingCliffMonths: person.vestingCliffMonths,
          vestingTotalMonths: person.vestingTotalMonths,
          notes: person.notes,
          shareBasisPoints: share,
          vesting: share > 0 ? computeVesting(person, share, today) : null,
        };
      })
      .sort((a, b) => b.shareBasisPoints - a.shareBasisPoints || a.name.localeCompare(b.name));

    const results = await this.results();

    return {
      data: {
        period: today.slice(0, 7),
        today,
        partners: current.map((row) => ({
          id: row.id,
          personId: row.personId,
          name: peopleView.find((person) => person.id === row.personId)?.name ?? row.name,
          shareBasisPoints: row.shareBasisPoints,
          validFrom: row.validFrom,
          validTo: row.validTo,
          notes: row.notes,
        })),
        totalBasisPoints: current.reduce((sum, row) => sum + row.shareBasisPoints, 0),
        currentValidFrom: current[0]?.validFrom ?? null,
        people: peopleView,
        history: [...history.values()],
        documents: documents.map((doc) => ({
          ...doc,
          category: (COMPANY_DOCUMENT_CATEGORIES as readonly string[]).includes(doc.category)
            ? (doc.category as CompanyDocumentCategory)
            : 'OUTROS',
          createdAt: doc.createdAt.toISOString(),
        })),
        results,
        caveats: [...PARTNER_DISTRIBUTION_CAVEATS],
      },
      meta: {
        generatedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        dataQuality: [
          'Composição versionada: cada mudança abre uma nova vigência e a anterior fica no histórico.',
          'Resultado de referência = recebido − custos, o mesmo número de Resultado & Projeção.',
        ],
      },
    };
  }

  private async results() {
    const { data } = await this.finance.result();
    const monthly = data.monthly;
    const label = (month: string) => {
      const [year, part] = month.split('-');
      return `${MONTH_NAMES[Number(part) - 1] ?? ''} de ${year}`;
    };
    const current = monthly.at(-1);
    const last = monthly.at(-2);
    const year = data.currentMonth.slice(0, 4);
    const sum = (items: typeof monthly) =>
      items.reduce((total, item) => total + item.resultCents, 0);
    return {
      lastMonth: {
        label: last ? label(last.month) : 'mês passado',
        resultCents: last?.resultCents ?? 0,
      },
      currentMonth: {
        label: current ? `${label(current.month)} (até hoje)` : 'mês atual',
        resultCents: current?.resultCents ?? 0,
      },
      yearToDate: {
        label: `${year} até agora`,
        resultCents: sum(monthly.filter((item) => item.month.startsWith(year))),
      },
      last12Months: { label: 'últimos 12 meses', resultCents: sum(monthly) },
    };
  }

  async replace(actor: AuthenticatedUser, body: unknown) {
    const input = this.parse(replacePartnersSchema, body);

    const total = input.partners.reduce((sum, partner) => sum + partner.shareBasisPoints, 0);
    if (total !== TOTAL_SHARE_BASIS_POINTS) {
      throw new BadRequestException({
        code: 'CAP_TABLE_NOT_CLOSED',
        message: `As participações somam ${(total / 100).toLocaleString('pt-BR')}% e precisam somar exatamente 100%.`,
      });
    }
    const keys = input.partners.map((partner) => partner.personId ?? partner.name.toLowerCase());
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('O mesmo sócio aparece duas vezes na composição.');
    }

    const rows = await this.db.runAsSystem(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('movivo.partners.composition'))`);
      const [latest] = await tx
        .select({ validFrom: partners.validFrom })
        .from(partners)
        .orderBy(desc(partners.validFrom))
        .limit(1);

      let validFrom = input.validFrom;
      if (input.mode === 'CORRECTION') {
        if (!latest) throw new BadRequestException('Não há composição vigente para corrigir.');
        validFrom = latest.validFrom;
        await tx.delete(partners).where(isNull(partners.validTo));
      } else {
        if (latest && validFrom <= latest.validFrom) {
          throw new ConflictException(
            'A nova composição precisa começar depois da composição atual. Para consertar um cadastro errado, use "Corrigir a composição atual".',
          );
        }
        await tx.update(partners).set({ validTo: validFrom }).where(isNull(partners.validTo));
      }

      const values = [];
      for (const partner of input.partners) {
        let personId = partner.personId ?? null;
        if (personId) {
          const [person] = await tx
            .select({ id: partnerPeople.id })
            .from(partnerPeople)
            .where(eq(partnerPeople.id, personId))
            .limit(1);
          if (!person) throw new BadRequestException('Sócio não encontrado.');
        } else {
          const [created] = await tx
            .insert(partnerPeople)
            .values({ name: partner.name, joinedOn: validFrom, createdBy: actor.userId })
            .returning({ id: partnerPeople.id });
          personId = created?.id ?? null;
        }
        values.push({
          name: partner.name,
          shareBasisPoints: partner.shareBasisPoints,
          validFrom,
          notes: partner.notes ?? null,
          personId,
          changeReason: input.reason,
          createdBy: actor.userId,
        });
      }

      const inserted = await tx.insert(partners).values(values).returning();
      const [first] = inserted;
      if (!first) throw new BadRequestException('Não foi possível gravar a composição.');
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action:
          input.mode === 'CORRECTION'
            ? 'partners.composition.correct'
            : 'partners.composition.replace',
        entityType: 'partners',
        entityId: first.id,
        changes: {
          validFrom,
          mode: input.mode,
          reason: input.reason,
          partners: inserted.map((row) => ({
            name: row.name,
            shareBasisPoints: row.shareBasisPoints,
          })),
        },
      });
      return inserted;
    });

    return this.envelope({
      partners: rows.map((row) => ({
        id: row.id,
        name: row.name,
        shareBasisPoints: row.shareBasisPoints,
        validFrom: row.validFrom,
        validTo: row.validTo,
        notes: row.notes,
      })),
    });
  }

  async updatePerson(actor: AuthenticatedUser, id: string, body: unknown) {
    const input = this.parse(partnerPersonInputSchema, body);
    const document =
      input.document === undefined
        ? undefined
        : input.document
          ? {
              encrypted: await this.cipher.encryptText(input.document),
              last4: input.document.slice(-4),
            }
          : null;

    await this.db.runAsSystem(async (tx) => {
      const [current] = await tx
        .select({ id: partnerPeople.id, name: partnerPeople.name })
        .from(partnerPeople)
        .where(eq(partnerPeople.id, id))
        .limit(1);
      if (!current) throw new NotFoundException('Sócio não encontrado.');
      await tx
        .update(partnerPeople)
        .set({
          name: input.name,
          role: input.role,
          email: input.email,
          phone: input.phone,
          joinedOn: input.joinedOn ?? null,
          vestingStart: input.vestingStart ?? null,
          vestingCliffMonths: input.vestingStart ? (input.vestingCliffMonths ?? null) : null,
          vestingTotalMonths: input.vestingStart ? (input.vestingTotalMonths ?? null) : null,
          notes: input.notes,
          updatedAt: new Date(),
          ...(document === undefined
            ? {}
            : {
                documentEncrypted: document?.encrypted ?? null,
                documentLast4: document?.last4 ?? null,
              }),
        })
        .where(eq(partnerPeople.id, id));
      if (current.name !== input.name) {
        await tx
          .update(partners)
          .set({ name: input.name })
          .where(and(eq(partners.personId, id), isNull(partners.validTo)));
      }
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'partners.person.update',
        entityType: 'partner_people',
        entityId: id,
        changes: {
          name: input.name,
          role: input.role,
          vestingStart: input.vestingStart ?? null,
          vestingCliffMonths: input.vestingCliffMonths ?? null,
          vestingTotalMonths: input.vestingTotalMonths ?? null,
          documentChanged: document !== undefined,
        },
      });
    });
    return this.envelope({ id });
  }

  async uploadDocument(actor: AuthenticatedUser, file: UploadedFile | undefined, body: unknown) {
    if (!file?.buffer?.byteLength) throw new BadRequestException('Envie um arquivo.');
    if (file.size > MAX_COMPANY_DOCUMENT_BYTES) {
      throw new BadRequestException('O arquivo passa de 20 MB.');
    }
    const input = this.parse(companyDocumentInputSchema, body);
    const fileName = decodeFilename(file.originalname).trim().slice(0, 200) || 'documento';
    const extension = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : '';
    if (!extension || !(COMPANY_DOCUMENT_EXTENSIONS as readonly string[]).includes(extension)) {
      throw new BadRequestException(
        'Formato não aceito. Envie PDF, Word, Excel, imagem, texto ou ZIP.',
      );
    }
    const mimeType = MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const payload = await this.cipher.encryptBytes(file.buffer);

    const id = await this.db.runAsSystem(async (tx) => {
      if (input.personId) {
        const [person] = await tx
          .select({ id: partnerPeople.id })
          .from(partnerPeople)
          .where(eq(partnerPeople.id, input.personId))
          .limit(1);
        if (!person) throw new BadRequestException('Sócio não encontrado.');
      }
      const [created] = await tx
        .insert(companyDocuments)
        .values({
          title: input.title,
          category: input.category,
          description: input.description,
          fileName,
          mimeType,
          sizeBytes: file.buffer.byteLength,
          sha256,
          documentDate: input.documentDate,
          expiresOn: input.expiresOn,
          personId: input.personId,
          uploadedBy: actor.userId,
        })
        .returning({ id: companyDocuments.id });
      if (!created) throw new BadRequestException('Não foi possível guardar o documento.');
      await tx.insert(companyDocumentBlobs).values({ documentId: created.id, payload });
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'company_document.upload',
        entityType: 'company_documents',
        entityId: created.id,
        changes: { title: input.title, category: input.category, fileName, sizeBytes: file.size },
      });
      return created.id;
    });
    return this.envelope({ id });
  }

  async downloadDocument(actor: AuthenticatedUser, id: string) {
    const found = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({
          fileName: companyDocuments.fileName,
          mimeType: companyDocuments.mimeType,
          sha256: companyDocuments.sha256,
          payload: companyDocumentBlobs.payload,
        })
        .from(companyDocuments)
        .innerJoin(companyDocumentBlobs, eq(companyDocumentBlobs.documentId, companyDocuments.id))
        .where(and(eq(companyDocuments.id, id), isNull(companyDocuments.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('Documento não encontrado.');
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'company_document.download',
        entityType: 'company_documents',
        entityId: id,
        changes: { fileName: row.fileName },
      });
      return row;
    });
    const content = await this.cipher.decryptBytes(found.payload);
    if (createHash('sha256').update(content).digest('hex') !== found.sha256) {
      throw new ConflictException('O arquivo não confere com o original. Avise o suporte técnico.');
    }
    return { fileName: found.fileName, mimeType: found.mimeType, content };
  }

  async deleteDocument(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({ title: companyDocuments.title })
        .from(companyDocuments)
        .where(and(eq(companyDocuments.id, id), isNull(companyDocuments.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('Documento não encontrado.');
      await tx
        .update(companyDocuments)
        .set({ deletedAt: new Date(), deletedBy: actor.userId })
        .where(eq(companyDocuments.id, id));
      await tx.delete(companyDocumentBlobs).where(eq(companyDocumentBlobs.documentId, id));
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'company_document.delete',
        entityType: 'company_documents',
        entityId: id,
        changes: { title: row.title },
      });
    });
    return this.envelope({ id });
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = strictSafeParse(schema, body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message;
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message:
          message && /[áéíóúãõç ]/i.test(message) ? message : 'Confira os campos do formulário.',
        issues: parsed.error.issues,
      });
    }
    return parsed.data;
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
