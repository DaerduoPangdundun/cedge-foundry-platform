import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "#shared/logic";

/**
 * Persist only Ontology object identities in run history. Runtime blocks receive
 * current authorized records, but history must not duplicate potentially
 * sensitive properties or preserve a stale client snapshot as authority.
 */
export function logicRunWithOntologyInputAudit(
  run: LogicFunctionRunRecord,
  definition: LogicFunctionDefinition
): LogicFunctionRunRecord {
  const parameters = definition.inputs.filter((parameter) =>
    (parameter.type === "object" || parameter.type === "object_set")
    && Boolean(parameter.objectTypeId?.trim())
    && run.input[parameter.id] != null
  );
  if (!parameters.length) return run;
  const input = { ...run.input };
  let objectCount = 0;
  for (const parameter of parameters) {
    const value = run.input[parameter.id];
    if (parameter.type === "object_set" && Array.isArray(value)) {
      const identities = value.map(objectIdentity).filter((identity): identity is Record<string, string> => Boolean(identity));
      input[parameter.id] = identities;
      objectCount += identities.length;
      continue;
    }
    const identity = objectIdentity(value);
    input[parameter.id] = identity ?? null;
    if (identity) objectCount += 1;
  }
  return {
    ...run,
    input,
    audit: {
      ...run.audit,
      ontologyInputs: {
        parameterIds: parameters.map((parameter) => parameter.id),
        objectCount,
        resolution: "current_authorized_records"
      }
    }
  };
}

function objectIdentity(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectTypeId = typeof record.objectTypeId === "string" ? record.objectTypeId.trim() : "";
  const objectId = typeof record.objectId === "string" ? record.objectId.trim() : "";
  return objectTypeId && objectId ? { objectTypeId, objectId } : null;
}
