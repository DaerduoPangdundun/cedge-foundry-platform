export interface ActionReminderDefinition {
  atParameterId: string;
  objectParameterId: string;
  currentPropertyId: string;
  relatedState?: {projectId: string; objectTypeId: string; identityPropertyId: string; statePropertyId: string; allowedStates: string[]};
}

export function parseActionReminder(value: unknown): ActionReminderDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Action reminder");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !["atParameterId", "objectParameterId", "currentPropertyId", "relatedState"].includes(key))) throw new Error("Unknown Action reminder field");
  for (const key of ["atParameterId", "objectParameterId", "currentPropertyId"]) if (typeof row[key] !== "string" || !(row[key] as string).trim()) throw new Error(`Reminder requires ${key}`);
  if (row.relatedState !== undefined) {
    const state = row.relatedState as Record<string, unknown>;
    if (!state || typeof state !== "object" || Array.isArray(state)
      || Object.keys(state).some(key => !["projectId", "objectTypeId", "identityPropertyId", "statePropertyId", "allowedStates"].includes(key))
      || ["projectId", "objectTypeId", "identityPropertyId", "statePropertyId"].some(key => typeof state[key] !== "string" || !(state[key] as string).trim())
      || !Array.isArray(state.allowedStates) || !state.allowedStates.length || state.allowedStates.some(s => typeof s !== "string" || !s.trim())) throw new Error("Invalid reminder related state condition");
  }
  return structuredClone(row) as unknown as ActionReminderDefinition;
}
