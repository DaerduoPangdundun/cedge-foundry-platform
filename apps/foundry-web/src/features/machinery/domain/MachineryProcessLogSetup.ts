import type {
  MachineryProcessDefinition,
  MachineryProcessLogBinding,
} from "#shared/machinery";
import {
  isLogFieldProperty,
  type MachineryCatalogObjectType,
  type MachineryCatalogProperty,
  type MachineryProjectCatalog,
} from "../services/machineryProjectClient";

export type MachineryProcessLogField = keyof MachineryProcessLogBinding["fields"];

export type MachineryProcessLogCandidate = {
  objectTypeId: string;
  label: string;
  fields: MachineryProcessLogBinding["fields"];
  compatible: boolean;
  issues: string[];
  score: number;
};

const FIELD_CONTRACT: Array<{
  field: MachineryProcessLogField;
  kind: "string" | "timestamp" | "boolean" | "number";
  required: boolean;
  aliases: string[];
}> = [
  { field: "logId", kind: "string", required: true, aliases: ["logId", "eventId", "changeId", "id"] },
  { field: "processId", kind: "string", required: true, aliases: ["processId", "objectId", "caseId", "portCallId"] },
  { field: "oldState", kind: "string", required: true, aliases: ["oldState", "previousState", "fromState"] },
  { field: "newState", kind: "string", required: true, aliases: ["newState", "state", "currentState", "toState"] },
  { field: "timestamp", kind: "timestamp", required: true, aliases: ["timestamp", "occurredAt", "changedAt", "eventTimestamp", "updatedAt"] },
  { field: "latest", kind: "boolean", required: false, aliases: ["isLatest", "latest"] },
  { field: "durationMillis", kind: "number", required: false, aliases: ["durationMillis", "durationMs", "duration"] },
  { field: "stateDurationMillis", kind: "number", required: false, aliases: ["stateDurationMillis"] },
  { field: "historyComplete", kind: "boolean", required: false, aliases: ["historyComplete"] },
  { field: "historySegmentId", kind: "string", required: false, aliases: ["historySegmentId"] },
  { field: "path", kind: "string", required: false, aliases: ["path", "processPath"] },
  { field: "actionTypeRid", kind: "string", required: false, aliases: ["actionTypeRid", "actionRid"] },
  { field: "owningRid", kind: "string", required: false, aliases: ["owningRid", "ownerRid"] },
];

export function machineryProcessLogCandidates(
  catalog: MachineryProjectCatalog,
  processObjectTypeId: string,
): MachineryProcessLogCandidate[] {
  return catalog.objectTypes
    .filter((objectType) => objectType.id !== processObjectTypeId)
    .map((objectType) => processLogCandidate(objectType, processObjectTypeId))
    .sort((left, right) =>
      Number(right.compatible) - Number(left.compatible)
      || right.score - left.score
      || left.label.localeCompare(right.label)
      || left.objectTypeId.localeCompare(right.objectTypeId),
    );
}

export function machineryPreferredProcessLogCandidate(
  catalog: MachineryProjectCatalog,
  processObjectTypeId: string,
): MachineryProcessLogCandidate | null {
  return machineryProcessLogCandidates(catalog, processObjectTypeId)
    .find((candidate) => candidate.compatible) ?? null;
}

export function applyMachineryProcessLogCandidate(
  definition: MachineryProcessDefinition,
  processObjectId: string,
  candidate: MachineryProcessLogCandidate,
): MachineryProcessDefinition {
  if (!candidate.compatible) {
    throw new Error(`Process Log '${candidate.label}' does not satisfy the standard log contract.`);
  }
  return applyMachineryProcessLogBinding(definition, processObjectId, {
    logObjectTypeId: candidate.objectTypeId,
    fields: candidate.fields,
  });
}

export function applyMachineryProcessLogBinding(
  definition: MachineryProcessDefinition,
  processObjectId: string,
  candidate: Omit<MachineryProcessLogBinding, "id" | "processObjectId">,
): MachineryProcessDefinition {
  const requiredFields = ["logId", "processId", "oldState", "newState", "timestamp"] as const;
  if (!candidate.logObjectTypeId.trim()
    || requiredFields.some((field) => !candidate.fields[field]?.trim())) {
    throw new Error("The authoritative Process Log binding is incomplete.");
  }
  const existing = definition.logBindings.find(
    (binding) => binding.processObjectId === processObjectId,
  );
  const binding: MachineryProcessLogBinding = {
    id: existing?.id ?? uniqueBindingId(definition, processObjectId),
    processObjectId,
    logObjectTypeId: candidate.logObjectTypeId,
    fields: { ...candidate.fields },
  };
  return {
    ...definition,
    logBindings: existing
      ? definition.logBindings.map((item) => item.id === existing.id ? binding : item)
      : [...definition.logBindings, binding],
    mining: {
      ...definition.mining,
      source: "both",
    },
  };
}

export function machineryObjectEditHistoryEnabled(
  catalog: MachineryProjectCatalog,
  objectTypeId: string,
): boolean {
  return Boolean(catalog.objectTypes.find((objectType) => objectType.id === objectTypeId)?.editHistoryEnabled);
}

function processLogCandidate(
  objectType: MachineryCatalogObjectType,
  processObjectTypeId: string,
): MachineryProcessLogCandidate {
  const fields = {} as MachineryProcessLogBinding["fields"];
  const issues: string[] = [];
  let score = processLogNameScore(objectType, processObjectTypeId);
  for (const contract of FIELD_CONTRACT) {
    const property = matchingProperty(objectType.properties, contract.aliases, contract.kind);
    if (property) {
      fields[contract.field] = property.id;
      score += contract.required ? 20 : 4;
    } else if (contract.required) {
      issues.push(`${displayField(contract.field)} (${contract.kind})`);
    }
  }
  return {
    objectTypeId: objectType.id,
    label: objectType.label,
    fields,
    compatible: issues.length === 0,
    issues,
    score,
  };
}

function matchingProperty(
  properties: MachineryCatalogProperty[],
  aliases: string[],
  kind: "string" | "timestamp" | "boolean" | "number",
): MachineryCatalogProperty | undefined {
  const byNormalizedId = new Map(
    properties
      .filter((property) => isLogFieldProperty(property, kind))
      .map((property) => [normalize(property.id), property]),
  );
  for (const alias of aliases) {
    const match = byNormalizedId.get(normalize(alias));
    if (match) return match;
  }
  return undefined;
}

function processLogNameScore(
  objectType: MachineryCatalogObjectType,
  processObjectTypeId: string,
): number {
  const name = normalize(`${objectType.id} ${objectType.label}`);
  const processName = normalize(processObjectTypeId);
  let score = 0;
  if (name.includes("processlog")) score += 60;
  else if (name.includes("changelog") || name.includes("statelog")) score += 40;
  else if (name.includes("log")) score += 20;
  if (processName && name.includes(processName)) score += 30;
  return score;
}

function uniqueBindingId(
  definition: MachineryProcessDefinition,
  processObjectId: string,
): string {
  const base = `log-${processObjectId}`;
  let id = base;
  let suffix = 2;
  while (definition.logBindings.some((binding) => binding.id === id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  return id;
}

function displayField(field: MachineryProcessLogField): string {
  return field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
}
