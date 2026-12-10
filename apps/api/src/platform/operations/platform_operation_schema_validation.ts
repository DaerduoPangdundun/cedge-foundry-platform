import { Ajv as AjvDraft7, type ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Ajv2019 } from "ajv/dist/2019.js";

const validators = new Map<string, ValidateFunction>();
const MAX_CACHED_SCHEMAS = 64;
const MAX_SCHEMA_BYTES = 256 * 1024;

export type OperationSchemaValidation = { valid: true } | { valid: false; schemaInvalid: boolean; message: string };

/** Local compilation only: schema references never trigger a network fetch. */
export function validateOperationSchema(schema: Record<string, unknown>, value: unknown): OperationSchemaValidation {
  let validate: ValidateFunction;
  try {
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error("schema must be an object");
    if (schema.$async === true) throw new Error("asynchronous schema validation is unsupported");
    const pending: Array<{ value: unknown; depth: number }> = [{ value: schema, depth: 0 }];
    let nodes = 0;
    while (pending.length) {
      const { value: node, depth } = pending.pop()!;
      if (++nodes > 10_000 || depth > 64) throw new Error("schema complexity limit");
      if (node && typeof node === "object") {
        for (const child of Object.values(node)) pending.push({ value: child, depth: depth + 1 });
      }
    }
    const key = JSON.stringify(schema);
    if (Buffer.byteLength(key, "utf8") > MAX_SCHEMA_BYTES) throw new Error("schema size limit");
    const cached = validators.get(key);
    if (cached) {
      validators.delete(key);
      validators.set(key, cached);
      validate = cached;
    } else {
      const options = {
        strict: false, allErrors: false, validateFormats: false, ownProperties: true,
        coerceTypes: false, useDefaults: false, removeAdditional: false
      };
      const dialect = typeof schema.$schema === "string" ? schema.$schema.replace(/#$/, "") : undefined;
      const ajv = dialect === "http://json-schema.org/draft-07/schema"
        ? new AjvDraft7(options)
        : dialect === "https://json-schema.org/draft/2019-09/schema"
          ? new Ajv2019(options)
          : new Ajv2020(options);
      validate = ajv.compile(schema);
      if (validators.size >= MAX_CACHED_SCHEMAS) validators.delete(validators.keys().next().value!);
      validators.set(key, validate);
    }
    if (validate(value)) return { valid: true };
    const error = validate.errors?.[0];
    return {
      valid: false, schemaInvalid: false,
      message: `Schema validation failed at ${(error?.instancePath || "/").slice(0, 160)} (${error?.keyword ?? "invalid"}).`
    };
  } catch {
    return { valid: false, schemaInvalid: true, message: "Tool schema is invalid or unsupported." };
  }
}
