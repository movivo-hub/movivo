const PROBE_TIMEOUT_MS = 8000;

type TestResult = { ok: boolean; message: string };

export async function httpProbe(
  url: string,
  options: {
    method?: string;
    headers: Record<string, string>;
    body?: string;
    restrictedOk?: boolean;
  },
): Promise<TestResult> {
  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body,
      redirect: 'error',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (response.ok) return { ok: true, message: 'O serviço aceitou a credencial.' };
    if (options.restrictedOk && response.status === 401) {
      const text = await response.text().catch(() => '');
      if (text.includes('restricted_api_key')) {
        return { ok: true, message: 'Chave válida, com permissão só de envio.' };
      }
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        message: 'O serviço recusou a credencial (inválida, revogada ou sem permissão).',
      };
    }
    if (response.status === 404) {
      return { ok: false, message: 'Não encontrado: confira o ID ou o repositório.' };
    }
    return { ok: false, message: `O serviço respondeu ${response.status}.` };
  } catch {
    return { ok: false, message: 'Sem resposta do serviço (rede ou tempo esgotado).' };
  }
}
