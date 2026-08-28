import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlatformProjectError } from "./platform_project_errors.js";
import {
  assertProjectResourceFileContentIntegrity,
  normalizeProjectResourceFileNames,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "./platform_project_resource_file_model.js";

describe("platform project resource file model", () => {
  it("normalizes resource file name arrays", () => {
    assert.deepEqual(normalizeProjectResourceFileNames([" a.txt ", "a.txt", "", 42, "b.pdf"]), ["a.txt", "b.pdf"]);
    assert.equal(normalizeProjectResourceFileNames(undefined), undefined);
    assert.equal(normalizeProjectResourceFileNames([]), undefined);
    assert.throws(
      () => normalizeProjectResourceFileNames("a.txt"),
      projectError("file names must be an array")
    );
  });

  it("normalizes uploaded files into metadata plus content blobs", () => {
    const files = normalizeUploadedProjectResourceFiles([
      {
        fileName: " Drawing Package.step ",
        mimeType: "model/step",
        contentBase64: Buffer.from("step content").toString("base64")
      }
    ], "project-1", "resource-1", "tester", "2026-05-24T00:00:00.000Z");

    assert.equal(files.length, 1);
    assert.match(files[0].fileId, /^file-drawing-package-step-[a-f0-9]{8}$/);
    assert.equal(files[0].fileName, "Drawing Package.step");
    assert.equal(files[0].mimeType, "model/step");
    assert.equal(files[0].sizeBytes, Buffer.byteLength("step content"));
    assert.match(files[0].sha256, /^[a-f0-9]{64}$/);
    assert.equal(files[0].content.toString("utf8"), "step content");
    files[0].storage = { kind: "blob-ref", blobRef: "local://project-1/resource-1/file-1" };
    const metadata = projectResourceFileMetadata(files[0]);
    assert.equal("storage" in metadata, false);
    assert.deepEqual(metadata, {
      projectId: "project-1",
      resourceId: "resource-1",
      fileId: files[0].fileId,
      fileName: "Drawing Package.step",
      mimeType: "model/step",
      sizeBytes: Buffer.byteLength("step content"),
      sha256: files[0].sha256,
      createdAt: "2026-05-24T00:00:00.000Z",
      createdBy: "tester"
    });
  });

  it("rejects invalid uploaded file payloads and detects integrity failures", () => {
    assert.throws(
      () => normalizeUploadedProjectResourceFiles("file", "project-1", "resource-1", "tester", "now"),
      projectError("uploaded files must be an array")
    );
    assert.throws(
      () => normalizeUploadedProjectResourceFiles([{ fileName: "x.txt" }], "project-1", "resource-1", "tester", "now"),
      projectError("uploaded file content is required")
    );

    const [file] = normalizeUploadedProjectResourceFiles([
      { fileName: "x.txt", contentBase64: Buffer.from("valid").toString("base64") }
    ], "project-1", "resource-1", "tester", "now");

    assert.doesNotThrow(() => assertProjectResourceFileContentIntegrity(file, Buffer.from("valid")));
    assert.throws(
      () => assertProjectResourceFileContentIntegrity(file, Buffer.from("invalid")),
      projectError("resource file integrity check failed", 500)
    );
  });

  it("allows the uploaded file byte limit to be raised by runtime config", () => {
    const previous = process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES;
    const payload = Buffer.alloc((5 * 1024 * 1024) + 1, "x");
    const uploaded = [{
      fileName: "large.bin",
      contentBase64: payload.toString("base64")
    }];

    try {
      delete process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES;
      assert.throws(
        () => normalizeUploadedProjectResourceFiles(uploaded, "project-1", "resource-1", "tester", "now"),
        projectError("uploaded file is too large", 413)
      );

      process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES = String(6 * 1024 * 1024);
      const files = normalizeUploadedProjectResourceFiles(uploaded, "project-1", "resource-1", "tester", "now");
      assert.equal(files[0].sizeBytes, payload.byteLength);
    } finally {
      if (previous === undefined) {
        delete process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES;
      } else {
        process.env.PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES = previous;
      }
    }
  });
});

function projectError(message: string, status = 400): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.ok(error instanceof PlatformProjectError);
    assert.equal(error.message, message);
    assert.equal(error.status, status);
    return true;
  };
}
