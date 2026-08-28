import type {
  PlatformAgentOutputContract,
  PlatformAgentOutputFieldContract,
  PlatformAgentOutputValidationResult
} from "#shared/agents";
import type { ChatCompletionResponseFormat } from "#agent";

export interface PlatformAgentStructuredOutputCheck {
  ok: boolean;
  value?: Record<string, unknown>;
  errors: string[];
}

export function platformAgentOutputContractInstruction(contract: PlatformAgentOutputContract | undefined): string {
  if (!contract) return "";
  return [
    "Return only one concise JSON object. Do not wrap it in markdown fences and do not add text outside the JSON object.",
    "The final response is rejected unless it satisfies this strict output contract:",
    JSON.stringify(outputContractForModel(contract), null, 2),
    `The '${contract.answerField}' field is the user-visible answer. Keep it concise and grounded in the sealed evidence.`,
    "Do not omit required fields. Do not invent values merely to satisfy the contract; use an allowed explicit review or unknown state when the evidence says so."
  ].join("\n");
}

export function platformAgentOutputResponseFormat(
  contract: PlatformAgentOutputContract | undefined
): ChatCompletionResponseFormat | undefined {
  if (!contract) return undefined;
  return {
    type: "json_schema",
    json_schema: {
      name: "platform_agent_output",
      strict: true,
      schema: outputContractForModel(contract)
    }
  };
}

export function validatePlatformAgentStructuredOutput(
  content: string,
  contract: PlatformAgentOutputContract | undefined
): PlatformAgentStructuredOutputCheck {
  if (!contract) return { ok: true, errors: [] };
  const parsed = parseJsonObject(content);
  if (!parsed.value) return { ok: false, errors: [parsed.error ?? "Final answer must be a JSON object."] };
  const errors: string[] = [];
  const allowed = new Set(contract.fields.map((field) => field.name));
  for (const name of Object.keys(parsed.value)) {
    if (!allowed.has(name)) errors.push(`Unexpected field '${name}'.`);
  }
  for (const field of contract.fields) validateField(parsed.value, field, errors);
  const answerField = contract.fields.find((field) => field.name === contract.answerField);
  if (!answerField) errors.push(`Answer field '${contract.answerField}' is not declared in the output contract.`);
  else if (answerField.type !== "string") errors.push(`Answer field '${contract.answerField}' must have type string.`);
  return errors.length ? { ok: false, value: parsed.value, errors } : { ok: true, value: parsed.value, errors: [] };
}

export function renderPlatformAgentStructuredOutput(
  value: Record<string, unknown>,
  contract: PlatformAgentOutputContract
): string {
  const answerValue = value[contract.answerField];
  const answer = typeof answerValue === "string" ? answerValue.trim() : "";
  const displayNames = (contract.displayFields ?? []).filter((name) => name !== contract.answerField);
  const supplemental = displayNames.flatMap((name) => {
    const fieldValue = value[name];
    if (fieldValue === undefined || fieldValue === null) return [];
    const rendered = renderFieldValue(fieldValue);
    if (!rendered || answer.includes(rendered)) return [];
    return [`- ${name}: ${rendered}`];
  });
  return [answer, supplemental.length ? supplemental.join("\n") : ""].filter(Boolean).join("\n\n");
}

export function platformAgentOutputRepairMessage(
  contract: PlatformAgentOutputContract,
  errors: string[]
): string {
  return [
    "Your previous final response failed the platform output gate.",
    "Correct only the response shape and missing/invalid fields using the same sealed evidence. Do not call tools and do not introduce new facts.",
    `Validation errors:\n${errors.map((error) => `- ${error}`).join("\n")}`,
    "Return only the corrected JSON object matching this contract:",
    JSON.stringify(outputContractForModel(contract), null, 2)
  ].join("\n\n");
}

export function platformAgentOutputValidationResult(
  check: PlatformAgentStructuredOutputCheck,
  attempts: number,
  repaired: boolean
): PlatformAgentOutputValidationResult {
  return {
    status: check.ok ? "valid" : "invalid",
    attempts,
    repaired,
    errors: check.errors
  };
}

function outputContractForModel(contract: PlatformAgentOutputContract): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: contract.fields.filter((field) => field.required !== false).map((field) => field.name),
    properties: Object.fromEntries(contract.fields.map((field) => [field.name, {
      type: field.type === "string_array" ? "array" : field.type,
      ...(field.type === "string_array" ? { items: { type: "string" } } : {}),
      ...(field.description ? { description: field.description } : {}),
      ...(field.enum?.length ? { enum: field.enum } : {}),
      ...(field.minItems !== undefined ? { minItems: field.minItems } : {}),
      ...(field.maxItems !== undefined ? { maxItems: field.maxItems } : {})
    }]))
  };
}

function parseJsonObject(content: string): { value?: Record<string, unknown>; error?: string } {
  const trimmed = content.trim()
    .replace(/^<think>[\s\S]*?<\/think>\s*/iu, "")
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const candidates = jsonObjectCandidates(trimmed).flatMap((candidate) => {
      try {
        const value = JSON.parse(candidate) as unknown;
        return value && typeof value === "object" && !Array.isArray(value) ? [value as Record<string, unknown>] : [];
      } catch {
        return [];
      }
    });
    if (candidates.length === 1) return { value: candidates[0] };
    return {
      error: candidates.length > 1
        ? "Final answer contains multiple JSON objects; exactly one is required."
        : "Final answer is not valid JSON."
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "Final answer must be one JSON object." };
  }
  return { value: parsed as Record<string, unknown> };
}

function jsonObjectCandidates(content: string): string[] {
  const candidates: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{") {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }
    if (character !== "}" || depth === 0) continue;
    depth -= 1;
    if (depth === 0 && start >= 0) {
      candidates.push(content.slice(start, index + 1));
      start = -1;
    }
  }
  return candidates;
}

function validateField(
  value: Record<string, unknown>,
  field: PlatformAgentOutputFieldContract,
  errors: string[]
): void {
  const present = Object.prototype.hasOwnProperty.call(value, field.name);
  if (!present) {
    if (field.required !== false) errors.push(`Missing required field '${field.name}'.`);
    return;
  }
  const candidate = value[field.name];
  const validType = field.type === "string"
    ? typeof candidate === "string"
    : field.type === "number"
      ? typeof candidate === "number" && Number.isFinite(candidate)
      : field.type === "integer"
        ? typeof candidate === "number" && Number.isInteger(candidate)
        : field.type === "boolean"
          ? typeof candidate === "boolean"
          : Array.isArray(candidate) && candidate.every((item) => typeof item === "string");
  if (!validType) {
    errors.push(`Field '${field.name}' must have type ${field.type}.`);
    return;
  }
  if (field.type === "string" && field.required !== false && !(candidate as string).trim()) {
    errors.push(`Required field '${field.name}' must not be empty.`);
  }
  if (field.enum?.length && typeof candidate === "string" && !field.enum.includes(candidate)) {
    errors.push(`Field '${field.name}' must be one of: ${field.enum.join(", ")}.`);
  }
  if (field.type === "string_array") {
    const items = candidate as string[];
    if (field.minItems !== undefined && items.length < field.minItems) {
      errors.push(`Field '${field.name}' must contain at least ${field.minItems} item(s).`);
    }
    if (field.maxItems !== undefined && items.length > field.maxItems) {
      errors.push(`Field '${field.name}' must contain at most ${field.maxItems} item(s).`);
    }
    if (field.enum?.length && items.some((item) => !field.enum?.includes(item))) {
      errors.push(`Every item in '${field.name}' must be one of: ${field.enum.join(", ")}.`);
    }
  }
}

function renderFieldValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
