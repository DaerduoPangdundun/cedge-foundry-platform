export interface ActionPrincipalAssignmentDefinition {
  version: "1";
  objectTypeId: string;
  objectParameterId: string;
  principalParameterId: string;
  principalPropertyId: string;
  revisionPropertyId: string;
  assignerPermission: string;
  requiredGroupIds: string[];
  relatedObject?: {projectId: string; objectTypeId: string; identityPropertyId: string};
}

export function parseActionPrincipalAssignment(value: unknown, parameters: string[]): ActionPrincipalAssignmentDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid principal assignment configuration");
  const row = value as Record<string, unknown>;
  const fields = ["objectTypeId", "objectParameterId", "principalParameterId", "principalPropertyId", "revisionPropertyId", "assignerPermission"];
  if (row.version !== "1" || Object.keys(row).some(key => !["version", ...fields, "requiredGroupIds", "relatedObject"].includes(key)))
    throw new Error("Invalid principal assignment fields or version");
  for (const field of fields) if (typeof row[field] !== "string" || !(row[field] as string).trim()) throw new Error(`Principal assignment requires ${field}`);
  if (!parameters.includes(row.objectParameterId as string) || !parameters.includes(row.principalParameterId as string)
    || row.objectParameterId === row.principalParameterId) throw new Error("Principal assignment requires distinct declared parameters");
  if (row.principalPropertyId === row.revisionPropertyId) throw new Error("Principal and revision properties must differ");
  if (!Array.isArray(row.requiredGroupIds) || row.requiredGroupIds.some(id => typeof id !== "string" || !id.trim())
    || new Set(row.requiredGroupIds).size !== row.requiredGroupIds.length) throw new Error("Invalid assignment groups");
  if (row.relatedObject !== undefined) {
    const related = row.relatedObject as Record<string, unknown>;
    if (!related || typeof related !== "object" || Array.isArray(related)
      || Object.keys(related).some(key => !["projectId", "objectTypeId", "identityPropertyId"].includes(key))
      || ["projectId", "objectTypeId", "identityPropertyId"].some(key => typeof related[key] !== "string" || !(related[key] as string).trim()))
      throw new Error("Invalid related object access requirement");
  }
  return structuredClone(row) as unknown as ActionPrincipalAssignmentDefinition;
}
