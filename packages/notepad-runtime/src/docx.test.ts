import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import JSZip from "jszip";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  NOTEPAD_DOCUMENT_CONTENT_KIND,
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  NOTEPAD_EDITOR_SCHEMA_VERSION,
  type NotepadDocumentContentEnvelope,
  type NotepadDocumentNode
} from "#shared/notepad";
import { createNotepadSchemaExtensions } from "./schema.js";
import { exportNotepadDocx, importNotepadDocx } from "./docx.js";

const longBilingualText = "企业物流政策用于统一国内运输、cross-border delivery、退款和异常升级的处理标准。Customer service must verify the order ID, delivery address, risk level and tracking number before creating a shipment request. 华东区域标准件应在 24 小时内出库；remote regions should receive a promised lead time of 3–5 business days。所有承运商必须在异常发生后的 2 小时内提交 incident report，并保留完整 audit evidence。客服回复应先说明原因，再提供 owner、next checkpoint 和明确时间，不得记录 password、private key 或 access token。This mixed Chinese-English paragraph deliberately exceeds three hundred characters together with the remaining policy sections so import and export tests exercise realistic business text instead of short ASCII fixtures。";

test("Notepad DOCX adapter round trips a 300+ character bilingual Word document through OOXML", async () => {
  const content = docxFixture();
  assert.ok(JSON.stringify(content.document).length > 300);
  const exported = await exportNotepadDocx(content, { title: "企业物流政策 Enterprise Logistics Policy", creator: "Platform Admin" });
  assert.equal(exported.bytes[0], 0x50);
  assert.equal(exported.bytes[1], 0x4b);
  assert.deepEqual(exported.diagnostics, []);

  const zip = await JSZip.loadAsync(exported.bytes);
  for (const path of ["[Content_Types].xml", "word/document.xml", "word/styles.xml", "word/numbering.xml", "word/header1.xml", "word/footer1.xml"]) {
    assert.ok(zip.file(path), `missing ${path}`);
  }
  const documentXml = await zip.file("word/document.xml")!.async("string");
  assert.match(documentXml, /Heading1/);
  assert.match(documentXml, /w:hyperlink/);
  assert.match(documentXml, /w:tbl/);

  const imported = await importNotepadDocx(exported.bytes);
  assert.equal(imported.title, "企业物流政策 Enterprise Logistics Policy");
  assert.deepEqual(imported.diagnostics, []);
  assert.equal(imported.pageSetup?.pageSize, "A4");
  assert.equal(imported.pageSetup?.orientation, "portrait");
  assert.equal(imported.pageSetup?.headerDistanceMm, 9.5);
  assert.equal(imported.pageSetup?.footerDistanceMm, 14.2);
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON(imported.document);
  assert.match(document.textContent, /企业物流政策 Enterprise Logistics Policy/);
  assert.match(document.textContent, /cross-border delivery/);
  assert.match(document.textContent, /Governance\u00a0Policy and end-to-end\u2011review/);
  assert.equal(document.child(0).type.name, "heading");
  assert.equal(document.child(2).type.name, "bulletList");
  assert.equal(document.child(3).type.name, "orderedList");
  assert.equal(document.child(4).type.name, "table");
  assert.equal(document.child(5).type.name, "pageBreak");
  assert.equal(document.child(1).child(1).marks.some((mark) => mark.type.name === "bold"), true);
  assert.equal(document.child(1).child(2).marks.some((mark) => mark.type.name === "link"), true);
});

test("Notepad DOCX adapter rejects macro-enabled and malformed packages", async () => {
  const macroZip = new JSZip();
  macroZip.file("word/document.xml", "<w:document/>");
  macroZip.file("word/vbaProject.bin", new Uint8Array([1, 2, 3]));
  const macroBytes = await macroZip.generateAsync({ type: "uint8array" });
  await assert.rejects(() => importNotepadDocx(macroBytes), /Macro-enabled/);
  await assert.rejects(() => importNotepadDocx(new Uint8Array([1, 2, 3])), /valid ZIP/);
});

test("Notepad DOCX adapter rejects oversized expanded entries before decompression", async () => {
  const exported = await exportNotepadDocx(docxFixture());
  const forged = forgeCentralDirectoryUncompressedSize(exported.bytes, "word/document.xml", 17 * 1024 * 1024);
  await assert.rejects(
    () => importNotepadDocx(forged),
    /entry exceeds the supported uncompressed size/
  );
});

test("Notepad DOCX adapter preserves Word JIS B4, JIS B5 and Executive paper sizes", async () => {
  for (const pageSize of ["B4Jis", "B5Jis", "Executive"] as const) {
    const content = docxFixture();
    content.pageSetup.pageSize = pageSize;
    const exported = await exportNotepadDocx(content, { title: `Paper ${pageSize}` });
    const imported = await importNotepadDocx(exported.bytes);
    assert.equal(imported.pageSetup?.pageSize, pageSize);
    assert.equal(imported.pageSetup?.orientation, "portrait");
  }
});

function docxFixture(): NotepadDocumentContentEnvelope {
  const emptyRegion = (id: string): NotepadDocumentNode => ({
    type: "doc",
    content: [{ type: "paragraph", attrs: { nodeId: id } }]
  });
  return {
    kind: NOTEPAD_DOCUMENT_CONTENT_KIND,
    version: NOTEPAD_DOCUMENT_CONTENT_VERSION,
    editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
    collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    pageSetup: {
      pageSize: "A4",
      orientation: "portrait",
      marginTopMm: 25,
      marginRightMm: 20,
      marginBottomMm: 25,
      marginLeftMm: 20,
      headerDistanceMm: 9.5,
      footerDistanceMm: 14.2
    },
    pageRegionOptions: { differentFirstPage: false, differentOddEven: false },
    header: {
      type: "doc",
      content: [{ type: "paragraph", attrs: { nodeId: "header" }, content: [{ type: "text", text: "企业政策 Enterprise Policy" }] }]
    },
    firstPageHeader: emptyRegion("first-header"),
    evenPageHeader: emptyRegion("even-header"),
    footer: {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "footer" },
        content: [
          { type: "text", text: "第 " },
          { type: "pageField", attrs: { nodeId: "page", fieldKind: "pageNumber" } },
          { type: "text", text: " 页 / Page" }
        ]
      }]
    },
    firstPageFooter: emptyRegion("first-footer"),
    evenPageFooter: emptyRegion("even-footer"),
    document: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { nodeId: "title", level: 1 },
          content: [{ type: "text", text: "企业物流政策 Enterprise Logistics Policy" }]
        },
        {
          type: "paragraph",
          attrs: { nodeId: "body", spaceAfterPt: 8, lineSpacing: 1.5 },
          content: [
            { type: "text", text: longBilingualText.slice(0, 90) },
            { type: "text", text: longBilingualText.slice(90, 170), marks: [{ type: "bold" }] },
            {
              type: "text",
              text: `${longBilingualText.slice(170)} Governance\u00a0Policy and end-to-end\u2011review`,
              marks: [{ type: "link", attrs: { href: "https://example.com/policy", target: null, rel: null, class: null, title: null } }]
            }
          ]
        },
        {
          type: "bulletList",
          attrs: { nodeId: "bullets" },
          content: [
            { type: "listItem", attrs: { nodeId: "bullet-1" }, content: [{ type: "paragraph", attrs: { nodeId: "bullet-p1" }, content: [{ type: "text", text: "准确性 Accuracy：物料编码必须 double-check。" }] }] },
            { type: "listItem", attrs: { nodeId: "bullet-2" }, content: [{ type: "paragraph", attrs: { nodeId: "bullet-p2" }, content: [{ type: "text", text: "透明性 Transparency：延迟超过 12 小时主动通知。" }] }] }
          ]
        },
        {
          type: "orderedList",
          attrs: { nodeId: "steps", start: 1 },
          content: [
            { type: "listItem", attrs: { nodeId: "step-1" }, content: [{ type: "paragraph", attrs: { nodeId: "step-p1" }, content: [{ type: "text", text: "客户提交 refund request。" }] }] },
            { type: "listItem", attrs: { nodeId: "step-2" }, content: [{ type: "paragraph", attrs: { nodeId: "step-p2" }, content: [{ type: "text", text: "运营团队核验 package status。" }] }] }
          ]
        },
        {
          type: "table",
          attrs: { nodeId: "table" },
          content: [
            {
              type: "tableRow",
              attrs: { nodeId: "row-header" },
              content: [
                { type: "tableHeader", attrs: { nodeId: "h1", colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", attrs: { nodeId: "hp1" }, content: [{ type: "text", text: "区域 Region" }] }] },
                { type: "tableHeader", attrs: { nodeId: "h2", colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", attrs: { nodeId: "hp2" }, content: [{ type: "text", text: "时效 SLA" }] }] }
              ]
            },
            {
              type: "tableRow",
              attrs: { nodeId: "row-body" },
              content: [
                { type: "tableCell", attrs: { nodeId: "c1", colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", attrs: { nodeId: "cp1" }, content: [{ type: "text", text: "华东 East China" }] }] },
                { type: "tableCell", attrs: { nodeId: "c2", colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "paragraph", attrs: { nodeId: "cp2" }, content: [{ type: "text", text: "24 小时 / hours" }] }] }
              ]
            }
          ]
        },
        { type: "pageBreak", attrs: { nodeId: "page-break" } },
        { type: "paragraph", attrs: { nodeId: "closing" }, content: [{ type: "text", text: "审批记录 Approval record" }] }
      ]
    },
    sectionOverrides: []
  };
}

function forgeCentralDirectoryUncompressedSize(bytes: Uint8Array, entryName: string, size: number): Uint8Array {
  const forged = bytes.slice();
  const view = new DataView(forged.buffer, forged.byteOffset, forged.byteLength);
  const decoder = new TextDecoder();
  for (let offset = 0; offset + 46 <= forged.length; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;
    const fileNameBytes = view.getUint16(offset + 28, true);
    const fileNameStart = offset + 46;
    const fileNameEnd = fileNameStart + fileNameBytes;
    if (fileNameEnd > forged.length) break;
    if (decoder.decode(forged.subarray(fileNameStart, fileNameEnd)) !== entryName) continue;
    view.setUint32(offset + 24, size, true);
    return forged;
  }
  throw new Error(`Missing ZIP central directory entry: ${entryName}`);
}
