import { z } from "zod";

export const REQUEST_ID_MAX_LENGTH = 320;
export const REQUEST_TEXT_MAX_LENGTH = 4_096;
export const REQUEST_LONG_TEXT_MAX_LENGTH = 1_048_576;
export const REQUEST_LIST_MAX_ITEMS = 10_000;

export const requestIdSchema = z.string().trim().min(1).max(REQUEST_ID_MAX_LENGTH);
export const requestOptionalIdSchema = requestIdSchema.optional();
export const requestTextSchema = z.string().trim().max(REQUEST_TEXT_MAX_LENGTH);
export const requestRequiredTextSchema = z.string().trim().min(1).max(REQUEST_TEXT_MAX_LENGTH);
export const requestLongTextSchema = z.string().max(REQUEST_LONG_TEXT_MAX_LENGTH);
export const requestStringListSchema = z.array(requestIdSchema).max(REQUEST_LIST_MAX_ITEMS);
export const requestUnknownObjectSchema = z.record(z.string(), z.unknown());
export const requestJsonObjectSchema = z.record(z.string(), z.json());

export const requestIsoTimestampSchema = z.string().trim().min(1).max(64).refine(
  (value) => Number.isFinite(Date.parse(value)),
  "expected an ISO timestamp"
);

export const requestHttpUrlSchema = z.string().trim().url().max(2_048).refine(
  (value) => {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:";
  },
  "expected an HTTP(S) URL"
);

export const requestPositiveIntegerSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const requestNonNegativeIntegerSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const requestFiniteNumberSchema = z.number().finite();

export function requestOptionalTextSchema(maxLength = REQUEST_TEXT_MAX_LENGTH) {
  return z.string().trim().max(maxLength).optional();
}

export function requestStrictObject<T extends z.ZodRawShape>(shape: T): z.ZodObject<T> {
  return z.strictObject(shape);
}
