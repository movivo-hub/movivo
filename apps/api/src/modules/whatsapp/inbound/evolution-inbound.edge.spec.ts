import { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../../../core/config';
import { EVOLUTION_WEBHOOK_TOKEN_HEADER, EvolutionInboundEdge } from './evolution-inbound.edge';
import type { RawDelivery } from './inbound-message';

const TOKEN = 'a'.repeat(43);
const INSTANCE = 'movivo-teste';
const JID = '5541999998888@s.whatsapp.net';

function makeEdge(
  opts: { token?: string | undefined; instanceName?: string | null } = {},
): EvolutionInboundEdge {
  const config = {
    get evolution() {
      return { webhookToken: 'token' in opts ? opts.token : TOKEN };
    },
  } as unknown as AppConfigService;
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as unknown as PinoLogger;
  const instanceName = opts.instanceName === undefined ? INSTANCE : opts.instanceName;
  return new EvolutionInboundEdge(config, () => instanceName, logger);
}

function delivery(token: string | undefined): RawDelivery {
  return {
    rawBody: undefined,
    headers: token === undefined ? {} : { [EVOLUTION_WEBHOOK_TOKEN_HEADER]: token },
    body: {},
    correlationId: 'c1',
  };
}

function upsert(over: { key?: object; message?: object; timestamp?: number } = {}) {
  return {
    event: 'messages.upsert',
    instance: INSTANCE,
    apikey: 'chave-da-instancia-que-a-evolution-vaza-no-corpo',
    sender: '5511999999999@s.whatsapp.net',
    server_url: 'http://localhost:8081',
    date_time: '2026-08-24T12:00:00.000Z',
    data: {
      key: { remoteJid: JID, fromMe: false, id: 'WA-MSG-1', ...over.key },
      pushName: 'Aluno',
      message: over.message ?? { conversation: 'oi movi' },
      messageType: 'conversation',
      messageTimestamp: over.timestamp ?? Math.floor(Date.now() / 1000),
    },
  };
}

describe('EvolutionInboundEdge.verify', () => {
  it('token correto → ok', () => {
    expect(makeEdge().verify(delivery(TOKEN))).toEqual({ ok: true });
  });

  it('token errado → bad_token', () => {
    expect(makeEdge().verify(delivery('b'.repeat(43)))).toEqual({ ok: false, reason: 'bad_token' });
  });

  it('token ausente → bad_token', () => {
    expect(makeEdge().verify(delivery(undefined))).toEqual({ ok: false, reason: 'bad_token' });
  });

  it('fail-closed: sem EVOLUTION_WEBHOOK_TOKEN configurado → no_secret', () => {
    expect(makeEdge({ token: undefined }).verify(delivery(TOKEN))).toEqual({
      ok: false,
      reason: 'no_secret',
    });
  });
});

describe('EvolutionInboundEdge.normalize', () => {
  it('messages.upsert de texto → uma mensagem normalizada', () => {
    expect(makeEdge().normalize(upsert())).toEqual([
      { messageId: 'WA-MSG-1', from: '+5541999998888', text: 'oi movi' },
    ]);
  });

  it('MASS ASSIGNMENT — campo extra do provedor é descartado e nunca chega ao resultado', () => {
    const base = upsert();
    const out = makeEdge().normalize({
      ...base,
      apikey: 'segredo-do-provedor',
      isAdmin: true,
      data: {
        ...(base.data as Record<string, unknown>),
        role: 'ADMIN',
        message: { conversation: 'oi movi', messageContextInfo: { x: 1 }, role: 'ADMIN' },
      },
    });
    expect(out).toEqual([{ messageId: 'WA-MSG-1', from: '+5541999998888', text: 'oi movi' }]);
  });

  it('aceita extendedTextMessage (resposta citando outra mensagem)', () => {
    const out = makeEdge().normalize(
      upsert({ message: { extendedTextMessage: { text: 'e o agachamento?' } } }),
    );
    expect(out).toEqual([
      { messageId: 'WA-MSG-1', from: '+5541999998888', text: 'e o agachamento?' },
    ]);
  });

  it('resposta citando uma mensagem → replyTo com o texto citado', () => {
    const quoted = { quotedMessage: { conversation: 'Qual horário fica melhor para treinar?' } };
    const text = makeEdge().normalize(
      upsert({ message: { extendedTextMessage: { text: 'De noite', contextInfo: quoted } } }),
    );
    expect(text).toEqual([
      {
        messageId: 'WA-MSG-1',
        from: '+5541999998888',
        text: 'De noite',
        replyTo: 'Qual horário fica melhor para treinar?',
      },
    ]);
    const audio = makeEdge().normalize(
      upsert({
        message: {
          audioMessage: {
            seconds: 3,
            contextInfo: { quotedMessage: { extendedTextMessage: { text: 'Como foi o treino?' } } },
          },
        },
      }),
    );
    expect(audio?.[0]?.replyTo).toBe('Como foi o treino?');
    const photo = makeEdge().normalize(
      upsert({
        message: {
          imageMessage: {
            caption: 'esse aqui',
            contextInfo: { quotedMessage: { imageMessage: { caption: 'x'.repeat(1500) } } },
          },
        },
      }),
    );
    expect(photo?.[0]?.replyTo).toHaveLength(1000);
  });

  it('contexto da citação no nível do evento (formato da Evolution) também vale', () => {
    const body = upsert({ message: { conversation: 'sim' } });
    const out = makeEdge().normalize({
      ...body,
      data: { ...body.data, contextInfo: { quotedMessage: { conversation: 'Posso mover?' } } },
    });
    expect(out?.[0]?.replyTo).toBe('Posso mover?');
    const empty = makeEdge().normalize({
      ...body,
      data: { ...body.data, contextInfo: { quotedMessage: { conversation: '\u0007' } } },
    });
    expect(empty?.[0]?.replyTo).toBeUndefined();
  });

  it('toque em botão vira buttonId + texto do rótulo', () => {
    const out = makeEdge().normalize(
      upsert({
        message: {
          buttonsResponseMessage: { selectedButtonId: 'fb_up', selectedDisplayText: '👍 Ajudou' },
        },
      }),
    );
    expect(out).toEqual([
      { messageId: 'WA-MSG-1', from: '+5541999998888', text: '👍 Ajudou', buttonId: 'fb_up' },
    ]);
  });

  it('lista (listResponseMessage) também vira buttonId', () => {
    const out = makeEdge().normalize(
      upsert({
        message: {
          listResponseMessage: { title: 'Treino A', singleSelectReply: { selectedRowId: 'w_a' } },
        },
      }),
    );
    expect(out?.[0]?.buttonId).toBe('w_a');
  });

  it('evento diferente de messages.upsert → descarte legítimo ([])', () => {
    expect(makeEdge().normalize({ ...upsert(), event: 'connection.update' })).toEqual([]);
    expect(makeEdge().normalize({ ...upsert(), event: 'presence.update' })).toEqual([]);
  });

  it('ISOLAMENTO — instância divergente → descarte, nunca processa', () => {
    expect(makeEdge().normalize({ ...upsert(), instance: 'outra-conta' })).toEqual([]);
  });

  it('ISOLAMENTO — instância ainda desconhecida no processo → descarte fail-closed', () => {
    expect(makeEdge({ instanceName: null }).normalize(upsert())).toEqual([]);
  });

  it('ISOLAMENTO — eco da própria MOVIVO (fromMe) → descarte', () => {
    expect(makeEdge().normalize(upsert({ key: { fromMe: true } }))).toEqual([]);
  });

  it('ISOLAMENTO — mensagem de grupo (participant presente) → descarte', () => {
    expect(
      makeEdge().normalize(upsert({ key: { participant: '5511777776666@s.whatsapp.net' } })),
    ).toEqual([]);
  });

  it('ISOLAMENTO — remoteJid de grupo → descarte', () => {
    expect(makeEdge().normalize(upsert({ key: { remoteJid: '12036300000@g.us' } }))).toEqual([]);
  });

  it('backlog antigo (>12h) → descarte stale_backlog', () => {
    const thirteenHoursAgo = Math.floor(Date.now() / 1000) - 13 * 3600;
    expect(makeEdge().normalize(upsert({ timestamp: thirteenHoursAgo }))).toEqual([]);
  });

  it('mensagem de 11h atrás ainda é processada', () => {
    const elevenHoursAgo = Math.floor(Date.now() / 1000) - 11 * 3600;
    expect(makeEdge().normalize(upsert({ timestamp: elevenHoursAgo }))).toHaveLength(1);
  });

  it('tipo não suportado (sticker/reaction/documento que não é PDF) → descarte', () => {
    for (const message of [
      { stickerMessage: {} },
      { reactionMessage: { text: '👍' } },
      { protocolMessage: { type: 'REVOKE' } },
      { documentMessage: { mimetype: 'application/zip' } },
    ]) {
      expect(makeEdge().normalize(upsert({ message }))).toEqual([]);
    }
  });

  it('foto com legenda → referência de mídia com a legenda como texto; PDF sem texto', () => {
    const photo = makeEdge().normalize(
      upsert({ message: { imageMessage: { caption: ' Almoço ', mimetype: 'image/png' } } }),
    );
    expect(photo?.[0]).toMatchObject({ text: 'Almoço', media: { mimetype: 'image/png' } });
    const bare = makeEdge().normalize(upsert({ message: { imageMessage: { caption: '  ' } } }));
    expect(bare?.[0]?.text).toBeUndefined();
    const pdf = makeEdge().normalize(
      upsert({
        message: {
          documentWithCaptionMessage: {
            message: { documentMessage: { mimetype: 'application/pdf', fileLength: '120345' } },
          },
        },
      }),
    );
    expect(pdf?.[0]?.media).toMatchObject({ mimetype: 'application/pdf', fileLength: 120345 });
    expect(JSON.parse(pdf?.[0]?.media?.mediaKey ?? '{}')).toMatchObject({ id: 'WA-MSG-1' });
  });

  it('mensagem de voz (audioMessage) → referência de mídia, sem texto', () => {
    const out = makeEdge().normalize(upsert({ message: { audioMessage: { seconds: 12.4 } } }));
    expect(out).toHaveLength(1);
    expect(out?.[0]?.text).toBeUndefined();
    expect(out?.[0]?.audio?.durationSeconds).toBe(13);
    expect(JSON.parse(out?.[0]?.audio?.mediaKey ?? '{}')).toMatchObject({
      remoteJid: JID,
      id: 'WA-MSG-1',
    });
  });

  it('mensagem de voz sem `seconds` → referência de mídia sem duração conhecida', () => {
    const out = makeEdge().normalize(upsert({ message: { audioMessage: {} } }));
    expect(out?.[0]?.audio?.durationSeconds).toBeUndefined();
  });

  it('envelope fora do contrato → null (rejeição, categoria diferente de descarte)', () => {
    expect(makeEdge().normalize({ instance: INSTANCE })).toBeNull();
    expect(makeEdge().normalize('não é json de objeto')).toBeNull();
    expect(makeEdge().normalize({ ...upsert(), data: { key: { remoteJid: JID } } })).toBeNull();
  });

  it('normaliza NFC, remove caractere de controle e corta em 4096', () => {
    const raw = `  sensa\u0061\u0303o\u0007 boa  ${'x'.repeat(5000)}`;
    const out = makeEdge().normalize(upsert({ message: { conversation: raw } }));
    const text = out?.[0]?.text ?? '';
    expect(text.startsWith('sensa\u00e7\u00e3o boa')).toBe(false);
    expect(text.startsWith('sensa\u00e3o boa')).toBe(true);
    expect(text).not.toContain('\u0007');
    expect(text).not.toContain('\u0061\u0303');
    expect(text.length).toBe(4096);
  });
});

describe('EvolutionInboundEdge.capture (espelho da aba Conversas)', () => {
  it('texto do aluno → mensagem de entrada', () => {
    expect(makeEdge().capture(upsert())).toEqual({
      messageId: 'WA-MSG-1',
      phone: '+5541999998888',
      fromMe: false,
      kind: 'TEXT',
      text: 'oi movi',
      sentAt: expect.any(Date),
    });
  });

  it('mensagem do próprio número (fromMe) é capturada — o telefone é o do aluno', () => {
    const out = makeEdge().capture(upsert({ key: { fromMe: true } }));
    expect(out).toMatchObject({ fromMe: true, phone: '+5541999998888', kind: 'TEXT' });
  });

  it('áudio → referência da mídia e duração, sem texto', () => {
    const out = makeEdge().capture(
      upsert({ message: { audioMessage: { seconds: 6.2, mimetype: 'audio/ogg; codecs=opus' } } }),
    );
    expect(out).toMatchObject({ kind: 'AUDIO', text: '', seconds: 7 });
    expect(JSON.parse(out?.mediaKey ?? '{}')).toMatchObject({ remoteJid: JID, id: 'WA-MSG-1' });
  });

  it('imagem → legenda como texto e referência da mídia (no pipeline a legenda segue com a foto)', () => {
    const message = { imageMessage: { caption: ' meu agachamento ', mimetype: 'image/jpeg' } };
    expect(makeEdge().capture(upsert({ message }))).toMatchObject({
      kind: 'IMAGE',
      text: 'meu agachamento',
      mimetype: 'image/jpeg',
    });
    const [normalized] = makeEdge().normalize(upsert({ message })) ?? [];
    expect(normalized?.text).toBe('meu agachamento');
    expect(normalized?.media?.mimetype).toBe('image/jpeg');
  });

  it('imagem sem legenda → texto vazio', () => {
    const out = makeEdge().capture(upsert({ message: { imageMessage: {} } }));
    expect(out).toMatchObject({ kind: 'IMAGE', text: '' });
  });

  it('grupo, instância divergente, backlog antigo, remetente LID e tipo não suportado → null', () => {
    const edge = makeEdge();
    expect(edge.capture(upsert({ key: { participant: '5511@s.whatsapp.net' } }))).toBeNull();
    expect(
      edge.capture({ ...upsert(), instance: 'outra-instancia' } as ReturnType<typeof upsert>),
    ).toBeNull();
    expect(edge.capture(upsert({ timestamp: 1 }))).toBeNull();
    expect(edge.capture(upsert({ key: { remoteJid: '123@lid' } }))).toBeNull();
    expect(edge.capture(upsert({ message: { stickerMessage: {} } }))).toBeNull();
    expect(makeEdge({ instanceName: null }).capture(upsert())).toBeNull();
  });

  it('toque no 👍/👎 não é espelhado (já vira a linha de feedback)', () => {
    const message = { buttonsResponseMessage: { selectedButtonId: 'fb_up' } };
    expect(makeEdge().capture(upsert({ message }))).toBeNull();
  });

  it('envelope fora do contrato ou de outro evento → null, sem lançar', () => {
    const edge = makeEdge();
    expect(edge.capture('lixo')).toBeNull();
    expect(edge.capture({ ...upsert(), event: 'connection.update' })).toBeNull();
    expect(edge.capture({ ...upsert(), data: { key: { remoteJid: JID } } })).toBeNull();
  });
});
