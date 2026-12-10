/** Storage ownership and authorization belong to the hosting service. These are
 * sealed logical references, never paths supplied by a PDF client. */
export interface DrawingDocumentBlobStore {
  write(input: {
    collection: string; content: Buffer; fileName: string; mediaType: string;
    metadata: Record<string, unknown>;
  }): Promise<{blobRef: string; sha256: string; sizeBytes: number}>;
  stream(blobRef: string): AsyncIterable<Buffer>;
}
