import { DeveloperApplicationError } from "../developer_application_error.js";
import JSZip from "jszip";
import type { DeveloperApplicationHostingAssetSummary } from "#shared/developer-applications";
import { type StoredDeveloperApplicationHostingAsset } from "../developer_application_persistence.js";
import { requiredText } from "../validation/developer_application_values.js";

export const MAX_HOSTING_ARCHIVE_BYTES = 64 * 1024 * 1024;

export const MAX_HOSTING_EXPANDED_BYTES = 256 * 1024 * 1024;

export const MAX_HOSTING_ARCHIVE_ENTRIES = 5_000;

export function requiredHostingDomain(value: {
  subdomain?: string;
  customDomain?: string;
}):
  | { domainType: "enrollment_subdomain"; subdomain: string }
  | { domainType: "custom_domain"; customDomain: string } {
  if (value.subdomain && value.customDomain) {
    throw new DeveloperApplicationError(
      "choose either an enrollment subdomain or a custom domain",
      422,
      "HOSTING_DOMAIN_TYPE_CONFLICT",
    );
  }
  if (value.customDomain) {
    const customDomain = value.customDomain.trim().toLowerCase();
    if (
      customDomain.length > 253 ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        customDomain,
      )
    ) {
      throw new DeveloperApplicationError(
        "invalid custom hosting domain",
        422,
        "INVALID_CUSTOM_HOSTING_DOMAIN",
      );
    }
    return { domainType: "custom_domain", customDomain };
  }
  const subdomain = requiredText(value.subdomain, "subdomain").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
    throw new DeveloperApplicationError(
      "invalid hosted application subdomain",
      422,
      "INVALID_HOSTING_SUBDOMAIN",
    );
  }
  return { domainType: "enrollment_subdomain", subdomain };
}

export function boundedCsp(value: string): string {
  const csp = value.trim();
  if (csp.length > 8_192 || /[\r\n\0]/.test(csp)) {
    throw new DeveloperApplicationError(
      "content security policy is invalid",
      422,
      "INVALID_HOSTING_CSP",
    );
  }
  return csp;
}

export function requiredHostingInstallDomain(
  value: string | undefined,
  field: "subdomain" | "customDomain",
): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized)
    throw new DeveloperApplicationError(
      `Marketplace installation requires ${field}`,
      422,
      "MARKETPLACE_APPLICATION_DOMAIN_REQUIRED",
      { field },
    );
  return normalized;
}

export function publicHostingAsset(
  asset: StoredDeveloperApplicationHostingAsset,
): DeveloperApplicationHostingAssetSummary {
  const { blobRef: _blobRef, entries: _entries, ...summary } = asset;
  return summary;
}

export async function inspectHostingArchive(
  content: Buffer,
): Promise<Array<{ path: string; bytes: number }>> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(content, { checkCRC32: true });
  } catch {
    throw new DeveloperApplicationError(
      "website asset is not a valid ZIP archive",
      422,
      "HOSTING_ARCHIVE_INVALID",
    );
  }
  const entries: Array<{ path: string; bytes: number }> = [];
  let expandedBytes = 0;
  for (const [rawPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const path = safeHostingAssetPath(rawPath);
    const bytes =
      (entry as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0;
    expandedBytes += bytes;
    entries.push({ path, bytes });
    if (
      entries.length > MAX_HOSTING_ARCHIVE_ENTRIES ||
      expandedBytes > MAX_HOSTING_EXPANDED_BYTES
    ) {
      throw new DeveloperApplicationError(
        "website asset expands beyond the supported limits",
        413,
        "HOSTING_ARCHIVE_EXPANDED_LIMIT",
      );
    }
  }
  if (!entries.some((entry) => entry.path === "index.html")) {
    throw new DeveloperApplicationError(
      "website asset must contain index.html at the archive root",
      422,
      "HOSTING_INDEX_REQUIRED",
    );
  }
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

export async function remapMarketplaceWebsiteAsset(
  content: Buffer,
  values: {
    clientId?: string;
    foundryUrl: string;
    ontologyRid: string;
    redirectUrl: string;
  },
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(content, { checkCRC32: true });
  const index = zip.file("index.html");
  if (!index)
    throw new DeveloperApplicationError(
      "website asset must contain index.html at the archive root",
      422,
      "HOSTING_INDEX_REQUIRED",
    );
  let html = await index.async("string");
  const mappings = [
    ...(values.clientId
      ? [
        {
          metaName: "osdk-clientId",
          placeholder: "%VITE_FOUNDRY_CLIENT_ID%",
          value: values.clientId,
        },
      ]
      : []),
    {
      metaName: "osdk-redirectUrl",
      placeholder: "%VITE_FOUNDRY_REDIRECT_URL%",
      value: values.redirectUrl,
    },
    {
      metaName: "osdk-foundryUrl",
      placeholder: "%VITE_FOUNDRY_API_URL%",
      value: values.foundryUrl,
    },
    {
      metaName: "osdk-ontologyRid",
      placeholder: "%VITE_FOUNDRY_ONTOLOGY_RID%",
      value: values.ontologyRid,
    },
  ];
  for (const mapping of mappings) {
    html = html.replaceAll(mapping.placeholder, mapping.value);
    html = html.replace(/<meta\b[^>]*>/gi, (tag) => {
      const name = tag.match(/\bname\s*=\s*(["'])(.*?)\1/i)?.[2];
      if (name !== mapping.metaName) return tag;
      const escaped = escapeHtmlAttribute(mapping.value);
      return /\bcontent\s*=\s*(["']).*?\1/i.test(tag)
        ? tag.replace(/\bcontent\s*=\s*(["']).*?\1/i, `content="${escaped}"`)
        : tag.replace(/\s*\/?>$/, ` content="${escaped}">`);
    });
  }
  zip.file("index.html", html);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function safeHostingFileName(value: string): string {
  const fileName =
    value.trim().replace(/[/\\]/g, "_").slice(0, 180) || "website.zip";
  return fileName.toLowerCase().endsWith(".zip") ? fileName : `${fileName}.zip`;
}

export function safeHostingAssetPath(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized
      .split("/")
      .some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new DeveloperApplicationError(
      "invalid hosted website file path",
      400,
      "HOSTING_FILE_PATH_INVALID",
    );
  }
  return normalized;
}

export function hostingMediaType(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  return (
    (
      {
        css: "text/css; charset=utf-8",
        gif: "image/gif",
        html: "text/html; charset=utf-8",
        ico: "image/x-icon",
        jpeg: "image/jpeg",
        jpg: "image/jpeg",
        js: "text/javascript; charset=utf-8",
        json: "application/json; charset=utf-8",
        png: "image/png",
        svg: "image/svg+xml; charset=utf-8",
        txt: "text/plain; charset=utf-8",
        webp: "image/webp",
        woff: "font/woff",
        woff2: "font/woff2",
      } as Record<string, string>
    )[extension ?? ""] ?? "application/octet-stream"
  );
}
