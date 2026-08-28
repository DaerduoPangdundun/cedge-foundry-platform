export class MarketplaceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export class MarketplaceCommitOutcomeUnknownError extends MarketplaceError {
  readonly commitOutcomeUnknown = true;

  constructor(message: string, readonly cause?: unknown) {
    super(message, 503);
  }
}

export function isMarketplaceCommitOutcomeUnknown(
  error: unknown
): error is MarketplaceCommitOutcomeUnknownError {
  return error instanceof MarketplaceCommitOutcomeUnknownError;
}
