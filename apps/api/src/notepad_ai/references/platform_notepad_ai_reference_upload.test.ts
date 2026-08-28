import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  createPlatformNotepadAiReferenceUpload,
  PlatformNotepadAiReferenceUploadError
} from "./platform_notepad_ai_reference_upload.js";

test("Notepad AI reference upload stores bounded text with the original project file", async () => {
  const observed: Array<Record<string, unknown>> = [];
  const result = await createPlatformNotepadAiReferenceUpload(
    projects(observed),
    "project-a",
    { files: [{
      fileName: "shipping-brief.md",
      mimeType: "text/markdown",
      contentBase64: Buffer.from("Port closure begins at 18:00.").toString("base64")
    }] },
    { actor: "user-a" }
  );

  assert.equal(result.resource.resourceType, "upload-files");
  assert.equal(observed[0]?.actor, "user-a");
  assert.deepEqual(observed[0]?.fileNames, ["shipping-brief.md"]);
  assert.equal((observed[0]?.metadata as Record<string, unknown>).notepadAiReference, true);
  assert.match(String((observed[0]?.metadata as Record<string, unknown>).plainText), /Port closure begins at 18:00/u);
});

test("Notepad AI reference upload extracts an XLSX workbook before enabling retrieval", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Schedule");
  sheet.addRow(["Vessel", "ETA", "Berth"]);
  sheet.addRow(["Merlion Star", "2026-07-16 08:00", "B12"]);
  const content = Buffer.from(await workbook.xlsx.writeBuffer());
  const observed: Array<Record<string, unknown>> = [];

  await createPlatformNotepadAiReferenceUpload(
    projects(observed),
    "project-a",
    { files: [{
      fileName: "berth-schedule.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      contentBase64: content.toString("base64")
    }] },
    { actor: "user-a" }
  );

  const plainText = String((observed[0]?.metadata as Record<string, unknown>).plainText);
  assert.match(plainText, /Schedule/u);
  assert.match(plainText, /Merlion Star/u);
  assert.match(plainText, /B12/u);
});

test("Notepad AI reference upload rejects an unreadable binary instead of marking it ready", async () => {
  await assert.rejects(
    () => createPlatformNotepadAiReferenceUpload(
      projects([]),
      "project-a",
      { files: [{
        fileName: "scan.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("not a readable pdf").toString("base64")
      }] },
      { actor: "user-a" }
    ),
    (error: unknown) => error instanceof PlatformNotepadAiReferenceUploadError && error.status === 422
  );
});

function projects(observed: Array<Record<string, unknown>>): PlatformProjectService {
  return {
    createResource: async (projectId: string, request: Record<string, unknown>) => {
      observed.push(request);
      const metadata = request.metadata as Record<string, unknown>;
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-07-15T00:00:00.000Z",
        resource: {
          projectId,
          resourceId: "upload-reference-1",
          name: String(request.name),
          kind: "file",
          resourceType: "upload-files",
          status: "draft",
          icon: "upload",
          createdAt: "2026-07-15T00:00:00.000Z",
          createdBy: String(request.actor),
          updatedAt: "2026-07-15T00:00:00.000Z",
          updatedBy: String(request.actor),
          tags: ["notepad-ai-reference"],
          metadata
        }
      };
    }
  } as unknown as PlatformProjectService;
}
