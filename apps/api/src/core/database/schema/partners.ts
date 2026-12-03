import { date, index, integer, pgTable, text, unique, uuid, varchar } from 'drizzle-orm/pg-core';

import { bytea, eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const partnerPeople = pgTable('partner_people', {
  id: primaryKeyColumn(),
  name: text('name').notNull(),
  role: text('role'),
  email: text('email'),
  phone: text('phone'),
  documentEncrypted: text('document_encrypted'),
  documentLast4: varchar('document_last4', { length: 4 }),
  joinedOn: date('joined_on'),
  vestingStart: date('vesting_start'),
  vestingCliffMonths: integer('vesting_cliff_months'),
  vestingTotalMonths: integer('vesting_total_months'),
  notes: text('notes'),
  createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'restrict' }),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
});

export type PartnerPersonRow = typeof partnerPeople.$inferSelect;

export const partners = pgTable(
  'partners',
  {
    id: primaryKeyColumn(),

    name: text('name').notNull(),

    shareBasisPoints: integer('share_basis_points').notNull(),

    validFrom: date('valid_from').notNull(),

    validTo: date('valid_to'),

    notes: text('notes'),

    personId: uuid('person_id').references(() => partnerPeople.id, { onDelete: 'restrict' }),

    changeReason: text('change_reason'),

    createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'restrict' }),

    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_partners_name_valid_from').on(table.name, table.validFrom),
    index('idx_partners_person').on(table.personId),
  ],
);

export type PartnerRow = typeof partners.$inferSelect;

export const companyDocuments = pgTable('company_documents', {
  id: primaryKeyColumn(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  description: text('description'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  documentDate: date('document_date'),
  expiresOn: date('expires_on'),
  personId: uuid('person_id').references(() => partnerPeople.id, { onDelete: 'restrict' }),
  uploadedBy: uuid('uploaded_by').references(() => staff.id, { onDelete: 'restrict' }),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  deletedAt: eventTimestamp('deleted_at'),
  deletedBy: uuid('deleted_by').references(() => staff.id, { onDelete: 'restrict' }),
});

export const companyDocumentBlobs = pgTable('company_document_blobs', {
  documentId: uuid('document_id')
    .primaryKey()
    .references(() => companyDocuments.id, { onDelete: 'cascade' }),
  payload: bytea('payload').notNull(),
});

export type CompanyDocumentRow = typeof companyDocuments.$inferSelect;
