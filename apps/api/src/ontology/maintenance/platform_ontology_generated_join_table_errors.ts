export class PlatformGeneratedJoinTableError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PlatformGeneratedJoinTableError";
    this.status = status;
  }
}
