import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelEvidencePresenceBlockers(values: unknown, blocker: string): string[] {
  return Array.isArray(values) && values.length ? [] : [blocker];
}

export function platformDatasetKernelEvidenceValueBlockers(
  values: unknown,
  blankBlocker: string,
  duplicateBlocker: string
): string[] {
  if (!Array.isArray(values)) return [];
  return [
    ...values.flatMap((value, index) => nonBlankString(value) ? [] : [`${blankBlocker}:${index}`]),
    ...duplicateEvidenceIndexBlockers(values, duplicateBlocker)
  ];
}

export function platformDatasetKernelDuplicateIndexBlockers(values: unknown[], blocker: string): string[] {
  const seen = new Set<unknown>();
  return values.flatMap((value, index) => {
    if (seen.has(value)) return [`${blocker}:${index}`];
    seen.add(value);
    return [];
  });
}

function duplicateEvidenceIndexBlockers(values: unknown[], blocker: string): string[] {
  const seen = new Set<string>();
  return values.flatMap((value, index) => {
    if (!nonBlankString(value)) return [];
    if (seen.has(value)) return [`${blocker}:${index}`];
    seen.add(value);
    return [];
  });
}
