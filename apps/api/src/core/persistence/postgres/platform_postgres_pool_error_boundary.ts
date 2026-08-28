export interface PostgresPoolErrorEmitter {
  on(event: "error", listener: (error: Error) => void): unknown;
}

export interface PostgresPoolErrorBoundaryOptions {
  pool: PostgresPoolErrorEmitter;
  label: string;
  onError?: (message: string) => void;
  logger?: Pick<Console, "warn">;
}

export function attachPostgresPoolErrorBoundary(options: PostgresPoolErrorBoundaryOptions): void {
  const logger = options.logger ?? console;
  options.pool.on("error", (error) => {
    const message = postgresPoolErrorMessage(error);
    options.onError?.(message);
    logger.warn(`[${options.label}] idle PostgreSQL connection error: ${message}`);
  });
}

export function postgresPoolErrorMessage(error: unknown): string {
  const code = postgresErrorCode(error);
  const raw = error instanceof Error ? error.message : String(error);
  const message = raw
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+(?::[^\s/@]*)?@/giu, "$1****@")
    .replace(/[\r\n]+/gu, " ")
    .trim() || "unknown PostgreSQL pool error";
  return code ? `${message} (${code})` : message;
}

function postgresErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = String(error.code ?? "").trim();
  return code || undefined;
}
