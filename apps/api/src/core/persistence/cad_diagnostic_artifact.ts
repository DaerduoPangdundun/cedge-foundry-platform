import { createHash } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";

const gzipAsync = promisify(gzip);
const MAX_SUMMARY_ITEMS = 64;
const MAX_SUMMARY_BYTES = 16 * 1024;
const DIAGNOSTIC_VERSION = "cad-diagnostics.v1";

interface DiagnosticArray {
  id: string;
  sha256: string;
  originalBytes: number;
  items: string[];
}

function boundedMessage(message: string, maxJsonBytes: number): string {
  if (Buffer.byteLength(JSON.stringify(message)) <= maxJsonBytes) return message;
  const suffix = " … [full diagnostic sealed]";
  let lower = 0, upper = message.length;
  while (lower < upper) {
    const middle = Math.ceil((lower + upper) / 2);
    if (Buffer.byteLength(JSON.stringify(message.slice(0, middle) + suffix)) <= maxJsonBytes) lower = middle;
    else upper = middle - 1;
  }
  // Do not introduce a lone surrogate when shortening a Unicode diagnostic.
  const prefix = message.slice(0, lower).replace(/[\uD800-\uDBFF]$/u, "");
  return prefix + suffix;
}

function diagnosticSummary(items: string[]): { items: string[]; uniqueItems: number } {
  const unique = [...new Set(items)];
  // Preserve both the initial converter warnings and the final native checks.
  const selected = unique.length <= MAX_SUMMARY_ITEMS
    ? unique : [...unique.slice(0, MAX_SUMMARY_ITEMS / 2), ...unique.slice(-MAX_SUMMARY_ITEMS / 2)];
  const perItemBytes = Math.floor((MAX_SUMMARY_BYTES - 2) / Math.max(1, selected.length)) - 1;
  return { items: selected.map(message => boundedMessage(message, perItemBytes)), uniqueItems: unique.length };
}

/** Only the trusted CAD serialization policy invokes this transport transformation. */
export async function withCadDiagnosticArtifact(value: unknown): Promise<unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const result = value as Record<string, unknown>;
  if (result.kind !== "agent_cad") return value;
  const existingArtifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
  const artifactIndex = existingArtifacts.length;
  const arrays: DiagnosticArray[] = [];
  const byDigest = new Map<string, DiagnosticArray>();

  function visit(entry: unknown): unknown {
    if (!entry || typeof entry !== "object" || ArrayBuffer.isView(entry) || entry instanceof ArrayBuffer) return entry;
    if (Array.isArray(entry)) {
      const children = entry.map(visit);
      return children.some((child, index) => child !== entry[index]) ? children : entry;
    }
    const object = entry as Record<string, unknown>;
    const diagnostics = object.diagnostics;
    let changed = false;
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(object)) {
      copy[key] = key === "diagnostics" ? child : visit(child);
      changed ||= copy[key] !== child;
    }
    if (Array.isArray(diagnostics) && diagnostics.every(item => typeof item === "string")) {
      const json = JSON.stringify(diagnostics), originalBytes = Buffer.byteLength(json);
      if (diagnostics.length > MAX_SUMMARY_ITEMS || originalBytes > MAX_SUMMARY_BYTES) {
        const sha256 = createHash("sha256").update(json).digest("hex");
        let sealed = byDigest.get(sha256);
        if (!sealed) {
          sealed = { id: `d${arrays.length}`, sha256, originalBytes, items: diagnostics };
          arrays.push(sealed); byDigest.set(sha256, sealed);
        }
        const summary = diagnosticSummary(diagnostics);
        copy.diagnostics = summary.items;
        copy.diagnosticEvidence = {
          version: DIAGNOSTIC_VERSION, artifactIndex, arrayId: sealed.id,
          sha256, originalBytes, totalItems: diagnostics.length,
          uniqueItems: summary.uniqueItems, returnedItems: summary.items.length,
          truncated: true, fullEvidenceAvailable: true
        };
        changed = true;
      }
    }
    return changed ? copy : entry;
  }

  const compacted = visit(result) as Record<string, unknown>;
  if (!arrays.length) return value;
  const raw = Buffer.from(JSON.stringify({ version: DIAGNOSTIC_VERSION, arrays }), "utf8");
  const payloadBytes = await gzipAsync(raw);
  return {
    ...compacted,
    artifacts: [...(Array.isArray(compacted.artifacts) ? compacted.artifacts : []), {
      kind: "cad_diagnostics", version: DIAGNOSTIC_VERSION, encoding: "gzip",
      payloadBytes, uncompressedBytes: raw.byteLength,
      uncompressedSha256: createHash("sha256").update(raw).digest("hex"),
      arrayCount: arrays.length, complete: true
    }]
  };
}
