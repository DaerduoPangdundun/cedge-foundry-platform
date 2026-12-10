import {createHash} from "node:crypto";
export class OntologySourceAuthorityError extends Error {
  constructor(readonly code: string, readonly publicMessage: string, readonly status = 409) {super(publicMessage);}
}
export const ontologySourceDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
