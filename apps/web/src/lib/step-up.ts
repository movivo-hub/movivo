import { ControlCenterApiError } from './control-center-api';

export function isStepUpRequired(error: unknown): boolean {
  return error instanceof ControlCenterApiError && error.code === 'STEP_UP_REQUIRED';
}

export async function confirmIdentity(password: string, code: string): Promise<string | null> {
  const response = await fetch('/api/dashboard/step-up', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password, code }),
  });
  const value = (await response.json().catch(() => null)) as {
    expiresAt?: unknown;
    message?: unknown;
  } | null;
  if (!response.ok) {
    throw new ControlCenterApiError(
      response.status,
      typeof value?.message === 'string' ? value.message : 'Não foi possível confirmar.',
    );
  }
  return typeof value?.expiresAt === 'string' ? value.expiresAt : null;
}

export async function endStepUp(): Promise<void> {
  await fetch('/api/dashboard/step-up', { method: 'DELETE', credentials: 'same-origin' });
}
