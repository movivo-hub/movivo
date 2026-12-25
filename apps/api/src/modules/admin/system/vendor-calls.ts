import { sql, type SQL } from 'drizzle-orm';

export const AI_VENDORS = [
  { vendor: 'DEEPSEEK', name: 'DeepSeek' },
  { vendor: 'ANTHROPIC', name: 'Anthropic (Claude)' },
  { vendor: 'OPENAI', name: 'OpenAI' },
  { vendor: 'GROQ', name: 'Groq (transcrição)' },
] as const;

export function vendorName(vendor: string): string {
  return AI_VENDORS.find((known) => known.vendor === vendor)?.name ?? vendor;
}

export const VENDOR_CALLS_24H: SQL = sql`
  select vendor, coalesce(model, '-') as model,
         case when status <> 'COMPLETED' then coalesce(error_code, 'DESCONHECIDO') end as error,
         created_at
  from model_runs
  where created_at >= now() - interval '24 hours' and vendor is not null
  union all
  select split_part(refusal, ':', 1), split_part(refusal, ':', 3), split_part(refusal, ':', 2),
         created_at
  from model_runs, unnest(string_to_array(input_snapshot->>'failover', ',')) as refusal
  where created_at >= now() - interval '24 hours'
`;
