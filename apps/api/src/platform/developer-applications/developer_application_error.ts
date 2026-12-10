export class DeveloperApplicationError extends Error {
  readonly details: Record<string, unknown>;

  constructor(
    message: string,
    readonly status = 400,
    code = "DEVELOPER_APPLICATION_ERROR",
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.details = { code, ...details };
  }
}
