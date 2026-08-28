import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { parseSingleFileMultipart, requireMultipartFile, type ParsedMultipartRequest } from "./multipart.js";

test("multipart parser streams one standard file field to bounded temporary storage", async () => {
  const serialized = await multipartRequest([
    { name: "file", fileName: "evidence.txt", mimeType: "text/plain", content: "streamed evidence" }
  ]);
  const parsed = await parseSingleFileMultipart(serialized.headers, Readable.from(serialized.body));
  try {
    assert.equal(parsed.fieldName, "file");
    assert.equal(parsed.fileName, "evidence.txt");
    assert.equal(parsed.mimeType, "text/plain");
    assert.equal(parsed.sizeBytes, Buffer.byteLength("streamed evidence"));
    assert.equal((await parsed.readBuffer(1024)).toString("utf8"), "streamed evidence");
    const chunks: Buffer[] = [];
    for await (const chunk of parsed.stream()) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString("utf8"), "streamed evidence");
  } finally {
    await parsed.cleanup();
  }
});

test("multipart route contract rejects legacy binary uploads and non-file field names", async () => {
  const legacy = Readable.from([]) as ParsedMultipartRequest;
  legacy.headers = { "content-type": "application/octet-stream", "x-file-name": "legacy.bin" };
  assert.throws(() => requireMultipartFile(legacy, 1024, "attachment"), /requires multipart\/form-data/);

  const serialized = await multipartRequest([
    { name: "asset", fileName: "wrong.bin", mimeType: "application/octet-stream", content: "x" }
  ]);
  const parsed = await parseSingleFileMultipart(serialized.headers, Readable.from(serialized.body));
  try {
    const request = Readable.from([]) as ParsedMultipartRequest;
    request.headers = serialized.headers;
    request.platformMultipartFile = parsed;
    assert.throws(() => requireMultipartFile(request, 1024, "attachment"), /must be named 'file'/);
  } finally {
    await parsed.cleanup();
  }
});

async function multipartRequest(files: Array<{
  name: string;
  fileName: string;
  mimeType: string;
  content: string;
}>) {
  const body = new FormData();
  for (const file of files) {
    body.append(file.name, new Blob([file.content], { type: file.mimeType }), file.fileName);
  }
  const request = new Request("http://localhost/upload", { method: "POST", body });
  return {
    headers: Object.fromEntries(request.headers.entries()),
    body: Buffer.from(await request.arrayBuffer())
  };
}
