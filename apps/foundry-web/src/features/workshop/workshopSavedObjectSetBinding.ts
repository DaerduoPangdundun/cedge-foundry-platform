import type { WorkshopDraftPayload } from "#shared/workshop";
import { saveWorkshopObjectSet } from "./clients/workshopClient";
import type { WorkshopResourceBinding } from "./model";

export type WorkshopObjectSetSaver = (input: {
  binding: WorkshopResourceBinding;
  description: string;
  name: string;
  objectTypeId: string;
}) => Promise<{ objectSet: { objectSetId: string } }>;

/**
 * Persist every publishable ontology ObjectSet and attach its durable identity.
 * Publishing must never silently fall back to an ephemeral client-side set.
 */
export async function bindMissingWorkshopSavedObjectSets(
  draft: WorkshopDraftPayload,
  binding: WorkshopResourceBinding,
  saveObjectSet: WorkshopObjectSetSaver = saveWorkshopObjectSet,
): Promise<WorkshopDraftPayload> {
  let changed = false;
  const variables = await Promise.all(draft.variables.map(async (variable) => {
    if (variable.definition.kind !== "ontology_object_set" || variable.definition.savedObjectSetId) {
      return variable;
    }
    const objectTypeIds = variable.definition.objectTypeIds.filter(Boolean);
    if (objectTypeIds.length !== 1) {
      throw new Error(
        `Workshop variable ${variable.id} must reference exactly one object type before it can be published.`,
      );
    }
    const response = await saveObjectSet({
      binding,
      description: `Saved ObjectSet backing Workshop variable ${variable.name}.`,
      name: `${variable.name} Workshop ObjectSet`,
      objectTypeId: objectTypeIds[0]!,
    });
    changed = true;
    return {
      ...variable,
      definition: {
        ...variable.definition,
        savedObjectSetId: response.objectSet.objectSetId,
      },
    };
  }));
  return changed ? { ...draft, variables } : draft;
}
