import { describe, expect, it } from 'vitest';

import { normalizeWhatsappJid, resolveSenderPhone } from './phone-identity';

describe('normalizeWhatsappJid', () => {
  it('aceita um JID individual e devolve E.164', () => {
    expect(normalizeWhatsappJid('5511999998888@s.whatsapp.net')).toBe('+5511999998888');
  });

  it('remove o sufixo de dispositivo (`:12`) antes de validar', () => {
    expect(normalizeWhatsappJid('5511999998888:12@s.whatsapp.net')).toBe('+5511999998888');
  });

  it('VAZAMENTO — rejeita JID de grupo (@g.us): a mensagem é de um TERCEIRO', () => {
    expect(normalizeWhatsappJid('120363000000000000@g.us')).toBeNull();
  });

  it('VAZAMENTO — rejeita `participant` presente mesmo com remoteJid individual', () => {
    expect(
      normalizeWhatsappJid('5511999998888@s.whatsapp.net', '5511777776666@s.whatsapp.net'),
    ).toBeNull();
  });

  it('VAZAMENTO — rejeita @lid (JID de privacidade): não é telefone', () => {
    expect(normalizeWhatsappJid('123456789012345@lid')).toBeNull();
  });

  it('VAZAMENTO — rejeita status@broadcast e @newsletter', () => {
    expect(normalizeWhatsappJid('status@broadcast')).toBeNull();
    expect(normalizeWhatsappJid('120363000000000000@newsletter')).toBeNull();
  });

  it('rejeita parte local que não é um telefone plausível', () => {
    expect(normalizeWhatsappJid('@s.whatsapp.net')).toBeNull();
    expect(normalizeWhatsappJid('0551199999@s.whatsapp.net')).toBeNull();
    expect(normalizeWhatsappJid('55119@s.whatsapp.net')).toBeNull();
    expect(normalizeWhatsappJid('5511999998888888888@s.whatsapp.net')).toBeNull();
    expect(normalizeWhatsappJid('55abc99998888@s.whatsapp.net')).toBeNull();
    expect(normalizeWhatsappJid('5511999998888')).toBeNull();
  });

  it('não tenta nenhuma variante do 9º dígito: casa exato ou é null', () => {
    expect(normalizeWhatsappJid('551199998888@s.whatsapp.net')).toBe('+551199998888');
    expect(normalizeWhatsappJid('5511999998888@s.whatsapp.net')).toBe('+5511999998888');
  });
});

describe('resolveSenderPhone — endereçamento LID', () => {
  it('REAL — resolve o telefone de `remoteJidAlt` quando o remoteJid é @lid', () => {
    expect(
      resolveSenderPhone({
        remoteJid: '158170878095381@lid',
        remoteJidAlt: '5511975454838@s.whatsapp.net',
        participant: '',
      }),
    ).toBe('+5511975454838');
  });

  it('usa o remoteJid quando ele já é individual, ignorando remoteJidAlt', () => {
    expect(
      resolveSenderPhone({
        remoteJid: '5511999998888@s.whatsapp.net',
        remoteJidAlt: '5511777776666@s.whatsapp.net',
      }),
    ).toBe('+5511999998888');
  });

  it('VAZAMENTO — @lid SEM remoteJidAlt é descartado (nunca usa os dígitos do LID)', () => {
    expect(resolveSenderPhone({ remoteJid: '158170878095381@lid' })).toBeNull();
  });

  it('VAZAMENTO — grupo com remoteJidAlt preenchido NÃO cai no fallback', () => {
    expect(
      resolveSenderPhone({
        remoteJid: '120363000000000000@g.us',
        remoteJidAlt: '5511999998888@s.whatsapp.net',
      }),
    ).toBeNull();
  });

  it('VAZAMENTO — participant preenchido descarta antes de qualquer fallback', () => {
    expect(
      resolveSenderPhone({
        remoteJid: '158170878095381@lid',
        remoteJidAlt: '5511999998888@s.whatsapp.net',
        participant: '5511777776666@s.whatsapp.net',
      }),
    ).toBeNull();
  });

  it('VAZAMENTO — remoteJidAlt que também é @lid ou grupo não vira telefone', () => {
    expect(
      resolveSenderPhone({ remoteJid: '158170878095381@lid', remoteJidAlt: '999999999999@lid' }),
    ).toBeNull();
    expect(
      resolveSenderPhone({
        remoteJid: '158170878095381@lid',
        remoteJidAlt: '120363000000000000@g.us',
      }),
    ).toBeNull();
  });

  it('REAL — rejeita o remoteJid degenerado `0@s.whatsapp.net` visto em produção local', () => {
    expect(resolveSenderPhone({ remoteJid: '0@s.whatsapp.net' })).toBeNull();
  });

  it('participant vazio ("") é 1:1 legítimo — é o que o Baileys manda de verdade', () => {
    expect(resolveSenderPhone({ remoteJid: '5511999998888@s.whatsapp.net', participant: '' })).toBe(
      '+5511999998888',
    );
  });
});
