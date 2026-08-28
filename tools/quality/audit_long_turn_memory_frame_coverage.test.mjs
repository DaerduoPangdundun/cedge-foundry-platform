import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runAudit } from "./audit_long_turn_memory_frame_coverage.mjs";

test("passes when frame groups, payload, vectors, and detailed slices are complete", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-coverage-pass-"));
  try {
    const fixture = await writeCoverageFixture(root);
    const result = runAudit({
      generatedAt: "2026-06-15T00:00:00.000Z",
      indexDir: fixture.indexDir,
      manifestPath: fixture.manifestPath,
      outputPath: fixture.outputPath,
      payloadPath: fixture.payloadPath,
      progressPath: fixture.progressPath
    });
    const report = await readFile(fixture.outputPath, "utf8");

    assert.equal(result.status, "pass");
    assert.equal(result.vectorGroupCount, 124);
    assert.deepEqual(result.missingVectorGroups, []);
    assert.match(report, /Overall: pass/);
    assert.match(report, /Detailed implementation slices cover every second from 0s through 1237s/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("reports missing vector summary groups", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-coverage-missing-"));
  try {
    const fixture = await writeCoverageFixture(root, { omitSummary: "vector-70-79-summary.md" });
    const result = runAudit({
      generatedAt: "2026-06-15T00:00:00.000Z",
      indexDir: fixture.indexDir,
      manifestPath: fixture.manifestPath,
      outputPath: fixture.outputPath,
      payloadPath: fixture.payloadPath,
      progressPath: fixture.progressPath
    });
    const report = await readFile(fixture.outputPath, "utf8");

    assert.equal(result.status, "needs-attention");
    assert.deepEqual(result.missingVectorGroups, [70, 71, 72, 73, 74, 75, 76, 77, 78, 79]);
    assert.match(report, /Missing vector summary groups: 70-79/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("supports generated frame indexes with any vector evidence and no detailed UI slices", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-coverage-any-"));
  try {
    const fixture = await writeCoverageFixture(root, {
      groupCount: 3,
      lastSecond: 2492,
      sheetCount: 1,
      skipBatchSummaries: true
    });
    await writeFile(path.join(fixture.indexDir, "vector-tool-summary.md"), "- Retrieval: vector\n");
    const result = runAudit({
      detailedSliceMode: "none",
      expectedGroups: "auto",
      expectedPayloadDocuments: "auto",
      expectedSheets: "auto",
      generatedAt: "2026-06-15T00:00:00.000Z",
      indexDir: fixture.indexDir,
      manifestPath: fixture.manifestPath,
      outputPath: fixture.outputPath,
      payloadPath: fixture.payloadPath,
      progressPath: fixture.progressPath,
      vectorSummaryMode: "any"
    });
    const report = await readFile(fixture.outputPath, "utf8");

    assert.equal(result.status, "pass");
    assert.equal(result.vectorEvidencePresent, true);
    assert.match(report, /Vector evidence mode: any \(present\)/);
    assert.match(report, /Detailed implementation slice coverage: not required/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("accepts arbitrary vector summary names for generated frame indexes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-coverage-any-named-"));
  try {
    const fixture = await writeCoverageFixture(root, {
      groupCount: 6,
      lastSecond: 209,
      sheetCount: 6,
      skipBatchSummaries: true
    });
    await writeFile(path.join(fixture.indexDir, "vector-156-205-semantic-summary.md"), "- Retrieval: vector\n");
    const result = runAudit({
      detailedSliceMode: "none",
      expectedGroups: "auto",
      expectedPayloadDocuments: "auto",
      expectedSheets: "auto",
      generatedAt: "2026-06-15T00:00:00.000Z",
      indexDir: fixture.indexDir,
      manifestPath: fixture.manifestPath,
      outputPath: fixture.outputPath,
      payloadPath: fixture.payloadPath,
      progressPath: fixture.progressPath,
      vectorSummaryMode: "any"
    });

    assert.equal(result.status, "pass");
    assert.equal(result.vectorEvidencePresent, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function writeCoverageFixture(root, options = {}) {
  const indexDir = path.join(root, "index");
  await mkdir(indexDir, { recursive: true });
  const groupCount = options.groupCount ?? 124;
  const sheetCount = options.sheetCount ?? groupCount;
  const groups = Array.from({ length: groupCount }, (_, group) => ({
    group,
    startSecond: group * 10,
    endSecond: group === groupCount - 1 ? options.lastSecond ?? 1239 : group * 10 + 9,
    frameCount: group === groupCount - 1 ? 9 : 10
  }));
  const sheets = groups.slice(0, sheetCount).map((group) => ({
    startSecond: group.startSecond,
    endSecond: group.group === groupCount - 1 ? options.lastSecond ?? 1237 : group.endSecond,
    relativePath: `movie/howtoaddlongturnmemory_frame_sheets/group_${String(group.group).padStart(3, "0")}.jpg`
  }));
  const documents = groups.map((group) => ({
    documentId: `video-frame-groups:${String(group.startSecond).padStart(4, "0")}-${String(group.endSecond).padStart(4, "0")}`,
    text: "fixture"
  }));

  const manifestPath = path.join(indexDir, "manifest.json");
  const payloadPath = path.join(indexDir, "ingest-payload.json");
  const progressPath = path.join(root, "current_progress.md");
  const outputPath = path.join(root, "coverage.md");
  await writeFile(manifestPath, JSON.stringify({
    frameCount: 1238,
    firstSecond: 1,
    lastSecond: 1238,
    groups,
    sheets
  }, null, 2));
  await writeFile(payloadPath, JSON.stringify({ documents }, null, 2));
  await writeFile(progressPath, buildProgressText());

  for (const filename of options.skipBatchSummaries ? [] : expectedSummaryFiles()) {
    if (filename === options.omitSummary) continue;
    await writeFile(path.join(indexDir, filename), "# summary\n");
  }
  return {
    indexDir,
    manifestPath,
    outputPath,
    payloadPath,
    progressPath
  };
}

function expectedSummaryFiles() {
  return [
    "vector-first10-summary.md",
    ...Array.from({ length: 11 }, (_, index) => {
      const start = (index + 1) * 10;
      return `vector-${start}-${start + 9}-summary.md`;
    }),
    "vector-120-123-summary.md"
  ];
}

function buildProgressText() {
  return [
    "- **Long-Turn Memory 0-89s Slice**: fixture.",
    "- **Long-Turn Memory 90-149s Slice**: fixture.",
    "- **Long-Turn Memory 150-179s Slice**: fixture.",
    "- **Long-Turn Memory 180-209s Slice**: fixture.",
    "- **Long-Turn Memory 210-239s Slice**: fixture.",
    "- **Long-Turn Memory 240-269s Slice**: fixture.",
    "- **Long-Turn Memory 270-299s Slice**: fixture.",
    "- **Long-Turn Memory 300-329s Slice**: fixture.",
    "- **Long-Turn Memory 330-339s Slice**: fixture.",
    "- **Long-Turn Memory 340-349s Slice**: fixture.",
    "- **Long-Turn Memory 350-359s Slice**: fixture.",
    "- **Long-Turn Memory 360-369s Slice**: fixture.",
    "- **Long-Turn Memory 370-379s Slice**: fixture.",
    "- **Long-Turn Memory 380-389s Slice**: fixture.",
    "- **Long-Turn Memory 390-399s Slice**: fixture.",
    "- **Long-Turn Memory 400-409s Slice**: fixture.",
    "- **Long-Turn Memory 410-419s Slice**: fixture.",
    "- **Long-Turn Memory 420-429s Slice**: fixture.",
    "- **Long-Turn Memory 430-439s Slice**: fixture.",
    "- **Long-Turn Memory 440-449s Slice**: fixture.",
    "- **Long-Turn Memory 450-459s Slice**: fixture.",
    "- **Long-Turn Memory 460-469s Slice**: fixture.",
    "- **Long-Turn Memory 470-479s Slice**: fixture.",
    "- **Long-Turn Memory 480-489s Slice**: fixture.",
    "- **Long-Turn Memory 490-499s Slice**: fixture.",
    "- **Long-Turn Memory 500-509s Slice**: fixture.",
    "- **Long-Turn Memory 510-519s Slice**: fixture.",
    "- **Long-Turn Memory 520-529s Slice**: fixture.",
    "- **Long-Turn Memory 530-539s Slice**: fixture.",
    "- **Long-Turn Memory 540-549s Slice**: fixture.",
    "- **Long-Turn Memory 550-559s Slice**: fixture.",
    "- **Long-Turn Memory 560-569s Slice**: fixture.",
    "- **Long-Turn Memory 570-579s Slice**: fixture.",
    "- **Long-Turn Memory 580-589s Slice**: fixture.",
    "- **Long-Turn Memory 590-599s Slice**: fixture.",
    "- **Long-Turn Memory 600-699s Slice**: fixture.",
    "- **Long-Turn Memory 700-729s Slice**: fixture.",
    "- **Long-Turn Memory 730-759s Slice**: fixture.",
    "- **Long-Turn Memory 760-789s Slice**: fixture.",
    "- **Long-Turn Memory 790-809s Slice**: fixture.",
    "- **Long-Turn Memory 810-839s Slice**: fixture.",
    "- **Long-Turn Memory 840-869s Slice**: fixture.",
    "- **Long-Turn Memory 870-879s Slice**: fixture.",
    "- **Long-Turn Memory 880-899s Slice**: fixture.",
    "- **Long-Turn Memory 900-949s Slice**: fixture.",
    "- **Long-Turn Memory 910-939s Slice**: fixture.",
    "- **Long-Turn Memory 940-979s Slice**: fixture.",
    "- **Long-Turn Memory 950-989s Slice**: fixture.",
    "- **Long-Turn Memory 990-1039s Slice**: fixture.",
    "- **Long-Turn Memory 1040-1099s Slice**: fixture.",
    "- **Long-Turn Memory 1100-1129s Slice**: fixture.",
    "- **Long-Turn Memory 1130-1159s Slice**: fixture.",
    "- **Long-Turn Memory 1160-1199s Slice**: fixture.",
    "- **Long-Turn Memory 1200-1229s Slice**: fixture.",
    "- **Long-Turn Memory 1230-1237s Tail Slice**: fixture."
  ].join("\n");
}
