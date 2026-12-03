import type { ZodType } from 'zod';
import { z } from 'zod';

export type OpenApiSchema = Record<string, unknown>;

export function zodSchemaToOpenApi(schema: ZodType): OpenApiSchema {
  return z.toJSONSchema(schema, { target: 'openapi-3.0', unrepresentable: 'any' }) as OpenApiSchema;
}
