interface Rates {
  input: number;
  cached: number;
  output: number;
  cacheWrite?: number;
}

interface ModelPricing {
  rates: Rates;
  offPeak?: (at: Date) => boolean;
}

export interface PricedUsage {
  tokensInput: number;
  tokensCached: number;
  tokensOutput: number;
  tokensCacheWrite?: number;
}

const TOKENS_PER_PRICE_UNIT = 1_000_000;
const OFF_PEAK_FACTOR = 0.5;
const SATURDAY = 6;
const SUNDAY = 0;
const DEEPSEEK_PEAK_HOURS_UTC: ReadonlyArray<readonly [number, number]> = [
  [1, 4],
  [6, 10],
];

export function deepSeekOffPeak(at: Date): boolean {
  const day = at.getUTCDay();
  if (day === SATURDAY || day === SUNDAY) return true;
  const hour = at.getUTCHours();
  return !DEEPSEEK_PEAK_HOURS_UTC.some(([from, to]) => hour >= from && hour < to);
}

const DEEPSEEK_FLASH: ModelPricing = {
  rates: { input: 0.3, cached: 0.006, output: 1.2 },
  offPeak: deepSeekOffPeak,
};
const GPT_4_1: ModelPricing = { rates: { input: 2.0, cached: 0.5, output: 8.0 } };

const PRICING: Record<string, ModelPricing> = {
  'deepseek-v4-pro': {
    rates: { input: 1.32, cached: 0.044, output: 3.96 },
    offPeak: deepSeekOffPeak,
  },
  'deepseek-flash': DEEPSEEK_FLASH,
  'deepseek-v4-flash': DEEPSEEK_FLASH,
  'gpt-4.1': GPT_4_1,
  'gpt-4.1-mini': { rates: { input: 0.4, cached: 0.1, output: 1.6 } },
  'gpt-6.1-sol': { rates: { input: 2.0, cached: 0.1, output: 10.0 } },
  'claude-sonnet-5-5': { rates: { input: 2.0, cached: 0.1, output: 10.0, cacheWrite: 2.5 } },
  'claude-sonnet-4-5': { rates: { input: 3.0, cached: 0.3, output: 15.0, cacheWrite: 3.75 } },
};

export function costBrl(model: string, usage: PricedUsage, usdBrlRate: number, at: Date): number {
  const pricing = PRICING[model] ?? GPT_4_1;
  const { input, cached, output } = pricing.rates;
  const written = usage.tokensCacheWrite ?? 0;
  const cacheWrite = pricing.rates.cacheWrite ?? input;
  const tokens =
    (usage.tokensInput - written) * input +
    written * cacheWrite +
    usage.tokensCached * cached +
    usage.tokensOutput * output;
  const factor = pricing.offPeak?.(at) ? OFF_PEAK_FACTOR : 1;
  return ((tokens * factor) / TOKENS_PER_PRICE_UNIT) * usdBrlRate;
}
