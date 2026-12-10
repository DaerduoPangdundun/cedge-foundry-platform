import { cleanOptionalString } from "../aip_control_model_normalization.js";
import { AipControlSettingsError } from "../aip_control_errors.js";

export function nowIso(): string {
  return new Date().toISOString();
}

export function requiredString(value: unknown, field: string): string {
  const cleaned = cleanOptionalString(value);
  if (!cleaned) throw new AipControlSettingsError(`${field} is required`);
  return cleaned;
}

export function normalizedApiPath(value: unknown): string {
  const path = cleanOptionalString(value) ?? "/";
  return path.startsWith("/") ? path : `/${path}`;
}

export function requiredAipControlActor(value: unknown, label: string): string {
  const actor = cleanOptionalString(value);
  if (!actor) throw new AipControlSettingsError(`${label} verified actor is required`, 401);
  return actor;
}
