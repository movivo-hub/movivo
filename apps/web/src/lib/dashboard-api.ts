import { captureEvent } from './analytics/posthog';

export class DashboardApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function captureDashboardEvent(
  name: string,
  properties: Record<string, unknown> = {},
): void {
  captureEvent(name, properties);
}
