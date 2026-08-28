import { useEffect } from "react";
import { productBrand, type ProductBrandMark } from "../../branding/brandConfig";
import { localizedText } from "../../shared/localized-text";
import { payloadValue } from "../../shared/inspector-model";
import type { LocalizedText, Selection } from "../../shared/types";

const DOCUMENT_TITLE_SEPARATOR = " · ";

export function workspaceSelectionTitle(selection: Selection, locale = "en-US"): string | undefined {
  if (!selection) return undefined;
  return localizedPayloadValue(
    selection.payload,
    locale,
    "name",
    "title",
    "label",
    "displayName",
    "resourceName",
    "taskName",
    "path"
  )?.trim() || selection.displayId?.trim() || selection.id.trim() || undefined;
}

export function workspaceDocumentTitle({
  brandName,
  locale = "en-US",
  projectName,
  selection
}: {
  brandName: string;
  locale?: string;
  projectName?: string | null;
  selection: Selection;
}): string {
  const candidates = [workspaceSelectionTitle(selection, locale), projectName?.trim(), brandName.trim()];
  const seen = new Set<string>();
  return candidates
    .filter((candidate): candidate is string => Boolean(candidate))
    .filter((candidate) => {
      const normalized = candidate.toLocaleLowerCase();
      if (seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    })
    .join(DOCUMENT_TITLE_SEPARATOR);
}

export function brandFaviconHref(mark: ProductBrandMark): string {
  if (mark.kind === "image") return mark.src;
  const text = escapeSvgText(mark.text.trim().slice(0, 3));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111827"/><text x="32" y="33" fill="#fff" font-family="Arial,sans-serif" font-size="26" font-weight="700" text-anchor="middle" dominant-baseline="middle">${text}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function updateBrandFavicon(documentTarget: Document, mark: ProductBrandMark): void {
  let link = documentTarget.head.querySelector<HTMLLinkElement>("link[data-foundry-brand-icon]");
  if (!link) {
    link = documentTarget.createElement("link");
    link.dataset.foundryBrandIcon = "";
    link.rel = "icon";
    link.type = "image/svg+xml";
    documentTarget.head.append(link);
  }
  link.href = brandFaviconHref(mark);
}

export function useWorkspaceDocumentMetadata({
  locale,
  projectName,
  selection
}: {
  locale: string;
  projectName?: string | null;
  selection: Selection;
}): void {
  const selectionTitle = workspaceSelectionTitle(selection, locale);

  useEffect(() => {
    document.title = workspaceDocumentTitle({
      brandName: productBrand.productShortName,
      locale,
      projectName,
      selection
    });
    updateBrandFavicon(document, productBrand.shellMark);
  }, [locale, projectName, selection, selectionTitle]);
}

function localizedPayloadValue(payload: unknown, locale: string, ...keys: string[]): string | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as Record<string, unknown>;
  for (const key of keys) {
    const direct = payloadValue(record, key)?.trim();
    if (direct) return direct;
    const value = record[key];
    if (!isLocalizedText(value)) continue;
    const localized = localizedText(value, locale)?.trim();
    if (localized) return localized;
  }
  return undefined;
}

function isLocalizedText(value: unknown): value is Exclude<LocalizedText, string> {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value)
    && typeof (value as { default?: unknown }).default === "string";
}

function escapeSvgText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
