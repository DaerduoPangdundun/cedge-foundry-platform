import { type CadCostResult } from "./types";

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

export function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

export function sourceDimensionDisplayValue(row:Record<string,unknown>):string|null{
  if(row.dimensionType===undefined)return null;
  const printed=text(row.text).trim();
  if(printed&&!printed.includes("<>"))return printed;
  return text(row.measurement)||text(row.actualMeasurement)||null;
}

export function sourceDecimal(value: string): string | null {
  const matched = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/u.exec(value);
  if (!matched) return null;
  if (matched[3] === undefined) return value;
  const exponent = Number(matched[3]);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 100) return null;
  const integer = matched[1]!, fractional = matched[2] ?? "", digits = integer + fractional, point = integer.length + exponent;
  return point <= 0 ? `0.${"0".repeat(-point)}${digits}` : point >= digits.length ? digits + "0".repeat(point - digits.length)
    : `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Exact decimal identity shared by evidence binding and Excel precision checks. */
export function decimalIdentity(value:string):{digits:string;power:number}|null{
  if(value.length>256)return null;
  const match=/^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/u.exec(value);if(!match)return null;
  let digits=(match[1]!+(match[2]??'')).replace(/^0+/u,''),power=Number(match[3]??0)-(match[2]?.length??0);
  if(!digits)return {digits:'0',power:0};
  while(digits.endsWith('0')){digits=digits.slice(0,-1);power++;}
  return {digits,power};
}

export function sourceHandle(value: string): string | undefined {
  // Full IDs frequently include drawing/container identity; use only an exact hexadecimal handle.
  const tail = value.split(":").at(-1) ?? "";
  return /^[A-Fa-f0-9]{1,16}$/u.test(tail) ? tail.toUpperCase() : undefined;
}

export function segmentHandle(row: Record<string, unknown>): string | undefined {
  try {return sourceHandle(text(record(JSON.parse(text(row.evidenceJson))).targetHandle));} catch {return undefined;}
}

export function nativeSegmentLabel(row: Record<string, unknown>): string {
  return row.specKind === "section_size" ? `${text(row.valuePrimary)} × ${text(row.valueSecondary)} ${text(row.unit)}`
    : row.specKind === "diameter_external" ? `De${text(row.valuePrimary)} ${text(row.unit)}`
    : row.specKind === "diameter_nominal" ? `DN${text(row.valuePrimary)} ${text(row.unit)}` : "";
}

export function unwrapToolResponse(value: unknown): CadCostResult {
  const response = record(value), result = record(response.result);
  if (result.ok !== true || !text(response.resultId)) {
    const errors = records(result.errors);
    throw new Error(text(result.error) || errors.map(error => text(error.message)).filter(Boolean).join("; ") || "The drawing task did not return a verified result.");
  }
  return {result, resultId: text(response.resultId),...(/^[a-f0-9]{64}$/u.test(text(response.sha256))?{sha256:text(response.sha256)}:{})};
}
