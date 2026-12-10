import { DeveloperApplicationError } from "../developer_application_error.js";
import { createHash } from "node:crypto";
import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { DeveloperApplicationAccessContext } from "../contracts/developer_application_contract.js";

export const SAFE_ID_RE = /^[A-Za-z0-9_.:-]+$/;

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_.:-]{8,160}$/;

export const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

export function assertRevision(
  application: DeveloperApplicationRecord,
  expected: number,
): void {
  if (!Number.isInteger(expected) || expected !== application.revision) {
    throw new DeveloperApplicationError(
      "developer application revision conflict",
      409,
      "APPLICATION_REVISION_CONFLICT",
      {
        actualRevision: application.revision,
        expectedRevision: expected,
      },
    );
  }
}

export function assertMutable(application: DeveloperApplicationRecord): void {
  if (application.status === "archived")
    throw new DeveloperApplicationError(
      "developer application is archived",
      410,
      "APPLICATION_ARCHIVED",
    );
}

export function unique(values: string[]): string[] {
  return Array.from(
    new Set(values.map((value) => value.trim()).filter(Boolean)),
  );
}

export function isString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

export function requiredText(value: unknown, field: string): string {
  const normalized = text(value);
  if (!normalized)
    throw new DeveloperApplicationError(
      `${field} is required`,
      400,
      "INVALID_REQUEST",
      { field },
    );
  return normalized;
}

export function assertSafeId(value: string, label: string): void {
  if (!value || !SAFE_ID_RE.test(value))
    throw new DeveloperApplicationError(
      `invalid ${label}`,
      400,
      "INVALID_IDENTIFIER",
      { label },
    );
}

export function requiredSafeId(value: unknown, label: string): string {
  const normalized = requiredText(value, label);
  assertSafeId(normalized, label);
  return normalized;
}

export function requiredIdempotencyKey(value: unknown): string {
  const normalized = requiredText(value, "idempotencyKey");
  if (!IDEMPOTENCY_KEY_RE.test(normalized)) {
    throw new DeveloperApplicationError(
      "invalid idempotency key",
      400,
      "INVALID_IDEMPOTENCY_KEY",
    );
  }
  return normalized;
}

export function requiredSemver(value: unknown): string {
  const normalized = requiredText(value, "semver");
  if (!SEMVER_RE.test(normalized))
    throw new DeveloperApplicationError(
      "invalid semantic version",
      400,
      "INVALID_SEMVER",
    );
  return normalized;
}

export function parseSemver(value: string): {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
} {
  const match = SEMVER_RE.exec(value);
  if (!match)
    throw new DeveloperApplicationError(
      "invalid semantic version",
      400,
      "INVALID_SEMVER",
    );
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    ...(match[4] ? { prerelease: match[4] } : {}),
  };
}

export function compareSemver(
  left: ReturnType<typeof parseSemver>,
  right: ReturnType<typeof parseSemver>,
): number {
  return (
    left.major - right.major ||
    left.minor - right.minor ||
    left.patch - right.patch ||
    (left.prerelease === right.prerelease ? 0 : left.prerelease ? -1 : 1)
  );
}

export function boundedLimit(value: number): number {
  return Math.max(
    1,
    Math.min(Number.isFinite(value) ? Math.floor(value) : 100, 500),
  );
}

export function contextAllowsProject(
  projectId: string,
  context: DeveloperApplicationAccessContext,
): boolean {
  return !context.projectId || context.projectId === projectId;
}

export function errorCode(error: unknown): string {
  const code =
    error && typeof error === "object" && "details" in error
      ? (error as { details?: { code?: unknown } }).details?.code
      : undefined;
  return typeof code === "string" ? code : "GENERATION_FAILED";
}

export function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}
