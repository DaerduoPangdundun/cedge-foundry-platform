import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import { createPlatformNotepadAiDocumentReader } from "./platform_notepad_ai_document_reader.js";

describe("Notepad AI authoritative document reader", () => {
  it("returns server-owned outline and only explicitly requested stable nodes", async () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "heading", attrs: { nodeId: "heading-a", level: 1, paragraphStyle: "heading1" }, content: [{ type: "text", text: "物流政策 Logistics policy" }] },
      { type: "paragraph", attrs: { nodeId: "paragraph-a", paragraphStyle: "normal" }, content: [{ type: "text", text: "高价值订单需要 dual verification。" }] },
      { type: "heading", attrs: { nodeId: "heading-b", level: 2, paragraphStyle: "heading2" }, content: [{ type: "text", text: "签收规则 Acceptance" }] }
    ];
    const result = await createPlatformNotepadAiDocumentReader(content).read({
      nodeIds: ["paragraph-a", "missing", "paragraph-a"]
    });
    assert.deepEqual(result.outline, [
      { nodeId: "heading-a", level: 1, title: "物流政策 Logistics policy" },
      { nodeId: "heading-b", level: 2, title: "签收规则 Acceptance" }
    ]);
    assert.deepEqual(result.nodes, [{ nodeId: "paragraph-a", text: "高价值订单需要 dual verification。", truncated: false }]);
    assert.deepEqual(result.missingNodeIds, ["missing"]);
    assert.match(result.nearbyText, /\[heading-a\] 物流政策 Logistics policy/u);
    assert.match(result.nearbyText, /\[paragraph-a\] 高价值订单需要 dual verification/u);
    assert.match(result.nearbyText, /\[heading-b\] 签收规则 Acceptance/u);
  });

  it("bounds requested ids and rejects malformed content", async () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = Array.from({ length: 120 }, (_, index) => ({
      type: "paragraph",
      attrs: { nodeId: `p-${String(index)}`, paragraphStyle: "normal" },
      content: [{ type: "text", text: `段落 ${String(index)}` }]
    }));
    const result = await createPlatformNotepadAiDocumentReader(content).read({
      nodeIds: Array.from({ length: 120 }, (_, index) => `p-${String(index)}`)
    });
    assert.equal(result.nodes.length, 100);
    assert.ok(result.nearbyText.length <= 40_000);
    assert.throws(() => createPlatformNotepadAiDocumentReader({ body: "legacy" }), /current Notepad document contract/u);
  });
});
