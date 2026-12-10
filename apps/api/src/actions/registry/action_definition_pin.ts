import { createHash } from "node:crypto";
import type { ActionTypeDefinition, WriteProposalRecord } from "#shared/actions";

export function actionOperationDigest(value: unknown): string {
  function canonical(item: unknown): string {
    if (Array.isArray(item)) return `[${item.map(canonical).join(",")}]`;
    if (item && typeof item === "object") return `{${Object.entries(item).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
    return JSON.stringify(item) ?? "null";
  }
  return createHash("sha256").update(canonical(value)).digest("hex");
}

type ActionDefinitionPinRecord = Pick<WriteProposalRecord, "actionTypeId" | "actionTypeVersion"> & {
  actionDefinitionSha256?: string;
};

export function actionDefinitionSha256(record: object): string | undefined {
  return (record as ActionDefinitionPinRecord).actionDefinitionSha256;
}

export class ActionDefinitionChangedError extends Error {
  readonly status = 409;

  constructor() {
    super("Action definition changed. Create a new proposal.");
    this.name = "ActionDefinitionChangedError";
  }
}

export function assertActionDefinitionPin(
  record: ActionDefinitionPinRecord,
  currentAction: Readonly<ActionTypeDefinition> | null | undefined
): void {
  const expected = actionDefinitionSha256(record);
  if (expected === undefined) return;
  if (!currentAction || currentAction.id !== record.actionTypeId || currentAction.version !== record.actionTypeVersion
    || actionOperationDigest(currentAction) !== expected) {
    throw new ActionDefinitionChangedError();
  }
}
