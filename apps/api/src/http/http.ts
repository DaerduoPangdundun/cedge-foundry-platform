import type { IncomingMessage, ServerResponse } from "node:http";

export type ParsedBodyRequest = IncomingMessage & { platformParsedBody?: string; platformParsedBytes?: Buffer };
export const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024;

export class HttpBodyError extends Error {
  constructor(message: string, readonly status = 413) {
    super(message);
  }
}

export function sendJson(response: ServerResponse, value: unknown, status = 200): void {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length
  });
  response.end(body);
}

export function sendText(response: ServerResponse, value: string, status = 200): void {
  const body = Buffer.from(value, "utf8");
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.length
  });
  response.end(body);
}

export function sendOpenMetrics(response: ServerResponse, value: string, status = 200): void {
  const body = Buffer.from(value, "utf8");
  response.writeHead(status, {
    "Content-Type": "application/openmetrics-text; version=1.0.0; charset=utf-8",
    "Content-Length": body.length
  });
  response.end(body);
}

export async function readBody(
  request: IncomingMessage,
  maxBytes = MAX_REQUEST_BODY_BYTES
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_REQUEST_BODY_BYTES) {
    throw new Error(`request body limit must be between 1 and ${MAX_REQUEST_BODY_BYTES} bytes`);
  }
  const parsedBody = (request as ParsedBodyRequest).platformParsedBody;
  if (parsedBody !== undefined) {
    assertBodySize(Buffer.byteLength(parsedBody, "utf8"), maxBytes);
    return parsedBody;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    assertBodySize(totalBytes, maxBytes);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Reads an opaque request body without UTF-8 transcoding (uploads, archives, media). */
export async function readBuffer(
  request: IncomingMessage,
  maxBytes = MAX_REQUEST_BODY_BYTES
): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_REQUEST_BODY_BYTES) {
    throw new Error(`request body limit must be between 1 and ${MAX_REQUEST_BODY_BYTES} bytes`);
  }
  const parsed = (request as ParsedBodyRequest).platformParsedBytes;
  if (parsed) {
    assertBodySize(parsed.length, maxBytes);
    return parsed;
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    assertBodySize(totalBytes, maxBytes);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function assertBodySize(bytes: number, maxBytes: number): void {
  if (bytes > maxBytes) {
    throw new HttpBodyError("request body is too large", 413);
  }
}
