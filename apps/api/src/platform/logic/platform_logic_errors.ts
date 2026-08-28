export class LogicServiceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/**
 * A deliberately safe error whose message is intended to cross Function
 * consumption surfaces such as Workshop, Actions, and API Gateway.
 */
export class LogicUserFacingError extends LogicServiceError {
  readonly publicMessage: string;
  readonly details: { code: "FUNCTION_USER_FACING_ERROR"; userFacing: true };

  constructor(message: string) {
    const normalized = message.trim();
    if (!normalized) {
      throw new LogicServiceError("Function user-facing error message cannot be empty", 500);
    }
    super(normalized, 422);
    this.name = "LogicUserFacingError";
    this.publicMessage = normalized;
    this.details = {
      code: "FUNCTION_USER_FACING_ERROR",
      userFacing: true
    };
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function assertRequestObject(value: unknown, label: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    throw new LogicServiceError(`${label} request body must be an object`, 400);
  }
}
