import { describe, expect, it } from 'vitest';

import { canonicalChannel, channelLabel, normalizeAttribution } from './attribution';
import { parseMarketingPeriodDays } from './schemas/marketing-analytics.schema';

describe('primeiro toque com influenciador', () => {
  it('guarda o código do link de afiliado e o cupom saneados', () => {
    const record = normalizeAttribution({ referralCode: ' Maria-Souza ', couponCode: 'maria15' });
    expect(record.referralCode).toBe('maria-souza');
    expect(record.couponCode).toBe('MARIA15');
  });

  it('descarta código fora do formato, sem derrubar o cadastro', () => {
    const record = normalizeAttribution({ referralCode: '<script>', couponCode: 'a b' });
    expect(record.referralCode).toBeNull();
    expect(record.couponCode).toBeNull();
    expect(record.utmSource).toBe('desconhecida');
  });
});

describe('canal em linguagem natural', () => {
  it('links de influenciador caem no canal Influenciadores', () => {
    expect(canonicalChannel('influenciador', 'parceria').channel).toBe('influenciador');
    expect(channelLabel('influenciador')).toBe('Influenciadores');
  });

  it('nunca mostra o código cru', () => {
    expect(channelLabel('meta_ads')).toBe('Anúncios no Instagram/Facebook');
    expect(channelLabel('desconhecida')).toBe('Origem desconhecida');
    expect(channelLabel('nao_mapeado')).toBe('Origem não reconhecida');
    expect(channelLabel('novo_canal')).toBe('novo canal');
  });
});

describe('período de Marketing', () => {
  it('aceita 7/30/90 e cai em 30 no resto', () => {
    expect(parseMarketingPeriodDays('7')).toBe(7);
    expect(parseMarketingPeriodDays(90)).toBe(90);
    expect(parseMarketingPeriodDays('45')).toBe(30);
    expect(parseMarketingPeriodDays(undefined)).toBe(30);
  });
});
