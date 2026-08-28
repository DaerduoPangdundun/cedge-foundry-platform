export function formatWorkshopDate(
  value: string | undefined,
  locale: string,
  mode: "timestamp" | "date",
  unavailableLabel: string
): string {
  if (!value) return unavailableLabel;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return unavailableLabel;
  return new Intl.DateTimeFormat(locale, mode === "timestamp"
    ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", year: "numeric" }
  ).format(date);
}
