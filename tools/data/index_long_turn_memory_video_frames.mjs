#!/usr/bin/env node
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_FRAMES_DIR = "movie/howtoaddlongturnmemory_frames";
const DEFAULT_SHEETS_DIR = "movie/howtoaddlongturnmemory_frame_sheets";
const DEFAULT_OUT_DIR = ".platform/long-turn-memory/video-frame-index";
const DEFAULT_GROUP_SECONDS = 10;

export function parseSecondFromFrameName(name) {
  const match = /_(\d{4,})s\.(?:png|jpe?g|webp)$/i.exec(name);
  return match ? Number(match[1]) : null;
}

export function parseSheetRange(name) {
  const match = /_(\d{4,})-(\d{4,})s\.(?:png|jpe?g|webp)$/i.exec(name)
    ?? /_(\d{4,})_(\d{4,})\.(?:png|jpe?g|webp)$/i.exec(name);
  return match ? { startSecond: Number(match[1]), endSecond: Number(match[2]) } : null;
}

export function formatTimestamp(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function groupFrames(frames, groupSeconds = DEFAULT_GROUP_SECONDS) {
  const groups = new Map();
  for (const frame of frames) {
    const startSecond = Math.floor(frame.second / groupSeconds) * groupSeconds;
    const key = String(startSecond);
    const group = groups.get(key) ?? {
      group: groups.size,
      startSecond,
      endSecond: startSecond + groupSeconds - 1,
      frameCount: 0,
      firstFrame: frame.relativePath,
      lastFrame: frame.relativePath,
      averageBytes: 0,
      minBytes: frame.bytes,
      maxBytes: frame.bytes
    };
    group.frameCount += 1;
    group.lastFrame = frame.relativePath;
    group.averageBytes += frame.bytes;
    group.minBytes = Math.min(group.minBytes, frame.bytes);
    group.maxBytes = Math.max(group.maxBytes, frame.bytes);
    groups.set(key, group);
  }
  return Array.from(groups.values()).map((group) => ({
    ...group,
    averageBytes: Math.round(group.averageBytes / group.frameCount)
  }));
}

export function sceneCandidates(frames, limit = 40) {
  const candidates = [];
  for (let index = 1; index < frames.length; index += 1) {
    const current = frames[index];
    const previous = frames[index - 1];
    if (!current || !previous) continue;
    const deltaBytes = Math.abs(current.bytes - previous.bytes);
    const maxBytes = Math.max(current.bytes, previous.bytes, 1);
    const deltaRatio = deltaBytes / maxBytes;
    candidates.push({
      second: current.second,
      timestamp: formatTimestamp(current.second),
      frame: current.relativePath,
      previousFrame: previous.relativePath,
      deltaBytes,
      deltaRatio: Number(deltaRatio.toFixed(4))
    });
  }
  return candidates
    .sort((left, right) => right.deltaRatio - left.deltaRatio || left.second - right.second)
    .slice(0, limit)
    .sort((left, right) => left.second - right.second);
}

export function sheetForGroup(sheets, group) {
  return sheets.find((item) => item.startSecond <= group.startSecond && item.endSecond >= group.endSecond)
    ?? bestOverlappingSheet(sheets, group);
}

function rangesOverlap(leftStart, leftEnd, rightStart, rightEnd) {
  return leftStart <= rightEnd && rightStart <= leftEnd;
}

function overlapSeconds(leftStart, leftEnd, rightStart, rightEnd) {
  if (!rangesOverlap(leftStart, leftEnd, rightStart, rightEnd)) return 0;
  return Math.min(leftEnd, rightEnd) - Math.max(leftStart, rightStart) + 1;
}

function bestOverlappingSheet(sheets, group) {
  return sheets
    .map((sheet) => ({
      sheet,
      overlap: overlapSeconds(sheet.startSecond, sheet.endSecond, group.startSecond, group.endSecond)
    }))
    .filter((item) => item.overlap > 0)
    .sort((left, right) => right.overlap - left.overlap || left.sheet.startSecond - right.sheet.startSecond)[0]?.sheet;
}

function cleanText(value, maxChars = 2000) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxChars);
}

function cleanStringArray(value, maxItems = 20) {
  return (Array.isArray(value) ? value : [])
    .map((item) => cleanText(item, 260))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizeSemanticAnnotation(value, index) {
  if (!value || typeof value !== "object") {
    throw new Error(`semantic annotation ${index + 1} must be an object`);
  }
  const startSecond = Number(value.startSecond);
  const endSecond = Number(value.endSecond);
  if (!Number.isFinite(startSecond) || !Number.isFinite(endSecond) || endSecond < startSecond) {
    throw new Error(`semantic annotation ${index + 1} requires a valid startSecond/endSecond range`);
  }
  return {
    startSecond,
    endSecond,
    ...(cleanText(value.title, 160) ? { title: cleanText(value.title, 160) } : {}),
    ...(cleanText(value.summary, 2000) ? { summary: cleanText(value.summary, 2000) } : {}),
    surfaces: cleanStringArray(value.surfaces),
    actions: cleanStringArray(value.actions),
    implementation: cleanStringArray(value.implementation),
    keywords: cleanStringArray(value.keywords, 30)
  };
}

function annotationsForGroup(annotations, group) {
  return annotations.filter((annotation) => rangesOverlap(
    annotation.startSecond,
    annotation.endSecond,
    group.startSecond,
    group.endSecond
  ));
}

function semanticAnnotationText(annotations) {
  if (!annotations.length) return [];
  const lines = ["Semantic slice annotations:"];
  for (const annotation of annotations) {
    const label = `${formatTimestamp(annotation.startSecond)}-${formatTimestamp(annotation.endSecond)}`;
    lines.push(`- ${label}${annotation.title ? `: ${annotation.title}` : ""}`);
    if (annotation.summary) lines.push(`  Summary: ${annotation.summary}`);
    if (annotation.surfaces.length) lines.push(`  UI surfaces: ${annotation.surfaces.join(", ")}.`);
    if (annotation.actions.length) lines.push(`  User actions: ${annotation.actions.join(", ")}.`);
    if (annotation.implementation.length) lines.push(`  Implementation targets: ${annotation.implementation.join(", ")}.`);
    if (annotation.keywords.length) lines.push(`  Retrieval keywords: ${annotation.keywords.join(", ")}.`);
  }
  return lines;
}

export function buildIngestPayload(summary, options = {}) {
  const datasetId = options.datasetId ?? "video-frame-groups";
  const titlePrefix = options.titlePrefix ?? "Video frame group";
  const firstSecond = Number.isFinite(summary.firstSecond) ? summary.firstSecond : summary.groups[0]?.startSecond ?? 0;
  const lastSecond = Number.isFinite(summary.lastSecond) ? summary.lastSecond : summary.groups[summary.groups.length - 1]?.endSecond ?? firstSecond;
  return {
    idempotencyKey: `${datasetId}:${firstSecond}-${lastSecond}:${summary.groups.length}`,
    datasetId,
    embed: true,
    resourceType: "long-turn-memory",
    tags: ["video", "frame-groups", "ten-second-groups"],
    documents: summary.groups.map((group) => {
      const sheet = sheetForGroup(summary.sheets, group);
      const semanticAnnotations = annotationsForGroup(summary.semanticAnnotations ?? [], group);
      const sceneHints = summary.sceneCandidates
        .filter((candidate) => candidate.second >= group.startSecond && candidate.second <= group.endSecond)
        .slice(0, 5);
      const title = `${titlePrefix} ${formatTimestamp(group.startSecond)}-${formatTimestamp(group.endSecond)}`;
      return {
        documentId: `${datasetId}:${String(group.startSecond).padStart(4, "0")}-${String(group.endSecond).padStart(4, "0")}`,
        title,
        ...(sheet ? { sourceUri: sheet.relativePath } : {}),
        text: [
          `${title}.`,
          `This is a generated functional frame-group document for the ${formatTimestamp(group.startSecond)} to ${formatTimestamp(group.endSecond)} segment.`,
          `Frame coverage: ${group.frameCount} one-second frames from ${group.firstFrame} to ${group.lastFrame}.`,
          sheet ? `Contact sheet: ${sheet.relativePath}.` : "Contact sheet: not available for this group.",
          `Average frame size: ${group.averageBytes} bytes. Range: ${group.minBytes}-${group.maxBytes} bytes.`,
          sceneHints.length
            ? `Candidate visual transitions: ${sceneHints.map((candidate) => `${candidate.timestamp} (${Math.round(candidate.deltaRatio * 100)}%)`).join(", ")}.`
            : "Candidate visual transitions: none detected in this group.",
          ...semanticAnnotationText(semanticAnnotations)
        ].join("\n"),
        tags: [
          "video",
          "frame-group",
          ...(semanticAnnotations.length ? ["semantic-slice"] : []),
          ...Array.from(new Set(semanticAnnotations.flatMap((annotation) => annotation.keywords))).slice(0, 12)
        ],
        metadata: {
          startSecond: group.startSecond,
          endSecond: group.endSecond,
          firstFrame: group.firstFrame,
          lastFrame: group.lastFrame,
          contactSheet: sheet?.relativePath,
          frameCount: group.frameCount,
          generatedFrom: summary.framesDir,
          ...(semanticAnnotations.length ? { semanticAnnotations } : {})
        }
      };
    })
  };
}

async function listFrameRecords(root, framesDir) {
  const entries = await readdir(framesDir, { withFileTypes: true });
  const frames = [];
  const ignoredFiles = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const second = parseSecondFromFrameName(entry.name);
    if (second === null) {
      ignoredFiles.push(entry.name);
      continue;
    }
    const absolutePath = path.join(framesDir, entry.name);
    const info = await stat(absolutePath);
    frames.push({
      second,
      filename: entry.name,
      relativePath: path.relative(root, absolutePath).replaceAll(path.sep, "/"),
      bytes: info.size
    });
  }
  return {
    frames: frames.sort((left, right) => left.second - right.second),
    ignoredFiles: ignoredFiles.sort((left, right) => left.localeCompare(right))
  };
}

async function listSheetRecords(root, sheetsDir) {
  try {
    const entries = await readdir(sheetsDir, { withFileTypes: true });
    const sheets = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const range = parseSheetRange(entry.name);
      if (!range) continue;
      const absolutePath = path.join(sheetsDir, entry.name);
      const info = await stat(absolutePath);
      sheets.push({
        ...range,
        filename: entry.name,
        relativePath: path.relative(root, absolutePath).replaceAll(path.sep, "/"),
        bytes: info.size
      });
    }
    return sheets.sort((left, right) => left.startSecond - right.startSecond);
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
}

async function loadSemanticAnnotations(root, annotationsPath) {
  if (!annotationsPath) return [];
  const resolvedPath = path.resolve(root, annotationsPath);
  const body = JSON.parse(await readFile(resolvedPath, "utf8"));
  const records = Array.isArray(body) ? body : Array.isArray(body.annotations) ? body.annotations : [];
  return records.map((record, index) => normalizeSemanticAnnotation(record, index))
    .sort((left, right) => left.startSecond - right.startSecond || left.endSecond - right.endSecond);
}

export async function buildVideoFrameIndex(options = {}) {
  const root = path.resolve(options.root ?? process.cwd());
  const framesDir = path.resolve(root, options.framesDir ?? DEFAULT_FRAMES_DIR);
  const sheetsDir = path.resolve(root, options.sheetsDir ?? DEFAULT_SHEETS_DIR);
  const outDir = path.resolve(root, options.outDir ?? DEFAULT_OUT_DIR);
  const frameListing = await listFrameRecords(root, framesDir);
  const frames = frameListing.frames;
  if (!frames.length) {
    throw new Error(`No 1-second frame images found in ${framesDir}`);
  }
  const sheets = await listSheetRecords(root, sheetsDir);
  const groups = groupFrames(frames, options.groupSeconds ?? DEFAULT_GROUP_SECONDS);
  const semanticAnnotations = await loadSemanticAnnotations(root, options.annotationsPath);
  const summary = {
    generatedAt: new Date().toISOString(),
    framesDir: path.relative(root, framesDir).replaceAll(path.sep, "/"),
    sheetsDir: path.relative(root, sheetsDir).replaceAll(path.sep, "/"),
    ...(options.annotationsPath ? { annotationsPath: path.relative(root, path.resolve(root, options.annotationsPath)).replaceAll(path.sep, "/") } : {}),
    frameCount: frames.length,
    sheetCount: sheets.length,
    semanticAnnotationCount: semanticAnnotations.length,
    firstSecond: frames[0].second,
    lastSecond: frames[frames.length - 1].second,
    ignoredFrameDirectoryFiles: frameListing.ignoredFiles,
    frames,
    sheets,
    semanticAnnotations,
    groups,
    sceneCandidates: sceneCandidates(frames, options.sceneLimit ?? 40)
  };
  await mkdir(outDir, { recursive: true });
  const manifestPath = path.join(outDir, "manifest.json");
  const ingestPayloadPath = path.join(outDir, "ingest-payload.json");
  await writeFile(manifestPath, JSON.stringify(summary, null, 2), "utf8");
  await writeFile(ingestPayloadPath, JSON.stringify(buildIngestPayload(summary, {
    datasetId: options.datasetId,
    titlePrefix: options.titlePrefix
  }), null, 2), "utf8");
  return {
    manifestPath,
    ingestPayloadPath,
    frameCount: summary.frameCount,
    sheetCount: summary.sheetCount,
    semanticAnnotationCount: summary.semanticAnnotationCount,
    durationSeconds: summary.lastSecond - summary.firstSecond + 1,
    sceneCandidates: summary.sceneCandidates.length,
    ignoredFrameDirectoryFiles: summary.ignoredFrameDirectoryFiles
  };
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--frames" && next) {
      options.framesDir = next;
      index += 1;
    } else if (arg === "--sheets" && next) {
      options.sheetsDir = next;
      index += 1;
    } else if (arg === "--out" && next) {
      options.outDir = next;
      index += 1;
    } else if (arg === "--scene-limit" && next) {
      options.sceneLimit = Number(next);
      index += 1;
    } else if (arg === "--group-seconds" && next) {
      options.groupSeconds = Number(next);
      index += 1;
    } else if (arg === "--dataset-id" && next) {
      options.datasetId = next;
      index += 1;
    } else if (arg === "--title-prefix" && next) {
      options.titlePrefix = next;
      index += 1;
    } else if (arg === "--annotations" && next) {
      options.annotationsPath = next;
      index += 1;
    } else if (arg === "--help") {
      options.help = true;
    }
  }
  return options;
}

function printHelp() {
  console.log(`Usage: node tools/data/index_long_turn_memory_video_frames.mjs [options]

Options:
  --frames <dir>         1-second frame directory. Default: ${DEFAULT_FRAMES_DIR}
  --sheets <dir>         contact sheet directory. Default: ${DEFAULT_SHEETS_DIR}
  --out <dir>            output directory. Default: ${DEFAULT_OUT_DIR}
  --group-seconds <n>    frame grouping size. Default: ${DEFAULT_GROUP_SECONDS}
  --dataset-id <id>      dataset id for generated ingest-payload.json.
  --title-prefix <text>  document title prefix for generated ingest payload.
  --annotations <file>   optional semantic slice annotation JSON to include in embedded documents.
  --scene-limit <n>      number of candidate scene changes. Default: 40
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
  } else {
    buildVideoFrameIndex(options)
      .then((result) => console.log(JSON.stringify(result, null, 2)))
      .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      });
  }
}
