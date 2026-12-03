import type { SubscriptionPlanId } from '@movivo/shared';

import { captureEvent } from '@/lib/analytics/posthog';

export const LANDING_EVENTS = {
  heroStartTrial: 'hero_start_trial',
  heroLearnMore: 'hero_learn_more',
  navStartTrial: 'nav_start_trial',
  whatsappStart: 'whatsapp_start_trial',
  followUpStart: 'follow_up_start_trial',
  pricingStartTrial: 'pricing_start_trial',
  stickyMobileStartTrial: 'sticky_mobile_start_trial',
  finalStartTrial: 'final_start_trial',
  footerStartTrial: 'footer_start_trial',
} as const;

export type LandingCtaEvent = (typeof LANDING_EVENTS)[keyof typeof LANDING_EVENTS];

export const LANDING_SECTIONS = [
  'hero',
  'problem',
  'solution',
  'how_it_works',
  'whatsapp',
  'modalities',
  'nutrition',
  'follow_up',
  'audience',
  'pricing',
  'trust',
  'faq',
] as const;

export type LandingSection = (typeof LANDING_SECTIONS)[number];

export type PlanSelectEvent = `pricing_select_${Lowercase<SubscriptionPlanId>}`;
export type SectionViewEvent = `section_view_${LandingSection}`;

export type LandingEvent =
  | LandingCtaEvent
  | PlanSelectEvent
  | SectionViewEvent
  | 'form_started'
  | 'faq_item_open'
  | 'footer_instagram_click';

export function planSelectEvent(plan: SubscriptionPlanId): PlanSelectEvent {
  return `pricing_select_${plan.toLowerCase() as Lowercase<SubscriptionPlanId>}`;
}

export function sectionViewEvent(section: LandingSection): SectionViewEvent {
  return `section_view_${section}`;
}

export function trackLandingEvent(
  event: LandingEvent,
  properties?: { plan?: SubscriptionPlanId; item?: string },
): void {
  captureEvent(event, properties);
}
