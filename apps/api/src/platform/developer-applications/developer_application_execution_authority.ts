import {createHash, createHmac, timingSafeEqual} from "node:crypto";
import {canonicalJson} from "#osdk-generator";
import type {DeveloperApplicationRestrictionRequirement} from "#shared/developer-applications";
import type {DeveloperApplicationTokenClaims} from "./developer_application_token.js";
import {DeveloperApplicationError} from "./developer_application_error.js";

/** Private server attestation, scoped to one original requirement. Never an HTTP SDK credential. */
export interface DeveloperApplicationExecutionAuthorityReference {
  kind: "developer_application.execution.v1";
  namespace: string;
  claims: DeveloperApplicationTokenClaims;
  requirementSha256: string;
  expiresAt: string;
  longLivedTokenHash?: string;
  seal: string;
}
const digest = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
type Body = Omit<DeveloperApplicationExecutionAuthorityReference, "seal">;
const sign = (body: Body, secret: string) => createHmac("sha256", secret).update("developer-application-execution-authority\0").update(canonicalJson(body)).digest("hex");
const invalid = (): never => {throw new DeveloperApplicationError("Application execution authority is invalid or expired", 403, "APPLICATION_EXECUTION_AUTHORITY_INVALID");};

export function createDeveloperApplicationExecutionAuthority(claims: DeveloperApplicationTokenClaims,
  requirement: DeveloperApplicationRestrictionRequirement, namespace: string, secret: string, longLivedTokenHash?: string): DeveloperApplicationExecutionAuthorityReference {
  if (!namespace.trim() || !secret || longLivedTokenHash !== undefined && !/^[a-f0-9]{64}$/u.test(longLivedTokenHash)) return invalid();
  const body: Body = {kind: "developer_application.execution.v1", namespace, claims: structuredClone(claims),
    requirementSha256: digest(requirement), expiresAt: new Date(claims.expiresAt * 1000).toISOString(), ...(longLivedTokenHash ? {longLivedTokenHash} : {})};
  return {...body, seal: sign(body, secret)};
}

/** Authenticity only. The native application/version/client/token validator must still run on every use. */
export function verifyDeveloperApplicationExecutionAuthority(reference: DeveloperApplicationExecutionAuthorityReference,
  requirement: DeveloperApplicationRestrictionRequirement, namespace: string, secret: string, now: number): Body {
  try {
    if (!reference || typeof reference !== "object" || Array.isArray(reference)) return invalid();
    const keys = ["kind", "namespace", "claims", "requirementSha256", "expiresAt", "longLivedTokenHash", "seal"];
    if (Object.keys(reference).some(key => !keys.includes(key)) || reference.kind !== "developer_application.execution.v1"
      || reference.namespace !== namespace || !reference.claims || typeof reference.seal !== "string" || !/^[a-f0-9]{64}$/u.test(reference.seal)
      || reference.requirementSha256 !== digest(requirement) || Buffer.byteLength(canonicalJson(reference), "utf8") > 128 * 1024
      || !Number.isSafeInteger(reference.claims.expiresAt) || reference.claims.expiresAt * 1000 <= now
      || reference.expiresAt !== new Date(reference.claims.expiresAt * 1000).toISOString()
      || reference.longLivedTokenHash !== undefined && !/^[a-f0-9]{64}$/u.test(reference.longLivedTokenHash)) return invalid();
    const {seal, ...body} = reference;
    if (!timingSafeEqual(Buffer.from(seal, "hex"), Buffer.from(sign(body, secret), "hex"))) return invalid();
    return structuredClone(body);
  } catch {return invalid();}
}
