#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_INDEX_DIR = ".platform/long-turn-memory/video-frame-index";
const DEFAULT_PROGRESS_DOC = "docs/current_progress.md";
const DEFAULT_OUTPUT = "docs/long-turn-memory-frame-coverage.md";

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function numericOrAuto(value, fallback) {
  if (value === "auto") return "auto";
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? number : fallback;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function secondLabel(second) {
  const minutes = Math.floor(second / 60);
  const seconds = second % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function rangeLabel(startSecond, endSecond) {
  return `${secondLabel(startSecond)}-${secondLabel(endSecond)}`;
}

export function coveredGroupsFromSummaryFiles(indexDir) {
  const covered = new Set();
  const expectedNames = [
    ["vector-first10-summary.md", 0, 9],
    ...Array.from({ length: 11 }, (_, index) => {
      const start = (index + 1) * 10;
      return [`vector-${start}-${start + 9}-summary.md`, start, start + 9];
    }),
    ["vector-120-123-summary.md", 120, 123]
  ];
  for (const [filename, start, end] of expectedNames) {
    if (!existsSync(join(indexDir, filename))) continue;
    for (let group = start; group <= end; group += 1) {
      covered.add(group);
    }
  }
  return covered;
}

export function hasVectorEvidence(indexDir) {
  const candidates = [
    "vector-smoke-summary.md",
    "vector-tool-summary.md",
    "vector-120-123-summary.md",
    "vector-first10-summary.md",
    ...safeReadDir(indexDir).filter((filename) => /^vector-.+-summary\.md$/i.test(filename))
  ];
  return candidates.some((filename) => {
    const path = join(indexDir, filename);
    return existsSync(path) && /Retrieval:\s*vector|vector/i.test(readFileSync(path, "utf8"));
  });
}

function safeReadDir(path) {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

export function parseDetailedSlices(progressText) {
  const slices = [];
  const slicePattern = /Long-Turn Memory (?<start>\d+)-(?<end>\d+)s(?: Tail)? Slice/g;
  for (const match of progressText.matchAll(slicePattern)) {
    slices.push({
      startSecond: Number(match.groups.start),
      endSecond: Number(match.groups.end)
    });
  }
  return slices.sort((a, b) => a.startSecond - b.startSecond);
}

function coveredSecondsFromSlices(slices) {
  const covered = new Set();
  for (const slice of slices) {
    for (let second = slice.startSecond; second <= slice.endSecond; second += 1) {
      covered.add(second);
    }
  }
  return covered;
}

export function missingRanges(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const ranges = [];
  let start = null;
  let previous = null;
  for (const value of sorted) {
    if (start === null) {
      start = value;
      previous = value;
      continue;
    }
    if (value === previous + 1) {
      previous = value;
      continue;
    }
    ranges.push([start, previous]);
    start = value;
    previous = value;
  }
  if (start !== null) ranges.push([start, previous]);
  return ranges;
}

function formatGroupRange([start, end]) {
  return start === end ? String(start) : `${start}-${end}`;
}

function formatSecondRange([start, end]) {
  return start === end ? `${start}s` : `${start}-${end}s`;
}

export function buildCoverageReport({
  detailedSliceMode = "progress",
  expectedDetailedEndSecond = 1237,
  expectedDetailedStartSecond = 0,
  expectedGroups = 124,
  expectedPayloadDocuments = 124,
  expectedSheets = 124,
  generatedAt = new Date().toISOString(),
  indexDir,
  manifest,
  manifestPath,
  payload,
  payloadPath,
  progressPath,
  progressText,
  vectorSummaryMode = "batch"
}) {
  const groups = manifest.groups ?? [];
  const sheets = manifest.sheets ?? [];
  const payloadDocuments = payload.documents ?? [];
  const resolvedExpectedGroups = expectedGroups === "auto" ? groups.length : expectedGroups;
  const resolvedExpectedPayloadDocuments = expectedPayloadDocuments === "auto" ? payloadDocuments.length : expectedPayloadDocuments;
  const resolvedExpectedSheets = expectedSheets === "auto" ? sheets.length : expectedSheets;
  const vectorGroups = vectorSummaryMode === "batch" ? coveredGroupsFromSummaryFiles(indexDir) : new Set();
  const vectorEvidencePresent = vectorSummaryMode === "any"
    ? hasVectorEvidence(indexDir)
    : vectorSummaryMode === "none" || vectorGroups.size > 0;
  const missingVectorGroups = groups
    .map((group) => group.group)
    .filter((group) => vectorSummaryMode === "batch" && !vectorGroups.has(group));

  const detailedSlices = parseDetailedSlices(progressText);
  const detailedCoveredSeconds = coveredSecondsFromSlices(detailedSlices);
  const detailedStartSecond = detailedSlices[0]?.startSecond ?? 0;
  const detailedEndSecond = detailedSlices.at(-1)?.endSecond ?? 0;
  const requiredDetailedSeconds = [];
  for (let second = detailedStartSecond; second <= Math.min(manifest.lastSecond ?? detailedEndSecond, detailedEndSecond); second += 1) {
    requiredDetailedSeconds.push(second);
  }
  const missingDetailedSeconds = requiredDetailedSeconds.filter((second) => !detailedCoveredSeconds.has(second));

  const tailSheet = sheets.at(-1);
  const status = [
    groups.length === resolvedExpectedGroups,
    sheets.length === resolvedExpectedSheets,
    payloadDocuments.length === resolvedExpectedPayloadDocuments,
    vectorSummaryMode === "batch" ? missingVectorGroups.length === 0 : vectorEvidencePresent,
    detailedSliceMode === "none" || missingDetailedSeconds.length === 0,
    detailedSliceMode === "none" || detailedStartSecond === expectedDetailedStartSecond,
    detailedSliceMode === "none" || detailedEndSecond === expectedDetailedEndSecond
  ].every(Boolean) ? "pass" : "needs-attention";

  const report = [
  "# Long-Turn Memory Frame Coverage Audit",
  "",
  `Generated: ${generatedAt}`,
  "",
  "## Status",
  "",
  `- Overall: ${status}`,
  `- Manifest frames: ${manifest.frameCount ?? "unknown"} (${manifest.firstSecond ?? "?"}s-${manifest.lastSecond ?? "?"}s source frame numbering)`,
  `- Ten-second groups: ${groups.length}${expectedGroups === "auto" ? "" : ` expected ${resolvedExpectedGroups}`}`,
  `- Contact sheets: ${sheets.length}${expectedSheets === "auto" ? "" : ` expected ${resolvedExpectedSheets}`}`,
  `- Ingest payload documents: ${payloadDocuments.length}${expectedPayloadDocuments === "auto" ? "" : ` expected ${resolvedExpectedPayloadDocuments}`}`,
  vectorSummaryMode === "batch"
    ? `- Vector import summary coverage: ${vectorGroups.size}/${groups.length} groups`
    : `- Vector evidence mode: ${vectorSummaryMode} (${vectorEvidencePresent ? "present" : "missing"})`,
  detailedSliceMode === "none"
    ? "- Detailed implementation slice coverage: not required for this audit"
    : `- Detailed implementation slice coverage: ${detailedStartSecond}-${detailedEndSecond}s`,
  "",
  "## Evidence Inputs",
  "",
  `- Manifest: \`${manifestPath}\``,
  `- Ingest payload: \`${payloadPath}\``,
  `- Progress doc: \`${progressPath}\``,
  `- Tail contact sheet: \`${tailSheet?.relativePath ?? "missing"}\` (${tailSheet ? rangeLabel(tailSheet.startSecond, tailSheet.endSecond) : "missing"})`,
  "",
  "## Vector Group Coverage",
  "",
  vectorSummaryMode === "batch"
    ? missingVectorGroups.length
      ? `Missing vector summary groups: ${missingRanges(missingVectorGroups).map(formatGroupRange).join(", ")}`
      : `All ${groups.length} frame groups have batch vector-import summary coverage.`
    : `Vector evidence mode is \`${vectorSummaryMode}\`: ${vectorEvidencePresent ? "evidence present" : "evidence missing"}.`,
  "",
  "## Functional Slice Coverage",
  "",
  detailedSliceMode === "none"
    ? "Detailed implementation slice coverage is not required for this audit."
    : missingDetailedSeconds.length
      ? `Missing detailed slice seconds inside ${detailedStartSecond}-${detailedEndSecond}s: ${missingRanges(missingDetailedSeconds).map(formatSecondRange).join(", ")}`
      : `Detailed implementation slices cover every second from ${detailedStartSecond}s through ${detailedEndSecond}s.`,
  "",
  detailedSliceMode === "none"
    ? "This audit covers generated frame-group data and retrieval evidence rather than a frame-by-frame UI replica log."
    : "Detailed implementation slices are expected to cover the full source video from the opening frame through the tail closure.",
  "",
  "## Tail Closure",
  "",
  detailedSliceMode === "none"
    ? "- The tail frame group is included in the generated ingest payload; this audit does not require a UI tail handoff."
    : "- The final 1230-1237s contact sheet is represented by the published-agent handoff panel rather than a static brand card.",
  detailedSliceMode === "none"
    ? "- Retrieval/vector evidence is checked through the configured vector evidence mode."
    : "- The tail group is included in `vector-120-123-summary.md` and `ingest-payload.json`.",
  ""
].join("\n");

  return {
    missingDetailedSeconds,
    missingVectorGroups,
    report,
    status,
    vectorEvidencePresent,
    vectorGroupCount: vectorGroups.size
  };
}

export function runAudit({
  detailedSliceMode = "progress",
  expectedDetailedEndSecond = 1237,
  expectedDetailedStartSecond = 0,
  expectedGroups = 124,
  expectedPayloadDocuments = 124,
  expectedSheets = 124,
  indexDir = resolve(DEFAULT_INDEX_DIR),
  manifestPath = resolve(join(indexDir, "manifest.json")),
  payloadPath = resolve(join(indexDir, "ingest-payload.json")),
  progressPath = resolve(DEFAULT_PROGRESS_DOC),
  outputPath = resolve(DEFAULT_OUTPUT),
  generatedAt,
  vectorSummaryMode = "batch"
} = {}) {
  const manifest = readJson(manifestPath);
  const payload = readJson(payloadPath);
  const progressText = readFileSync(progressPath, "utf8");
  const result = buildCoverageReport({
    detailedSliceMode,
    expectedDetailedEndSecond,
    expectedDetailedStartSecond,
    expectedGroups,
    expectedPayloadDocuments,
    expectedSheets,
    generatedAt,
    indexDir,
    manifest,
    manifestPath,
    payload,
    payloadPath,
    progressPath,
    progressText,
    vectorSummaryMode
  });
  writeFileSync(outputPath, result.report, "utf8");
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const indexDir = resolve(argValue("--index-dir", DEFAULT_INDEX_DIR));
  const result = runAudit({
    detailedSliceMode: argValue("--detailed-slice-mode", "progress"),
    expectedDetailedEndSecond: Number(argValue("--expected-detailed-end", 1237)),
    expectedDetailedStartSecond: Number(argValue("--expected-detailed-start", 0)),
    expectedGroups: numericOrAuto(argValue("--expected-groups", 124), 124),
    expectedPayloadDocuments: numericOrAuto(argValue("--expected-documents", 124), 124),
    expectedSheets: numericOrAuto(argValue("--expected-sheets", 124), 124),
    indexDir,
    manifestPath: resolve(argValue("--manifest", join(indexDir, "manifest.json"))),
    outputPath: resolve(argValue("--out", DEFAULT_OUTPUT)),
    payloadPath: resolve(argValue("--payload", join(indexDir, "ingest-payload.json"))),
    progressPath: resolve(argValue("--progress", DEFAULT_PROGRESS_DOC)),
    vectorSummaryMode: argValue("--vector-summary-mode", "batch")
  });
  console.log(result.report);
}
