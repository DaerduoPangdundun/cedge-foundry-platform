/** Domain error shared by application execution and transport adapters. */
export class FreeApplicationTaskError extends Error {
  readonly publicMessage: string;
  constructor(message: string, readonly status = 400) { super(message); this.publicMessage = message; }
}
