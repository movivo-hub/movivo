import { useSyncExternalStore } from 'react';

import type { SubscriptionPlanId } from '@movivo/shared';

type Listener = () => void;

let selected: SubscriptionPlanId | null = null;
const listeners = new Set<Listener>();

export function getSelectedPlan(): SubscriptionPlanId | null {
  return selected;
}

export function selectPlan(plan: SubscriptionPlanId | null): void {
  if (plan === selected) return;
  selected = plan;
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getServerSnapshot(): null {
  return null;
}

export function useSelectedPlan(): SubscriptionPlanId | null {
  return useSyncExternalStore(subscribe, getSelectedPlan, getServerSnapshot);
}
