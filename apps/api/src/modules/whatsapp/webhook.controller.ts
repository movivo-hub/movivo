import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { type RawBodyRequest } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { type Request } from 'express';

import { WhatsappInboundService } from './whatsapp-inbound.service';

const EVOLUTION_THROTTLE = { default: { limit: 300, ttl: 60_000 } };

@ApiTags('WhatsApp')
@Controller('webhook')
@UseGuards(ThrottlerGuard)
export class WebhookController {
  constructor(private readonly inbound: WhatsappInboundService) {}

  @Post('whatsapp/evolution')
  @HttpCode(HttpStatus.OK)
  @Throttle(EVOLUTION_THROTTLE)
  @ApiOperation({
    summary: 'Entrada de mensagens do WhatsApp (EvolutionAPI)',
    description:
      'Autenticado pelo token configurado na EvolutionAPI. Responde 200 sem processar IA na thread do webhook.',
  })
  @ApiResponse({
    status: 200,
    description: 'Sempre 200; entregas inválidas são descartadas.',
  })
  async whatsappEvolution(
    @Req() req: RawBodyRequest<Request>,
    @Body() body: unknown,
  ): Promise<{ ok: true }> {
    await this.inbound.ingest({
      provider: 'EVOLUTION',
      rawBody: req.rawBody,
      headers: flattenHeaders(req),
      body,
      correlationId: correlationId(req),
    });
    return { ok: true };
  }
}

function flattenHeaders(req: Request): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    out[name.toLowerCase()] = Array.isArray(value) ? value[0] : value;
  }
  return out;
}

function correlationId(req: Request): string {
  const value = req.headers['x-correlation-id'] ?? req.headers['x-request-id'] ?? '';
  const fromHeader = String(Array.isArray(value) ? (value[0] ?? '') : value).trim();
  if (fromHeader.length > 0) return fromHeader;
  const requestId = (req as Request & { id?: unknown }).id;
  return typeof requestId === 'string' && requestId.length > 0 ? requestId : randomUUID();
}
