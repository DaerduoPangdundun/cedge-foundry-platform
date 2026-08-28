import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createNotepadSchemaExtensions } from "./schema.js";
import { parseNotepadInterchange, serializeNotepadInterchange } from "./interchange.js";

const bilingualMarkdown = `# 企业物流政策 Enterprise Logistics Policy

本政策用于规范国内运输、cross-border delivery 与退换货流程。Customer service must verify the order ID, delivery address, and risk level before creating a shipment request. 对于华东区域，标准件应在 24 小时内出库；for remote regions, the promised lead time is 3–5 business days. 所有承运商必须回传 tracking number，并在异常发生后的 2 小时内提交 incident report。

## 服务原则 Service principles

- **准确性 Accuracy**：地址、物料编码和数量必须完成 double-check。
- _透明性 Transparency_：延迟超过 12 小时，应主动发送 bilingual notification。
- [安全入口](https://example.com/policy "企业政策")：仅允许受控链接。

1. 客户提交 refund request。
2. 运营团队核验 package status。
3. 财务团队在 5 个工作日内完成 settlement。

> 紧急安全事件使用 24/7 escalation channel。  
> Never ask a customer to send passwords or private keys.

\`\`\`text
物流事件编号: CN-2026-0713
owner: operations@example.com
\`\`\`

<!-- notepad:page-break -->

---`;

test("Notepad imports and exports a governed 300+ character bilingual Markdown subset", () => {
  assert.ok(bilingualMarkdown.length > 300);
  const parsed = parseNotepadInterchange(bilingualMarkdown, "markdown");
  assert.deepEqual(parsed.diagnostics, []);
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON(parsed.document);
  assert.match(document.textContent, /企业物流政策 Enterprise Logistics Policy/);
  assert.equal(document.child(0).type.name, "heading");
  assert.equal(document.child(2).type.name, "heading");
  assert.equal(document.child(3).type.name, "bulletList");
  assert.equal(document.child(4).type.name, "orderedList");
  assert.equal(document.child(5).type.name, "blockquote");
  assert.equal(document.child(6).type.name, "codeBlock");
  assert.equal(document.child(7).type.name, "pageBreak");
  assert.equal(document.child(8).type.name, "horizontalRule");

  const exported = serializeNotepadInterchange(document, "markdown");
  assert.deepEqual(exported.diagnostics, []);
  assert.match(exported.content, /^# 企业物流政策 Enterprise Logistics Policy/);
  assert.match(exported.content, /\[安全入口\]\(https:\/\/example\.com\/policy "企业政策"\)/);
  assert.match(exported.content, /<!-- notepad:page-break -->/);
  const roundTrip = schema.nodeFromJSON(parseNotepadInterchange(exported.content, "markdown").document);
  assert.equal(roundTrip.textContent, document.textContent);
});

test("Notepad plain text keeps bilingual paragraphs and explicit line breaks", () => {
  const parsed = parseNotepadInterchange("第一段 First paragraph\r\n第二行 second line\r\n\r\n退款政策 Refund policy", "plainText");
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON(parsed.document);
  assert.equal(document.childCount, 2);
  assert.equal(document.child(0).child(1).type.name, "hardBreak");
  assert.equal(serializeNotepadInterchange(document, "plainText").content,
    "第一段 First paragraph\n第二行 second line\n\n退款政策 Refund policy");
});

test("Notepad degrades unsafe links and unsupported rich formatting with diagnostics", () => {
  const parsed = parseNotepadInterchange("[不要点击](javascript:alert(1)) safe text", "markdown");
  assert.deepEqual(parsed.diagnostics, [{ code: "unsafe-link", count: 1 }]);
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "styled" },
      content: [{ type: "text", text: "企业 policy", marks: [{ type: "underline" }] }]
    }]
  });
  assert.deepEqual(serializeNotepadInterchange(document, "markdown").diagnostics,
    [{ code: "unsupported-formatting", count: 1 }]);
});
