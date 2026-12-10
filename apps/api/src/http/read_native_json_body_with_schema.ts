import type {IncomingMessage} from "node:http";
import type {z} from "zod";
import {readBody} from "./http.js";
import {parseRequestSchema} from "./route_helpers.js";

/** Consume the stream once. Pure native parsing retains its errors/defaults before the closed transport schema checks the same JSON. */
export async function readNativeJsonBodyWithSchema<T>(request: IncomingMessage, maxBytes: number, schema: z.ZodType, parseNative: (raw: string) => T): Promise<T> {
  const raw = await readBody(request, maxBytes);
  const result = parseNative(raw);
  parseRequestSchema(JSON.parse(raw.trim() || "{}"), schema, "request body");
  return result;
}
