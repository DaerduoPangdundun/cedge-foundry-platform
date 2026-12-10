/** Published source dependency. Read requests cannot replace this contract. */
export interface OntologyObjectSourceEvidence {
  kind: "object_edit_history";
  objectTypeId: string;
  statePropertyId: string;
}

export function parseOntologyObjectSourceEvidence(value: unknown): OntologyObjectSourceEvidence {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Object source evidence contract");
  const row = value as Record<string, unknown>;
  if (row.kind !== "object_edit_history" || Object.keys(row).some(key => !["kind", "objectTypeId", "statePropertyId"].includes(key))
    || [row.objectTypeId, row.statePropertyId].some(id => typeof id !== "string" || !id.trim() || id !== id.trim() || id.length > 256))
    throw new Error("Object source evidence requires a supported kind and explicit Object/state identities");
  return { kind: "object_edit_history", objectTypeId: row.objectTypeId as string, statePropertyId: row.statePropertyId as string };
}
