import { createHash } from "node:crypto";

export interface CadCandidateQuantityFilter {
  quantityUnit?: string;
  minQuantity?: number;
  maxQuantity?: number;
  minQuantityInclusive?: boolean;
  maxQuantityInclusive?: boolean;
}

export function readCadCandidateQuantityFilter(input: Record<string, unknown>): CadCandidateQuantityFilter {
  const result: CadCandidateQuantityFilter = {};
  if (input.quantityUnit !== undefined) {
    if (typeof input.quantityUnit !== "string" || !input.quantityUnit.trim()) throw Error("quantityUnit must be a nonempty string");
    result.quantityUnit = input.quantityUnit.trim().replace(/^m2$/iu, "m²");
  }
  for (const key of ["minQuantity", "maxQuantity"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw Error(`${key} must be a finite non-negative number`);
    result[key] = value;
    const inclusiveKey = `${key}Inclusive` as const;
    if (input[inclusiveKey] !== undefined && typeof input[inclusiveKey] !== "boolean") throw Error(`${inclusiveKey} must be boolean`);
    result[inclusiveKey] = input[inclusiveKey] !== false;
  }
  for (const key of ["minQuantity", "maxQuantity"] as const)
    if (input[`${key}Inclusive`] !== undefined && result[key] === undefined) throw Error(`${key}Inclusive requires ${key}`);
  if ((result.minQuantity !== undefined || result.maxQuantity !== undefined) && !result.quantityUnit)
    throw Error("quantityUnit is required for a candidate quantity range; do not compare different units");
  if (result.minQuantity !== undefined && result.maxQuantity !== undefined
    && (result.minQuantity > result.maxQuantity || (result.minQuantity === result.maxQuantity
      && (!result.minQuantityInclusive || !result.maxQuantityInclusive))))
    throw Error("Conflicting candidate quantity bounds: the requested interval is empty");
  return result;
}

export function matchesCadCandidateQuantity(row: Record<string, unknown>, filter: CadCandidateQuantityFilter): boolean {
  if (filter.quantityUnit && (row.quantityUnit ?? row.unit) !== filter.quantityUnit) return false;
  if (filter.minQuantity === undefined && filter.maxQuantity === undefined) return true;
  const raw = row.candidateQuantity;
  if (typeof raw !== "number" && (typeof raw !== "string" || !raw.trim())) return false;
  const quantity = Number(raw);
  if (!Number.isFinite(quantity)) return false; // Unknown is not zero.
  return (filter.minQuantity === undefined || (filter.minQuantityInclusive ? quantity >= filter.minQuantity : quantity > filter.minQuantity))
    && (filter.maxQuantity === undefined || (filter.maxQuantityInclusive ? quantity <= filter.maxQuantity : quantity < filter.maxQuantity));
}

export function cadCandidateFilterSnapshot(sourceSnapshot: string, specKind: unknown, filter: CadCandidateQuantityFilter): string {
  if (!specKind && Object.keys(filter).length === 0) return sourceSnapshot;
  return "cad-boq-filter:" + createHash("sha256").update(JSON.stringify({ sourceSnapshot, specKind: specKind ?? null, ...filter })).digest("hex");
}

export { cadCandidateConstraintsFromMessage } from "./platform_core_runtime_cad_quantity_expression.js";
