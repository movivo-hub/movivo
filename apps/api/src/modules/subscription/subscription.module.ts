import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../../core/config';
import { JobsModule } from '../jobs/jobs.module';
import { ShortLinkModule } from '../short-link/short-link.module';
import { MockGateway } from './payment/mock-gateway';
import { type PaymentGateway, PAYMENT_GATEWAY } from './payment/payment-gateway.types';
import { AsaasGateway } from './payment/real-gateways';
import { CheckoutTokenService } from './checkout-token.service';
import { ConversionSequenceWorker } from './conversion-sequence.worker';
import { PaymentReconciliationWorker } from './payment-reconciliation.worker';
import { PaymentWebhookController } from './payment-webhook.controller';
import { PaymentWebhookService } from './payment-webhook.service';
import { SubscriptionAccessService } from './subscription-access.service';
import { SubscriptionController } from './subscription.controller';
import { SubscriptionPeriodScheduler } from './subscription-period.scheduler';
import { SubscriptionRepository } from './subscription.repository';
import { CouponService } from './coupon.service';
import { SubscriptionService } from './subscription.service';

@Module({
  imports: [
    JobsModule,
    ShortLinkModule,
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 60 }] }),
  ],
  controllers: [PaymentWebhookController, SubscriptionController],
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [AppConfigService, PinoLogger],
      useFactory: (config: AppConfigService, logger: PinoLogger): PaymentGateway => {
        const p = config.payment;
        if (p.provider === 'ASAAS' && p.asaasApiKey) {
          return new AsaasGateway(
            () => config.payment.asaasApiKey,
            () => config.payment.asaasWebhookSecret,
            p.asaasApiUrl,
            p.timeoutMs,
          );
        }
        return new MockGateway(logger);
      },
    },
    SubscriptionRepository,
    CheckoutTokenService,
    SubscriptionService,
    CouponService,
    SubscriptionAccessService,
    PaymentWebhookService,
    ConversionSequenceWorker,
    PaymentReconciliationWorker,
    SubscriptionPeriodScheduler,
  ],
  exports: [SubscriptionService, CouponService, PAYMENT_GATEWAY],
})
export class SubscriptionModule {}
