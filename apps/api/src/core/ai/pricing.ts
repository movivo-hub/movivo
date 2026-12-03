interface Pricing {
  input: number;
  cached: number;
  output: number;
}
const DEFAULT_PRICING: Pricing = { input: 2.0, cached: 0.5, output: 8.0 };
const PRICING: Record<string, Pricing> = {
  'deepseek-v4-pro': { input: 1.32, cached: 0.044, output: 3.96 },
  'deepseek-v4-flash': { input: 0.44, cached: 0.014, output: 1.32 },
  'deepseek-flash': { input: 0.3, cached: 0.006, output: 1.2 },
  'gpt-4.1': DEFAULT_PRICING,
  'claude-sonnet-4-5': { input: 3.0, cached: 0.3, output: 15.0 },
};

export function costBrl(
  model: string,
  usage: { tokensInput: number; tokensCached: number; tokensOutput: number },
  usdBrlRate: number,
): number {
  const p = PRICING[model] ?? DEFAULT_PRICING;
  const usd =
    (usage.tokensInput * p.input + usage.tokensCached * p.cached + usage.tokensOutput * p.output) /
    1_000_000;
  return usd * usdBrlRate;
}
