import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import type { NotepadAiRequest } from "#shared/notepad-ai";
import { createPlatformNotepadAiDocumentReview } from "./platform_notepad_ai_document_review.js";

describe("Notepad AI document review tool", () => {
  it("produces bounded node-addressed terminology diagnostics without editor authority", async () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "policy-a", paragraphStyle: "normal" },
      content: [{ type: "text", text: "Every owner must preserve the audit trail. 负责人应完成双人验证。" }]
    }];
    const result = await createPlatformNotepadAiDocumentReview(content).review(request());
    assert.ok(result.diagnosticCount >= 3);
    assert.ok(result.evidence.every((entry) => entry.sourceType === "toolResult"));
    assert.ok(result.evidence.every((entry) => entry.sourceRef.endsWith("#policy-a")));
    assert.match(result.evidence.map((entry) => entry.excerpt).join("\n"), /责任人 owner/u);
    assert.match(result.evidence.map((entry) => entry.excerpt).join("\n"), /审计追踪 audit trail/u);
  });

  it("rejects legacy or malformed document content", () => {
    assert.throws(() => createPlatformNotepadAiDocumentReview({ body: "legacy" }), /current Notepad document contract/u);
  });
});

function request(): NotepadAiRequest {
  return {
    kind: "foundry.notepad.ai.request", protocolVersion: 1, requestId: "review-1",
    projectId: "project-a", documentId: "document-a", runMode: "quick", intent: "review",
    instruction: "Review bilingual terminology consistency.", locale: "zh-CN",
    revision: { editorSchemaVersion: 1, collaborationProtocolVersion: 1, yjsStateVector: "state", capturedAt: "2026-07-13T00:00:00.000Z" },
    selection: { yjsField: "default", sectionId: "root", from: 0, to: 0, nodeIds: [], selectedText: "", truncated: false },
    allowedOperations: ["replaceText"], allowPlatformTools: false, maxProposalOperations: 8
  };
}
