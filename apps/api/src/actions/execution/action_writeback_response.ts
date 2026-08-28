import type { ActionWebhookOutputDefinition } from "#shared/actions";

/** Resolves only the exact marker emitted by the saved Action rule builder. */
export function resolveActionWritebackResponseReferences(
  value: unknown,
  effectId: string,
  responseBody: unknown
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => resolveActionWritebackResponseReferences(item, effectId, responseBody));
  }
  if (!isRecord(value)) return value;
  if (
    value.kind === "action_writeback_response"
    && value.webhookEffectId === effectId
    && Array.isArray(value.outputPath)
    && value.outputPath.every((segment) => typeof segment === "string" && segment.trim())
    && Object.keys(value).length === 3
  ) {
    const path = value.outputPath as string[];
    let current = responseBody;
    for (const segment of path) {
      if (!isRecord(current) || !Object.hasOwn(current, segment)) {
        throw new Error(`Writeback response is missing output path '${path.join(".")}'.`);
      }
      current = current[segment];
    }
    return structuredClone(current);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    resolveActionWritebackResponseReferences(item, effectId, responseBody)
  ]));
}

export function assertActionWritebackResponseContract(
  responseBody: unknown,
  outputSchema: ActionWebhookOutputDefinition[]
): void {
  for (const output of outputSchema) {
    const path = output.path.map((segment) => segment.trim()).filter(Boolean);
    let current = responseBody;
    let found = true;
    for (const segment of path) {
      if (!isRecord(current) || !Object.hasOwn(current, segment)) {
        found = false;
        break;
      }
      current = current[segment];
    }
    if (!found || current === undefined || current === null) {
      if (output.required) {
        throw new Error(`Writeback response is missing required output '${output.id}' at '${path.join(".")}'.`);
      }
      continue;
    }
    if (!webhookOutputValueMatchesType(current, output.type)) {
      throw new Error(
        `Writeback response output '${output.id}' at '${path.join(".")}' must be ${output.type}.`
      );
    }
  }
}

function webhookOutputValueMatchesType(
  value: unknown,
  type: ActionWebhookOutputDefinition["type"]
): boolean {
  if (type === "json") return value !== undefined;
  if (type === "string") return typeof value === "string";
  if (type === "boolean") return typeof value === "boolean";
  if (type === "integer" || type === "long") return typeof value === "number" && Number.isSafeInteger(value);
  if (type === "double") return typeof value === "number" && Number.isFinite(value);
  if (type === "date") return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
