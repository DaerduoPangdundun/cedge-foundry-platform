import { createHash } from "node:crypto";
import { PlatformProjectError } from "../model/platform_project_errors.js";

export async function readExactProjectResourceFileBlob(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > maxBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    chunks.push(chunk);
  }
  if (totalBytes !== expectedBytes) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
  return Buffer.concat(chunks, totalBytes);
}

export async function* verifiedProjectResourceFileBlobStream(
  stream: AsyncIterable<Buffer>,
  expectedBytes: number,
  maxBytes: number,
  expectedSha256: string
): AsyncIterable<Buffer> {
  if (
    !Number.isSafeInteger(expectedBytes)
    || expectedBytes < 0
    || !Number.isSafeInteger(maxBytes)
    || maxBytes < 0
    || expectedBytes > maxBytes
    || !/^[a-f0-9]{64}$/u.test(expectedSha256)
  ) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
  const digest = createHash("sha256");
  let totalBytes = 0;
  for await (const value of stream) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    totalBytes += chunk.byteLength;
    if (totalBytes > expectedBytes || totalBytes > maxBytes) {
      throw new PlatformProjectError("resource file integrity check failed", 500);
    }
    digest.update(chunk);
    yield chunk;
  }
  if (totalBytes !== expectedBytes || digest.digest("hex") !== expectedSha256) {
    throw new PlatformProjectError("resource file integrity check failed", 500);
  }
}
