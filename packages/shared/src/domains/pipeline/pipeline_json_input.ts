export function isPipelineJsonInputFile(fileName: string, mimeType?: string): boolean {
  const normalizedMimeType = mimeType?.split(";", 1)[0]?.trim().toLowerCase();
  return fileName.toLowerCase().endsWith(".json")
    || normalizedMimeType === "application/json"
    || normalizedMimeType === "text/json";
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

interface JsonRecordCandidate {
  path: string;
  records: Record<string, unknown>[];
}

const preferredJsonRecordPathSegments = new Set(["records", "items", "results", "data", "features"]);

function jsonRecordCandidates(value: unknown, path = "$", depth = 0): JsonRecordCandidate[] {
  if (depth > 6) return [];
  if (Array.isArray(value)) {
    const records = value.filter(isJsonRecord);
    return records.length === value.length && records.length ? [{ path, records }] : [];
  }
  if (!isJsonRecord(value)) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    jsonRecordCandidates(child, path === "$" ? key : `${path}.${key}`, depth + 1)
  );
}

function jsonRecordCandidateScore(candidate: JsonRecordCandidate): number {
  const segments = candidate.path.split(".");
  const terminal = segments.at(-1)?.toLowerCase() ?? "";
  const preferredPathBonus = preferredJsonRecordPathSegments.has(terminal) ? 1_000_000 : 0;
  const dataGovSgBonus = candidate.path.toLowerCase() === "result.records" ? 2_000_000 : 0;
  return dataGovSgBonus + preferredPathBonus + candidate.records.length * 100 - segments.length;
}

export function pipelineJsonInputCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export function parsePipelineJsonInput(text: string, recordPath?: string): JsonRecordCandidate | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  const root = isJsonRecord(parsed) ? { path: "$", records: [parsed] } : null;
  if (recordPath === "$" && root) return root;
  const candidates = jsonRecordCandidates(parsed);
  if (recordPath) {
    const matching = candidates.filter((candidate) => candidate.path === recordPath);
    return matching.length === 1 ? matching[0]! : null;
  }
  candidates.sort((left, right) => jsonRecordCandidateScore(right) - jsonRecordCandidateScore(left));
  return candidates[0] ?? root;
}
