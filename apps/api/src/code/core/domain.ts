export type * from "#shared/code";

export interface CodeErrorOptions {
  status?: number;
  cause?: unknown;
}

export class CodeServiceError extends Error {
  readonly status: number;

  constructor(message: string, options: CodeErrorOptions = {}) {
    super(message);
    this.status = options.status ?? 400;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function requireCodeActor(actor: unknown, operation: string): string {
  if (typeof actor !== "string" || !actor.trim()) {
    throw new CodeServiceError(`verified actor is required for ${operation}`, { status: 401 });
  }
  return actor.trim();
}
