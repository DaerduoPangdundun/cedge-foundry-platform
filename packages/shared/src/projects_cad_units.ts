/** Declaration symbols for presentation. Conversion factors remain owned by the native parser. */
export const CAD_DRAWING_UNIT_SYMBOLS = ["", "in", "ft", "mi", "mm", "cm", "m", "km", "µin", "mil", "yd",
  "Å", "nm", "µm", "dm", "dam", "hm", "Gm", "au", "ly", "pc", "ft (US survey)", "in (US survey)",
  "yd (US survey)", "mi (US survey)"] as const;

/** A project default supplements unitless drawings; overrides are bound to source bytes. */
export interface CadProjectDrawingUnitOverride {
  sourceSha256: string;
  unitsCode: number;
  reason: string;
}

export interface CadProjectUnitPolicyUpdate {
  defaultUnitsCode: number | null;
  drawingOverrides: CadProjectDrawingUnitOverride[];
  reason: string;
}

export interface CadProjectUnitPolicy extends CadProjectUnitPolicyUpdate {
  kind: "project-cad-unit-policy.v1";
  projectId: string;
  revision: string;
  confirmedAt: string;
  confirmedBy: string;
}

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("CAD unit policy must be an object");
  return value as Record<string, unknown>;
};
const keys = (record: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(record).some(key => !allowed.includes(key))) throw Error("CAD unit policy contains unsupported fields");
};
const text = (value: unknown, name: string, maximum = 2000): string => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) throw Error(`CAD unit policy ${name} is invalid`);
  return value.trim();
};
export function cadDeclaredUnitsCode(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 24)
    throw Error("CAD units code must be an integer between 1 and 24");
  return value;
}

export function normalizeCadProjectUnitPolicyUpdate(value: unknown): CadProjectUnitPolicyUpdate {
  const record = object(value);keys(record, ["defaultUnitsCode", "drawingOverrides", "reason"]);
  const defaultUnitsCode = record.defaultUnitsCode === null ? null : cadDeclaredUnitsCode(record.defaultUnitsCode);
  if (!Array.isArray(record.drawingOverrides) || record.drawingOverrides.length > 200)
    throw Error("CAD unit policy requires at most 200 drawing overrides");
  const seen = new Set<string>();
  const drawingOverrides = record.drawingOverrides.map(value => {
    const row = object(value);keys(row, ["sourceSha256", "unitsCode", "reason"]);
    const sourceSha256 = text(row.sourceSha256, "source SHA256", 64).toLowerCase();
    if (!/^[a-f0-9]{64}$/u.test(sourceSha256) || seen.has(sourceSha256))
      throw Error("CAD drawing unit overrides require unique SHA256 source identities");
    seen.add(sourceSha256);
    return {sourceSha256, unitsCode: cadDeclaredUnitsCode(row.unitsCode), reason: text(row.reason, "override reason")};
  }).sort((a, b) => a.sourceSha256.localeCompare(b.sourceSha256));
  const result = {defaultUnitsCode, drawingOverrides, reason: text(record.reason, "confirmation reason")};
  // Leave room for server stamps and queries within the connector's 1 MiB transport limit.
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 500 * 1024)
    throw Error("CAD unit confirmation exceeds the 500 KiB policy budget");
  return result;
}

/** Validate stored/server-issued policy too; corrupted policy must never silently change quantities. */
export function normalizeCadProjectUnitPolicy(value: unknown): CadProjectUnitPolicy {
  const record = object(value);
  keys(record, ["kind", "projectId", "revision", "confirmedAt", "confirmedBy", "defaultUnitsCode", "drawingOverrides", "reason"]);
  if (record.kind !== "project-cad-unit-policy.v1") throw Error("CAD unit policy contract is unsupported");
  const confirmedAt = text(record.confirmedAt, "confirmation time", 40);
  if (!Number.isFinite(Date.parse(confirmedAt)) || new Date(confirmedAt).toISOString() !== confirmedAt)
    throw Error("CAD unit policy confirmation time must be an ISO UTC timestamp");
  const revision = text(record.revision, "revision", 40);
  if (revision !== confirmedAt) throw Error("CAD unit policy revision must match its server confirmation time");
  const projectId = text(record.projectId, "project id", 300);
  if (!/^[a-zA-Z0-9_.:-]+$/u.test(projectId)) throw Error("CAD unit policy project id is invalid");
  return {...normalizeCadProjectUnitPolicyUpdate({defaultUnitsCode: record.defaultUnitsCode,
    drawingOverrides: record.drawingOverrides, reason: record.reason}),kind: "project-cad-unit-policy.v1",projectId,
    revision,confirmedAt,confirmedBy: text(record.confirmedBy, "confirmed actor", 512)};
}
