import type {
  WorkflowLineageActionRule,
  WorkflowLineageActionRuleMetadata
} from "#shared/workflow-lineage";
import type { ActionRecord } from "./workflow_lineage_model.js";

const effectRuleByKind = new Map<string, Exclude<WorkflowLineageActionRule, "combination">>([
  ["function", "runs_function"],
  ["create", "creates_objects"],
  ["update", "modifies_objects"],
  ["delete", "deletes_objects"]
]);

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function effectKinds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((effect) => {
    const kind = recordValue(effect)?.kind;
    return typeof kind === "string" && kind.trim() ? [kind.trim()] : [];
  });
}

function draftRunsFunction(payload: Record<string, unknown> | null): boolean {
  const executor = recordValue(payload?.executor);
  const fn = recordValue(executor?.function);
  return typeof fn?.functionId === "string" && fn.functionId.trim().length > 0;
}

/**
 * Materializes the official Action rule color category exclusively from the
 * active Action type definition. A branch draft takes precedence when it
 * declares effects; unsupported rules remain unclassified instead of being
 * inferred from labels or write-capability flags.
 */
export function workflowLineageActionRule(
  action: ActionRecord,
  draftPayload: unknown
): WorkflowLineageActionRuleMetadata | undefined {
  const draft = recordValue(draftPayload);
  const draftEffectKinds = effectKinds(draft?.effects);
  const publishedEffectKinds = effectKinds(action.effects);
  const kinds = draftEffectKinds ?? publishedEffectKinds ?? [];
  const rules = new Set<Exclude<WorkflowLineageActionRule, "combination">>();

  kinds.forEach((kind) => {
    const rule = effectRuleByKind.get(kind);
    if (rule) rules.add(rule);
  });
  if (draftRunsFunction(draft)) rules.add("runs_function");

  const orderedRules = [
    "runs_function",
    "creates_objects",
    "modifies_objects",
    "deletes_objects"
  ].filter((rule): rule is Exclude<WorkflowLineageActionRule, "combination"> =>
    rules.has(rule as Exclude<WorkflowLineageActionRule, "combination">)
  );
  if (!orderedRules.length) return undefined;

  return {
    classification: orderedRules.length === 1 ? orderedRules[0] : "combination",
    rules: orderedRules,
    sourceContract: draft && (draftEffectKinds !== null || draftRunsFunction(draft))
      ? "ontology.action_type.draft"
      : "action_type_registry"
  };
}
