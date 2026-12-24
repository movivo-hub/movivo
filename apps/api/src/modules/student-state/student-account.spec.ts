import { describe, expect, it, vi } from 'vitest';

import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { readStudentAccount } from './student-account';

const USER_ID = '11111111-1111-4111-8111-111111111111';

function txReturning(rows: Record<string, string | null>[]) {
  const where = vi.fn(async () => rows);
  const tx = { select: () => ({ from: () => ({ where }) }) } as unknown as TenantTransaction;
  return { tx, where };
}

describe('readStudentAccount', () => {
  it('devolve nome completo, e-mail e telefone para o filtro e o fuso do aluno', async () => {
    const { tx, where } = txReturning([
      {
        name: 'Ana Paula Leite',
        whatsappName: 'Aninha',
        email: 'ana@example.com',
        phoneNumber: '+5511900000098',
        timezone: 'America/Manaus',
      },
    ]);

    await expect(readStudentAccount(tx, USER_ID)).resolves.toEqual({
      identity: {
        fullName: 'Ana Paula Leite',
        email: 'ana@example.com',
        phoneNumber: '+5511900000098',
      },
      timezone: 'America/Manaus',
    });
    expect(where).toHaveBeenCalledOnce();
  });

  it('usa o nome do WhatsApp quando o cadastro ainda não tem nome', async () => {
    const { tx } = txReturning([
      { name: null, whatsappName: 'Ana Leite', email: 'ana@example.com', phoneNumber: '+55119' },
    ]);

    await expect(readStudentAccount(tx, USER_ID)).resolves.toMatchObject({
      identity: { fullName: 'Ana Leite' },
    });
  });

  it('sem cadastro, devolve identidade e fuso vazios', async () => {
    const { tx } = txReturning([]);

    await expect(readStudentAccount(tx, USER_ID)).resolves.toEqual({
      identity: { fullName: null, email: null, phoneNumber: null },
      timezone: null,
    });
  });
});
