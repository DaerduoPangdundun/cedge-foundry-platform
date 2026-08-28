import type {
  ActionInterfaceExecutionResolution,
  ActionTypeDefinition
} from "#shared/actions";
import type { PlatformProjectOntologyResourceKind } from "../../platform/projects/platform_project_contract.js";

export interface ActionOntologyResourceTarget {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
}

/**
 * Returns every ontology resource whose visibility is required to apply an
 * Action. Function definitions are intentionally excluded: Function-backed
 * Actions are authorized at the Action boundary and load objects as the
 * current end user.
 */
export function actionOntologyResourceTargets(
  action: ActionTypeDefinition,
  interfaceResolutions: ActionInterfaceExecutionResolution[] = []
): ActionOntologyResourceTarget[] {
  const targets: ActionOntologyResourceTarget[] = [];
  const add = (resourceKind: PlatformProjectOntologyResourceKind, resourceId: string | undefined) => {
    const normalized = resourceId?.trim();
    if (normalized) targets.push({ resourceKind, resourceId: normalized });
  };

  add("action_type", action.id);
  for (const objectTypeId of [
    ...action.objectTypes,
    action.ontology.primaryObjectType,
    ...action.ontology.affectedObjectTypes,
    ...action.ontology.effectObjectTypes,
    action.modelBinding?.resultObjectTypeId,
    action.preflight?.model?.resultObjectTypeId,
    action.preflight?.model?.training?.labelObjectTypeId
  ]) add("object_type", objectTypeId);

  for (const effect of action.effects) {
    add("object_type", effect.target);
    add("object_type", effect.targetObjectTypeId);
    add("link_type", effect.link?.linkTypeId);
    add("object_type", effect.link?.sourceObjectTypeId);
    add("object_type", effect.link?.targetObjectTypeId);
    add("interface", effect.interface?.interfaceId);
    for (const objectTypeId of effect.interface?.implementingObjectTypeIds ?? []) {
      add("object_type", objectTypeId);
    }
    for (const objectTypeId of effect.function?.provenanceObjectTypeIds ?? []) {
      add("object_type", objectTypeId);
    }
  }

  for (const resolution of interfaceResolutions) {
    add("interface", resolution.interfaceId);
    add("object_type", resolution.concreteObjectTypeId);
    add("object_type", resolution.concreteTargetObjectTypeId);
    for (const linkTypeId of resolution.concreteLinkTypeIds ?? []) add("link_type", linkTypeId);
    for (const backing of resolution.concreteLinkBackings ?? []) {
      add("link_type", backing.linkTypeId);
      add("object_type", backing.backingObjectTypeId);
    }
  }

  return dedupeTargets(targets);
}

function dedupeTargets(targets: ActionOntologyResourceTarget[]): ActionOntologyResourceTarget[] {
  const unique = new Map<string, ActionOntologyResourceTarget>();
  for (const target of targets) {
    unique.set(`${target.resourceKind}:${target.resourceId.toLowerCase()}`, target);
  }
  return [...unique.values()];
}
