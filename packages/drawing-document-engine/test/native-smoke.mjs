import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {DRAWING_DOCUMENT_ENGINE_BUNDLE, createDrawingDocumentEngine} from "../dist/index.js";

const python = process.env.DRAWING_DOCUMENT_TEST_PYTHON ?? (process.platform === "win32" ? "python" : "python3");

test("public engine renders and indexes a generated PDF with its pinned native workers", async () => {
  const text = "SYNTHETIC PUBLIC EDITION";
  const script = [
    "import sys, pymupdf",
    "document = pymupdf.open()",
    "page = document.new_page(width=200, height=100)",
    `page.insert_text((10, 20), ${JSON.stringify(text)})`,
    "page.draw_rect(pymupdf.Rect(10, 30, 50, 65))",
    "sys.stdout.buffer.write(document.tobytes(garbage=4, deflate=True))"
  ].join("\n");
  const bytes = execFileSync(python, ["-I", "-B", "-c", script], {timeout: 30_000, windowsHide: true});
  let workerCloses = 0;
  const source = {
    sourceSha256: createHash("sha256").update(bytes).digest("hex"),
    sizeBytes: bytes.length,
    loadContent: async () => Buffer.from(bytes),
    onWorkerClosed: async () => { workerCloses++; }
  };
  const engine = createDrawingDocumentEngine({pythonExecutable: python});
  assert.equal("ocrRegion" in engine, false);
  assert.equal(Object.keys(DRAWING_DOCUMENT_ENGINE_BUNDLE.assets).length, 8);

  const inspected = await engine.inspect(source);
  assert.equal(inspected.metadata.document.parserVersion, DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf);
  const rendered = await engine.page(source, {pageNumber: 1});
  assert.deepEqual(rendered.image.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const messages = [];
  const summary = await engine.streamIndex(source, {
    pageNumber: 1,
    onMessage: async (message) => { messages.push(message); }
  });
  assert.equal(messages[0].type, "header");
  assert.equal(messages[0].parserProfile, DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile);
  assert.ok(messages.some((message) => message.record?.kind === "text" && message.record.text === text));
  assert.ok(summary.segmentCount > 0);
  assert.equal(messages.at(-1).type, "summary");
  const region = await engine.region(source, {
    pageNumber: 1,
    expectedFrame: messages[0].coordinateFrame,
    roi: [0, 0, 60, 60],
    maxEdge: 960,
    maxDpi: 600
  });
  assert.deepEqual(region.image.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.equal(workerCloses, 4);
});
