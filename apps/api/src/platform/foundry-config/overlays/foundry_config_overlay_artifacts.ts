import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { promotionSigningSecret } from "../../../core/runtime/runtime_env.js";
import type {
  FoundryConfigOntologyOverlayArtifactEvaluation,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayPromotionMetadata
} from "../contracts/foundry_config_types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function ontologyOverlayBundleInput(input: unknown): unknown {
  return isRecord(input) && "bundle" in input ? input.bundle : input;
}

function ontologyOverlaySignaturePayload(
  digest: string,
  keyId: string,
  signedAt: string,
  signedBy: string
): string {
  return [
    "foundry-config-ontology-overlay",
    "v1",
    digest,
    keyId,
    signedAt,
    signedBy
  ].join("\n");
}

function hmacSha256(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function safeEqualString(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (isRecord(value)) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function ontologyOverlayBundlePayloadForDigest(bundle: unknown): unknown {
  if (!isRecord(bundle)) return bundle;
  const { promotion: _promotion, artifact: _artifact, integrity: _integrity, ...payload } = bundle;
  return payload;
}

export function digestOntologyOverlayBundlePayload(bundle: unknown): string {
  return createHash("sha256")
    .update(canonicalJson(ontologyOverlayBundlePayloadForDigest(bundle)), "utf8")
    .digest("hex");
}

export function createOntologyOverlayPromotionMetadata(
  bundle: Omit<FoundryConfigOntologyOverlayBundle, "promotion">,
  signedAt: string,
  signedBy = "foundry-config"
): FoundryConfigOntologyOverlayPromotionMetadata {
  const digest = digestOntologyOverlayBundlePayload(bundle);
  const secret = promotionSigningSecret();
  const keyId = "platform-promotion-signing-secret";
  const metadata: FoundryConfigOntologyOverlayPromotionMetadata = {
    artifactId: `ontology-overlays-${digest.slice(0, 16)}`,
    digestAlgorithm: "sha256",
    digest
  };
  if (secret) {
    metadata.signature = {
      algorithm: "hmac-sha256",
      keyId,
      signedAt,
      signedBy,
      signature: hmacSha256(ontologyOverlaySignaturePayload(digest, keyId, signedAt, signedBy), secret)
    };
  }
  return metadata;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

export function evaluateOntologyOverlayBundleArtifact(input: unknown): {
  artifact: FoundryConfigOntologyOverlayArtifactEvaluation;
  errors: string[];
  warnings: string[];
} {
  const request = isRecord(input) ? input : {};
  const bundle = ontologyOverlayBundleInput(input);
  const requireSignature = request.requireSignature === true;
  const secret = promotionSigningSecret();
  const digest = digestOntologyOverlayBundlePayload(bundle);
  const promotion = isRecord(bundle) && isRecord(bundle.promotion) ? bundle.promotion : undefined;
  const signature = promotion && isRecord(promotion.signature) ? promotion.signature : undefined;
  const providedDigest = stringValue(promotion?.digest);
  const artifactId = stringValue(promotion?.artifactId) || `ontology-overlays-${digest.slice(0, 16)}`;
  const keyId = stringValue(signature?.keyId);
  const signedAt = stringValue(signature?.signedAt);
  const signedBy = stringValue(signature?.signedBy);
  const providedSignature = stringValue(signature?.signature);
  const errors: string[] = [];
  const warnings: string[] = [];

  const digestVerified = !providedDigest || providedDigest === digest;
  if (!promotion) {
    warnings.push("ontology overlay bundle has no promotion metadata; computed digest will be used for local preview only");
  } else if (!providedDigest) {
    warnings.push("ontology overlay promotion metadata has no digest; computed digest will be used for local preview only");
  } else if (!digestVerified) {
    errors.push("ontology overlay promotion digest does not match bundle content");
  }

  let signatureVerified = false;
  if (providedSignature) {
    if (!secret) {
      const message = "ontology overlay signature cannot be verified because no platform promotion signing secret is configured";
      if (requireSignature) errors.push(message);
      else warnings.push(message);
    } else if (!keyId || !signedAt || !signedBy) {
      errors.push("ontology overlay signature metadata must include keyId, signedAt, and signedBy");
    } else if (digestVerified) {
      const expected = hmacSha256(ontologyOverlaySignaturePayload(digest, keyId, signedAt, signedBy), secret);
      signatureVerified = safeEqualString(providedSignature, expected);
      if (!signatureVerified) {
        errors.push("ontology overlay signature does not match bundle content");
      }
    }
  } else if (requireSignature) {
    errors.push("signed ontology overlay promotion metadata is required for this import");
  } else {
    warnings.push("ontology overlay bundle is unsigned; requireSignature=true can enforce signed promotion imports");
  }

  return {
    artifact: {
      artifactId,
      digestAlgorithm: "sha256",
      digest,
      digestVerified,
      signaturePolicy: requireSignature ? "required" : "optional",
      signatureConfigured: Boolean(secret),
      signatureProvided: Boolean(providedSignature),
      signatureVerified,
      ...(keyId ? { keyId } : {}),
      ...(signedAt ? { signedAt } : {}),
      ...(signedBy ? { signedBy } : {})
    },
    errors: uniqueStrings(errors),
    warnings: uniqueStrings(warnings)
  };
}
