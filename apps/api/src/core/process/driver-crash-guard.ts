const DRIVER_FRAME = /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?postgres\/.*connection\.js/;

export function isPostgresDriverWriteCrash(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /Cannot read properties of null \(reading 'write'\)/.test(error.message) &&
    DRIVER_FRAME.test(error.stack ?? '')
  );
}

interface GuardLogger {
  error(payload: Record<string, unknown>, message: string): void;
  fatal(payload: Record<string, unknown>, message: string): void;
}

export function installPostgresDriverCrashGuard(
  logger: GuardLogger,
  proc: Pick<NodeJS.Process, 'on' | 'exit' | 'listenerCount'> = process,
): boolean {
  const MARK = 'movivo-postgres-crash-guard';
  if ((proc as unknown as Record<string, unknown>)[MARK]) return false;
  (proc as unknown as Record<string, unknown>)[MARK] = true;

  proc.on('uncaughtException', (error: unknown) => {
    if (isPostgresDriverWriteCrash(error)) {
      logger.error(
        { event: 'postgres_driver_write_after_close' },
        'conexão com o banco encerrada no meio de uma escrita; processo mantido',
      );
      return;
    }
    logger.fatal(
      { event: 'uncaught_exception', err: String((error as Error | undefined)?.stack ?? error) },
      'exceção não capturada; encerrando',
    );
    proc.exit(1);
  });
  return true;
}
