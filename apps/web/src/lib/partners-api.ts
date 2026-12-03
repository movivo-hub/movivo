import {
  partnersWriteResponseSchema,
  type PartnerPersonInput,
  type ReplacePartnersInput,
} from '@movivo/shared';

import { ControlCenterApiError } from './control-center-api';
import { call } from './marketing-api';

export function replacePartners(input: ReplacePartnersInput) {
  return call('POST', 'partners', partnersWriteResponseSchema, input);
}

export function updatePartnerPerson(id: string, input: PartnerPersonInput) {
  return call('PUT', `partners/people/${id}`, partnersWriteResponseSchema, input);
}

export function deleteCompanyDocument(id: string) {
  return call('POST', `partners/documents/${id}/delete`, partnersWriteResponseSchema, {});
}

export function companyDocumentDownloadUrl(id: string): string {
  return `/api/dashboard/control/partners/documents/${id}/download`;
}

export async function uploadCompanyDocument(form: FormData) {
  const response = await fetch('/api/dashboard/control/partners/documents', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    body: form,
  });
  const value = (await response.json().catch(() => null)) as { message?: unknown } | null;
  if (!response.ok) {
    const message =
      typeof value?.message === 'string' && value.message.length < 300
        ? value.message
        : response.status === 413
          ? 'O arquivo passa de 20 MB.'
          : 'Não foi possível guardar o documento.';
    throw new ControlCenterApiError(response.status, message);
  }
  return partnersWriteResponseSchema.parse(value);
}
