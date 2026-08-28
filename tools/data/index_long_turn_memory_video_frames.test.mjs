import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  buildIngestPayload,
  buildVideoFrameIndex,
  formatTimestamp,
  groupFrames,
  parseSecondFromFrameName,
  parseSheetRange,
  sceneCandidates,
  sheetForGroup
} from "./index_long_turn_memory_video_frames.mjs";

test("parses frame and contact sheet names", () => {
  assert.equal(parseSecondFromFrameName("howtoaddlongturnmemory_0123s.png"), 123);
  assert.equal(parseSecondFromFrameName("not-a-frame.png"), null);
  assert.deepEqual(parseSheetRange("howtoaddlongturnmemory_group_012_0120-0129s.jpg"), {
    startSecond: 120,
    endSecond: 129
  });
  assert.deepEqual(parseSheetRange("contour_0221_0230.jpg"), {
    startSecond: 221,
    endSecond: 230
  });
  assert.equal(parseSheetRange("sheet.jpg"), null);
});

test("groups 1-second frames into 10-second ranges", () => {
  const groups = groupFrames([
    frame(0, 100),
    frame(1, 120),
    frame(9, 140),
    frame(10, 300),
    frame(11, 330)
  ]);
  assert.deepEqual(groups.map((group) => ({
    startSecond: group.startSecond,
    endSecond: group.endSecond,
    frameCount: group.frameCount,
    averageBytes: group.averageBytes
  })), [
    { startSecond: 0, endSecond: 9, frameCount: 3, averageBytes: 120 },
    { startSecond: 10, endSecond: 19, frameCount: 2, averageBytes: 315 }
  ]);
});

test("selects the contact sheet with the largest overlap for boundary groups", () => {
  const sheet = sheetForGroup([
    { startSecond: 941, endSecond: 950, relativePath: "movie/contour_frame_sheets/contour_0941_0950.jpg" },
    { startSecond: 951, endSecond: 960, relativePath: "movie/contour_frame_sheets/contour_0951_0960.jpg" }
  ], {
    startSecond: 950,
    endSecond: 959
  });

  assert.equal(sheet?.relativePath, "movie/contour_frame_sheets/contour_0951_0960.jpg");
});

test("ranks candidate scene changes by adjacent frame size deltas", () => {
  const candidates = sceneCandidates([
    frame(0, 100),
    frame(1, 110),
    frame(2, 800),
    frame(3, 760)
  ], 1);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].second, 2);
  assert.equal(candidates[0].timestamp, "00:02");
});

test("writes manifest and frame-group ingest outputs", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-video-index-"));
  try {
    const framesDir = path.join(root, "frames");
    const sheetsDir = path.join(root, "sheets");
    await mkdir(framesDir);
    await mkdir(sheetsDir);
    for (const second of [0, 1, 2, 10]) {
      await writeFile(path.join(framesDir, `howtoaddlongturnmemory_${String(second).padStart(4, "0")}s.png`), Buffer.alloc(100 + second));
    }
    await writeFile(path.join(framesDir, "manifest.json"), "{}");
    await writeFile(path.join(sheetsDir, "howtoaddlongturnmemory_group_000_0000-0009s.jpg"), Buffer.alloc(10));

    const result = await buildVideoFrameIndex({
      root,
      framesDir: "frames",
      sheetsDir: "sheets",
      outDir: "out",
      sceneLimit: 2
    });
    const manifest = JSON.parse(await readFile(result.manifestPath, "utf8"));
    const ingestPayload = JSON.parse(await readFile(result.ingestPayloadPath, "utf8"));

    assert.equal(result.frameCount, 4);
    assert.equal(result.sheetCount, 1);
    assert.deepEqual(result.ignoredFrameDirectoryFiles, ["manifest.json"]);
    assert.equal(manifest.groups.length, 2);
    assert.equal(ingestPayload.documents.length, 2);
    assert.match(ingestPayload.documents[0].text, /Contact sheet/);
    assert.equal(result.markdownPath, undefined);
    assert.equal(result.htmlPath, undefined);
    assert.equal(ingestPayload.datasetId, "video-frame-groups");
    assert.equal(ingestPayload.embed, true);
    assert.equal(ingestPayload.tags.includes("frame-groups"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("includes semantic annotations in generated ingest documents", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "ltm-video-index-annotations-"));
  try {
    const framesDir = path.join(root, "frames");
    const sheetsDir = path.join(root, "sheets");
    await mkdir(framesDir);
    await mkdir(sheetsDir);
    for (const second of [900, 901, 902, 910]) {
      await writeFile(path.join(framesDir, `contour_${String(second).padStart(4, "0")}s.png`), Buffer.alloc(100 + second));
    }
    await writeFile(path.join(sheetsDir, "contour_0901_0910.jpg"), Buffer.alloc(10));
    await writeFile(path.join(root, "annotations.json"), JSON.stringify({
      annotations: [{
        startSecond: 901,
        endSecond: 950,
        title: "Learn panel Joining Datasets",
        summary: "The Learn panel selects Joining Datasets and opens the Join board.",
        surfaces: ["Contour Learn panel", "Join board"],
        actions: ["Select Joining Datasets", "Open Join board"],
        implementation: ["wire Learn lesson to live join board"],
        keywords: ["joining-datasets", "join-board"]
      }]
    }));

    const result = await buildVideoFrameIndex({
      root,
      framesDir: "frames",
      sheetsDir: "sheets",
      outDir: "out",
      annotationsPath: "annotations.json",
      datasetId: "contour-frame-groups",
      titlePrefix: "Contour frame group"
    });
    const manifest = JSON.parse(await readFile(result.manifestPath, "utf8"));
    const ingestPayload = JSON.parse(await readFile(result.ingestPayloadPath, "utf8"));

    assert.equal(result.semanticAnnotationCount, 1);
    assert.equal(manifest.semanticAnnotationCount, 1);
    assert.match(ingestPayload.documents[0].text, /Semantic slice annotations/);
    assert.match(ingestPayload.documents[0].text, /Learn panel Joining Datasets/);
    assert.equal(ingestPayload.documents[0].tags.includes("semantic-slice"), true);
    assert.equal(ingestPayload.documents[0].tags.includes("joining-datasets"), true);
    assert.equal(ingestPayload.documents[0].metadata.semanticAnnotations[0].title, "Learn panel Joining Datasets");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("formats timestamps for short and long videos", () => {
  assert.equal(formatTimestamp(75), "01:15");
  assert.equal(formatTimestamp(3675), "01:01:15");
});

test("builds generated ingest payload for ten-second frame groups", () => {
  const payload = buildIngestPayload({
    framesDir: "movie/contour_frames",
    sheets: [{ startSecond: 221, endSecond: 230, relativePath: "movie/contour_frame_sheets/contour_0221_0230.jpg" }],
    groups: [{
      startSecond: 220,
      endSecond: 229,
      frameCount: 9,
      firstFrame: "movie/contour_frames/contour_0221s.png",
      lastFrame: "movie/contour_frames/contour_0229s.png",
      averageBytes: 1000,
      minBytes: 900,
      maxBytes: 1200
    }],
    sceneCandidates: [{ second: 225, timestamp: "03:45", deltaRatio: 0.5 }]
  }, {
    datasetId: "contour-frame-groups",
    titlePrefix: "Contour frame group"
  });

  assert.equal(payload.datasetId, "contour-frame-groups");
  assert.equal(payload.embed, true);
  assert.equal(payload.idempotencyKey, "contour-frame-groups:220-229:1");
  assert.equal(payload.documents[0].documentId, "contour-frame-groups:0220-0229");
  assert.match(payload.documents[0].title, /Contour frame group 03:40-03:49/);
  assert.match(payload.documents[0].text, /functional frame-group document/);
  assert.match(payload.documents[0].text, /movie\/contour_frame_sheets\/contour_0221_0230\.jpg/);
  assert.equal(payload.documents[0].sourceUri, "movie/contour_frame_sheets/contour_0221_0230.jpg");
  assert.equal(payload.documents[0].metadata.contactSheet, "movie/contour_frame_sheets/contour_0221_0230.jpg");
});

function frame(second, bytes) {
  return {
    second,
    bytes,
    relativePath: `frames/${String(second).padStart(4, "0")}.png`
  };
}
