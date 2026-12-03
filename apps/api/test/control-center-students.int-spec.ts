import { migrationPostgresTls } from '../src/core/database/postgres-tls';
import 'reflect-metadata';

import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { loadEnv } from '../src/core/config/load-env';
import type { AuthenticatedUser } from '../src/modules/auth/jwt.strategy';
import { ControlCenterService } from '../src/modules/admin/control-center.service';

const { env } = loadEnv();
const RUN = Date.now().toString().slice(-8);
const migrator = postgres({
  host: env.MIGRATION_DATABASE_HOST ?? 'localhost',
  ssl: migrationPostgresTls(env, env.MIGRATION_DATABASE_HOST ?? 'localhost'),
  port: Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT ?? 15432),
  user: env.MIGRATION_DATABASE_USER ?? 'movivo_migrator',
  password: env.MIGRATION_DATABASE_PASSWORD,
  database: env.DATABASE_NAME ?? 'movivo',

  max: 1,
  prepare: false,
  idle_timeout: 5,
  onnotice: () => undefined,
});

let app: INestApplication;
let actor: AuthenticatedUser;
let studentId: string;
const SUBMITTED_AT = '2026-08-01T12:00:00Z';

beforeAll(async () => {
  const [admin] = await migrator<{ id: string }[]>`
    INSERT INTO staff (phone_number, email, name, role, status, password_hash)
    VALUES (${`+5561${RUN}00`}, ${`admin_${RUN}@movivo.test`}, ${`Admin ${RUN}`}, 'ADMIN', 'ACTIVE', 'x')
    RETURNING id
  `;
  if (!admin) throw new Error('Falha ao criar ADMIN de teste.');
  actor = { userId: admin.id, role: 'ADMIN', jti: randomUUID() };

  const [student] = await migrator<{ id: string }[]>`
    INSERT INTO users (phone_number, name, role, status, email)
    VALUES (${`+5561${RUN}01`}, ${`Aluno ${RUN}`}, 'USER', 'ONBOARDING', ${`aluno_${RUN}@example.invalid`})
    RETURNING id
  `;
  if (!student) throw new Error('Falha ao criar aluno de teste.');
  studentId = student.id;

  await migrator`
    INSERT INTO anamnesis_sessions (user_id, token, status, expires_at, submitted_at, created_at, updated_at)
    VALUES (${studentId}::uuid, ${randomUUID().replaceAll('-', '')}, 'SUBMITTED', '2026-12-31T00:00:00Z',
            ${SUBMITTED_AT}, ${SUBMITTED_AT}, ${SUBMITTED_AT})
  `;
  await migrator`
    INSERT INTO subscriptions
      (user_id, plan, price_cents, monthly_price_cents, total_price_cents,
       commitment_months, status, trial_ends_at, created_at, updated_at)
    VALUES
      (${studentId}::uuid, 'MONTHLY', 3900, 3900, 3900, 1, 'TRIALING',
       '2026-09-01T00:00:00Z', ${SUBMITTED_AT}, ${SUBMITTED_AT})
  `;

  app = await NestFactory.create(AppModule, { logger: false });
  await app.init();
}, 30_000);

afterAll(async () => {
  await app?.close();
  await migrator`DELETE FROM subscriptions WHERE user_id = ${studentId}::uuid`;
  await migrator`DELETE FROM anamnesis_sessions WHERE user_id = ${studentId}::uuid`;
  await migrator`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable`;
  await migrator`DELETE FROM audit_logs WHERE actor_id = ${actor.userId}::uuid OR user_id = ${studentId}::uuid`;
  await migrator`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable`;
  await migrator`DELETE FROM users WHERE id = ${studentId}::uuid`;
  await migrator`DELETE FROM staff WHERE id = ${actor.userId}::uuid`;
  await migrator.end({ timeout: 5 });
});

describe('base de alunos — plano e data de inscrição (achado 2026-08-25)', () => {
  it('students(): plano e data de inscrição vêm preenchidos, não "Não informado"', async () => {
    const response = await app.get(ControlCenterService).students(actor);
    const row = response.data.students.find((item) => item.id === studentId);
    expect(row).toBeDefined();
    expect(row?.enrolledAt).toBe(new Date(SUBMITTED_AT).toISOString());
    expect(row?.subscriptionStatus).toBe('TRIALING');
    expect(row?.subscriptionPlan).toBe('MONTHLY');
  });

  it('student(): mesma correlação corrigida na ficha individual', async () => {
    const response = await app.get(ControlCenterService).student(actor, studentId);
    expect(response.data.student.enrolledAt).toBe(new Date(SUBMITTED_AT).toISOString());
    expect(response.data.student.subscriptionStatus).toBe('TRIALING');
    expect(response.data.student.subscriptionPlan).toBe('MONTHLY');
  });
});
