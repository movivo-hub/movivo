import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { type RawBodyRequest } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';

import { PaymentWebhookService } from './payment-webhook.service';

export const PAYMENT_SIGNATURE_HEADER = 'asaas-access-token';
export const PAYMENT_TIMESTAMP_HEADER = 'x-payment-timestamp';

export const PAYMENT_WEBHOOK_BODY_LIMIT = '100kb';

@ApiTags('Webhook de Pagamento')
@Controller('webhook')
export class PaymentWebhookController {
  constructor(private readonly webhook: PaymentWebhookService) {}

  @Post('payment')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Callback de evento de pagamento Asaas',
    description:
      'Chamado pelo Asaas, nunca pelo app cliente. Autenticado pelo `authToken` configurado ' +
      'no webhook e recebido em `asaas-access-token`. Responde 200 rápido e enfileira a conciliação — nada pesado ' +
      'roda inline. Idempotente por `(gateway, gateway_event_id)`.',
  })
  @ApiHeader({
    name: PAYMENT_SIGNATURE_HEADER,
    description: 'Auth Token configurado no webhook Asaas.',
  })
  @ApiResponse({ status: 200, description: 'Evento aceito e enfileirado para conciliação.' })
  @ApiResponse({
    status: 401,
    description: 'Token não validado — motivo específico nunca é exposto na resposta.',
  })
  @ApiResponse({ status: 429, description: 'Rate limit de 30/min por IP excedido.' })
  async payment(
    @Req() req: RawBodyRequest<Request>,
    @Body() _body: unknown,
  ): Promise<{ ok: true }> {
    const correlationId = String(
      req.headers['x-correlation-id'] ?? req.headers['x-request-id'] ?? '',
    );
    const verdict = await this.webhook.ingest({
      rawBody: req.rawBody,
      signature: header(req, PAYMENT_SIGNATURE_HEADER) ?? header(req, 'x-payment-signature'),
      timestamp: header(req, PAYMENT_TIMESTAMP_HEADER),
      correlationId,
    });
    if (verdict === 'REJECTED') throw new UnauthorizedException('credencial inválida');
    return { ok: true };
  }
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
