import assert from "node:assert/strict";
import test from "node:test";
import { streamSchoolKnowledgeTextChunks } from "./school_knowledge_stream.js";

test("School Knowledge HTML parser remains incremental across split tags and entities", async () => {
  const chunks = await collect([
    "<html><body><nav>noise</nav><ma",
    "in><h1>Policy &amp; Safety</h1><p>first governed ",
    "paragraph</p><script>bad()</script><p>second</p></main><footer>noise</footer></body></html>"
  ], { extractionKind: "html", contentPath: "main", chunkChars: 64 });
  const content = chunks.map((chunk) => chunk.content).join(" ");
  assert.match(content, /Policy & Safety/u);
  assert.match(content, /first governed paragraph/u);
  assert.match(content, /second/u);
  assert.doesNotMatch(content, /noise|bad\(\)/u);
  assert.equal(chunks.every((chunk) => chunk.content.length <= 64), true);
});

test("School Knowledge EDB selector rejects content outside its governed marker", async () => {
  const chunks = await collect([
    "<html><body><p>before</p><span title=\"maincontent\">Main content start</span>",
    "<h1>Child Protection</h1><p>governed procedure</p><!-- End of Content --><p>after</p></body></html>"
  ], { extractionKind: "html", contentPath: "edb-main", chunkChars: 80 });
  const content = chunks.map((chunk) => chunk.content).join(" ");
  assert.match(content, /Child Protection/u);
  assert.match(content, /governed procedure/u);
  assert.doesNotMatch(content, /before|after|Main content start/u);
});

test("School Knowledge plain-text parser splits an arbitrarily long paragraph to the configured bound", async () => {
  const chunks = await collect(Array.from({ length: 100 }, () => "x".repeat(73)), {
    extractionKind: "text",
    chunkChars: 97
  });
  assert.ok(chunks.length > 70);
  assert.equal(chunks.every((chunk) => chunk.content.length <= 97), true);
});

test("School Knowledge HTML parser fails closed on an unbounded markup token", async () => {
  await assert.rejects(
    async () => collect([`<body><div ${"x".repeat(70 * 1024)}`], {
      extractionKind: "html",
      contentPath: "body",
      chunkChars: 500
    }),
    /markup token exceeds 65536 characters/u
  );
});

async function collect(
  values: string[],
  options: { extractionKind: "html" | "text"; contentPath?: string; chunkChars: number }
) {
  const chunks = [];
  for await (const chunk of streamSchoolKnowledgeTextChunks(encoded(values), options)) chunks.push(chunk);
  return chunks;
}

async function* encoded(values: string[]): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  for (const value of values) yield encoder.encode(value);
}
