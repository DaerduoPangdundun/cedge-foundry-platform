import type {
  MarketplaceDocumentPackage,
  MarketplaceMediaPackage,
  MarketplaceProductContent,
  MarketplaceResourceKind
} from "#shared/marketplace";

export const MARKETPLACE_PROJECT_FILE_PACKAGE_SOURCE_VERSION = "project-resource-file-package-v1";
export const MARKETPLACE_DOCUMENT_PACKAGE_SOURCE_VERSION = "project-document-file-package-v1";
export const MARKETPLACE_MEDIA_PACKAGE_SOURCE_VERSION = "project-media-file-package-v1";
export const MAX_MARKETPLACE_PROJECT_FILE_BYTES = 5 * 1024 * 1024;

const ID_PATTERN = /^[A-Za-z0-9_.:-]+$/u;
const MIME_PATTERN = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/iu;
const FORBIDDEN_KEYS = /(?:^|)(?:project|organization|space|credential|secret|password|token|api[-_]?key|private[-_]?key|access[-_]?key)(?:id|ref|value)?$/iu;

export function marketplaceDocumentPackages(
  content: MarketplaceProductContent
): MarketplaceDocumentPackage[] {
  return [...(content.documentPackages ?? [])];
}

export function marketplaceMediaPackages(
  content: MarketplaceProductContent
): MarketplaceMediaPackage[] {
  return [...(content.mediaPackages ?? [])];
}

export function marketplaceDocumentPackageIssues(
  packaged: MarketplaceDocumentPackage
): string[] {
  return marketplaceProjectFilePackageIssues("document", packaged);
}

export function marketplaceMediaPackageIssues(
  packaged: MarketplaceMediaPackage
): string[] {
  const issues = marketplaceProjectFilePackageIssues("media", packaged);
  if (packaged.mediaKind !== undefined && !["image", "audio", "video"].includes(packaged.mediaKind)) {
    issues.push("mediaKind must be image, audio, or video");
  }
  if (packaged.mediaKind && !packaged.mimeType.toLowerCase().startsWith(`${packaged.mediaKind}/`)) {
    issues.push(`mediaKind '${packaged.mediaKind}' does not match mimeType '${packaged.mimeType}'`);
  }
  return issues;
}

export function marketplaceProjectFilePackageIssues(
  kind: Extract<MarketplaceResourceKind, "media" | "document">,
  packaged: MarketplaceDocumentPackage | MarketplaceMediaPackage
): string[] {
  const issues: string[] = [];
  const record = packaged as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.test(key)) {
      issues.push(`package field '${key}' is not portable`);
    }
  }
  const resourceId = kind === "media"
    ? (packaged as MarketplaceMediaPackage).mediaId
    : (packaged as MarketplaceDocumentPackage).documentId;
  if (!text(resourceId) || !ID_PATTERN.test(resourceId.trim())) {
    issues.push(`${kind} id must be a valid portable identifier`);
  }
  if (!text(packaged.name) || packaged.name.trim().length > 200) {
    issues.push("name is required and must be at most 200 characters");
  }
  if (!text(packaged.fileName) || packaged.fileName.length > 255 || /[\\/\u0000]/u.test(packaged.fileName) || packaged.fileName === "." || packaged.fileName === "..") {
    issues.push("fileName must be a single safe file name");
  }
  if (!text(packaged.mimeType) || !MIME_PATTERN.test(packaged.mimeType)) {
    issues.push("mimeType must be a valid MIME type");
  } else if (kind === "media") {
    if (!["image/", "audio/", "video/"].some((prefix) => packaged.mimeType.toLowerCase().startsWith(prefix))) {
      issues.push("media mimeType must be image, audio, or video");
    }
  } else if (["image/", "audio/", "video/"].some((prefix) => packaged.mimeType.toLowerCase().startsWith(prefix))) {
    issues.push("document mimeType cannot be image, audio, or video");
  }
  if (!text(packaged.contentBase64) || !BASE64_PATTERN.test(packaged.contentBase64.replace(/\s/gu, ""))) {
    issues.push("contentBase64 must contain base64 file content");
  } else {
    const content = decodeBase64(packaged.contentBase64);
    if (!content.length) issues.push("contentBase64 must not be empty");
    if (content.length > MAX_MARKETPLACE_PROJECT_FILE_BYTES) {
      issues.push(`contentBase64 exceeds the ${MAX_MARKETPLACE_PROJECT_FILE_BYTES} byte project-file limit`);
    }
  }
  if (packaged.description !== undefined && (typeof packaged.description !== "string" || packaged.description.length > 4000)) {
    issues.push("description must be at most 4000 characters");
  }
  return issues;
}

export function marketplaceProjectFilePackageId(
  kind: Extract<MarketplaceResourceKind, "media" | "document">,
  packaged: MarketplaceDocumentPackage | MarketplaceMediaPackage
): string {
  return kind === "media"
    ? (packaged as MarketplaceMediaPackage).mediaId
    : (packaged as MarketplaceDocumentPackage).documentId;
}

export function marketplaceProjectFilePackageContent(
  packaged: MarketplaceDocumentPackage | MarketplaceMediaPackage
): Buffer {
  const issues = marketplaceProjectFilePackageIssues(
    "mediaId" in packaged ? "media" : "document",
    packaged
  );
  if (issues.length) throw new Error(issues.join("; "));
  return decodeBase64(packaged.contentBase64);
}

const BASE64_PATTERN = /^[A-Za-z0-9+/=_-]+$/u;

function decodeBase64(value: string): Buffer {
  return Buffer.from(value.replace(/\s/gu, "").replace(/-/gu, "+").replace(/_/gu, "/"), "base64");
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
