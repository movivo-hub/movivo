import {
  basisPointsToPercent,
  percentToBasisPoints,
  type couponInputSchema,
  type CouponAppliesTo,
  type CouponDiscountType,
  type SubscriptionPlanId,
} from '@movivo/shared';
import type { z } from 'zod';

import type { InfluencerCouponRow } from '../../../core/database/schema';

export function couponValues(input: z.output<typeof couponInputSchema>) {
  return {
    code: input.code,
    label: input.label ?? null,
    discountType: input.discountType,
    discountValue:
      input.discountType === 'PERCENT'
        ? percentToBasisPoints(input.discountValue)
        : Math.round(input.discountValue),
    appliesTo: input.appliesTo,
    plans: input.plans,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    maxRedemptions: input.maxRedemptions,
    active: input.active,
  };
}

export function couponView(coupon: InfluencerCouponRow) {
  const type = coupon.discountType as CouponDiscountType;
  return {
    id: coupon.id,
    code: coupon.code,
    label: coupon.label,
    discountType: type,
    discountValue:
      type === 'PERCENT' ? basisPointsToPercent(coupon.discountValue) : coupon.discountValue,
    appliesTo: coupon.appliesTo as CouponAppliesTo,
    plans: (coupon.plans as SubscriptionPlanId[] | null) ?? null,
    startsOn: coupon.startsOn,
    endsOn: coupon.endsOn,
    maxRedemptions: coupon.maxRedemptions,
    active: coupon.active,
    createdAt: coupon.createdAt.toISOString(),
  };
}
