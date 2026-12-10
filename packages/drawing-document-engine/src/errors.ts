/** A bounded public worker rejection. stderr and executable paths are excluded. */
export class DrawingDocumentWorkerError extends Error {
  constructor(readonly code: string, message: string) {super(message); this.name = "DrawingDocumentWorkerError";}
}
