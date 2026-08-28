import type { LocalizedText } from "./types";

export function localizedText(value: LocalizedText | null | undefined, locale: string): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (!value) return null;

  const exact = value.translations?.[locale];
  if (exact?.trim()) return exact;

  const language = locale.split("-")[0];
  const languageMatch = Object.entries(value.translations ?? {}).find(([key, text]) =>
    key.split("-")[0] === language && text.trim()
  );
  if (languageMatch) return languageMatch[1];

  return value.default?.trim() || null;
}
