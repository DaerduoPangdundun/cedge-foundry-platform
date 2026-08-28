import { createHash } from "node:crypto";
import type pg from "pg";
import { stableJson } from "../platform_persistence_postgres_model.js";

export type SealableMirrorGeneration = pg.QueryResultRow & {
  status: "staging" | "sealed";
  expected_row_count: string;
  staged_row_count: string;
  publish_event_count: string;
  active_view_content_digest: string | null;
  row_event_record_ids_digest: string | null;
};

export function canonicalMirrorGenerationDigest(value: unknown): string {
  return createHash("sha256").update(stableJson(canonicalValue(value))).digest("hex");
}

export function mirrorGenerationConflict(message: string): Error {
  const error = new Error(message);
  (error as Error & { status?: number }).status = 409;
  return error;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, canonicalValue(entry)])
  );
}
