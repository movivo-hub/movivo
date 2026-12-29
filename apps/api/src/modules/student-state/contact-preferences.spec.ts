import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { studentCommitments, studentPreferences } from '../../core/database/schema';
import { CommitmentService } from './commitment.service';
import { ContactPreferenceService } from './contact-preference.service';
import { contactPreferencesOf, contactRequests } from './contact-preferences';

const USER = '11111111-1111-4111-8111-111111111111';

describe('o que o aluno pediu sobre o nosso contato', () => {
  it('sem pedido, tudo segue normal e nada vai para o agente', () => {
    const contact = contactPreferencesOf([{ key: 'formato', value: 'mensagens diretas' }]);
    expect(contact).toEqual({ nutrition: true, fewerMessages: false });
    expect(contactRequests(contact)).toEqual({});
  });

  it('o pedido em vigor é lido do que ele declarou', async () => {
    const { db } = fakeTransaction([
      [
        studentPreferences,
        [
          { key: 'nutrition_follow_up', value: 'OFF' },
          { key: 'message_volume', value: 'FEWER' },
        ],
      ],
    ]);
    const contact = await new ContactPreferenceService(db).of(USER);
    expect(contact).toEqual({ nutrition: false, fewerMessages: true });
    expect(contactRequests(contact)).toEqual({ contact });
  });

  it('quem voltou atrás volta a ser acompanhado', () => {
    expect(
      contactPreferencesOf([
        { key: 'nutrition_follow_up', value: 'ON' },
        { key: 'message_volume', value: 'NORMAL' },
      ]),
    ).toEqual({ nutrition: true, fewerMessages: false });
  });
});

describe('compromissos em aberto', () => {
  it('são encerrados sem cobrança quando ele deixa aquele acompanhamento', async () => {
    const { db, written } = fakeTransaction();
    await new CommitmentService(db).drop(USER, 'NUTRITION');
    expect(written(studentCommitments)).toEqual([
      expect.objectContaining({
        op: 'update',
        values: { status: 'DROPPED', reviewedAt: expect.any(Date) },
      }),
    ]);
  });

  it('o novo compromisso encerra o anterior da mesma área', async () => {
    const { db, written } = fakeTransaction();
    const id = await new CommitmentService(db).record(
      USER,
      'TRAINING',
      'Registrar os dois treinos de força.',
      '2026-12-20',
    );
    expect(id).toBe('novo');
    expect(written(studentCommitments).map(({ op }) => op)).toEqual(['update', 'insert']);
  });
});
