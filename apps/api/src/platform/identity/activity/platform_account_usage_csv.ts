export const PLATFORM_ACCOUNT_USAGE_CSV_HEADER =
  "\uFEFForganization_id,workspace_id,month,time_zone,snapshot_utc,user_id,active_days,active_milliseconds\r\n";

export function platformAccountUsageCsvLine(cells: ReadonlyArray<string | number>): string {
  return cells.map((cell) => {
    if (typeof cell === "number") return String(cell);
    // Keep identifiers as text when a spreadsheet would interpret their leading characters.
    const text = /^[\s\uFEFF]*['=+@＝＋－＠-]|^[\t\r\n]/u.test(cell) ? "'" + cell : cell;
    return `"${text.replace(/"/gu, '""')}"`;
  }).join(",") + "\r\n";
}

export class PlatformAccountUsageExportLimitError extends Error {
  readonly status = 413;

  constructor() {
    super("the account usage export exceeds the supported file size");
  }
}
