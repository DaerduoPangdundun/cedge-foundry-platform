export const SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS = [
  "ADD_MONTHS",
  "DAYOFWEEK",
  "WEEKDAY",
  "DAYOFYEAR",
  "WEEKOFYEAR",
  "FROM_UNIXTIME",
  "UNIX_TIMESTAMP",
  "TRUNC",
  "FROM_UTC_TIMESTAMP",
  "TO_UTC_TIMESTAMP",
  "LAST_DAY",
  "NEXT_DAY",
  "MONTHS_BETWEEN"
] as const;

export const SQL_STUDIO_CALENDAR_SNIPPET = "SELECT\n  ${1:date_column},\n  ADD_MONTHS(${1:date_column}, ${2:1}) AS ${3:next_month},\n  LAST_DAY(${1:date_column}) AS ${4:month_end},\n  WEEKOFYEAR(${1:date_column}) AS ${5:iso_week},\n  NEXT_DAY(${1:date_column}, '${6:Mon}') AS ${7:next_weekday},\n  MONTHS_BETWEEN(${8:later_timestamp}, ${9:earlier_timestamp}) AS ${10:elapsed_months},\n  FROM_UTC_TIMESTAMP(${8:later_timestamp}, '${11:Asia/Singapore}') AS ${12:local_timestamp}\nFROM `${13:ri.foundry.main.dataset}`\nORDER BY ${1:date_column}\nLIMIT 1000;";

export function sqlStudioCalendarInsertText(
  name: (typeof SQL_STUDIO_FURNACE_CALENDAR_FUNCTIONS)[number]
): string {
  if (name === "UNIX_TIMESTAMP") return "UNIX_TIMESTAMP(${1:value})";
  if (["DAYOFWEEK", "WEEKDAY", "DAYOFYEAR", "WEEKOFYEAR", "LAST_DAY"].includes(name)) {
    return `${name}(\${1:date})`;
  }
  if (name === "FROM_UNIXTIME") return "FROM_UNIXTIME(${1:seconds}, '${2:yyyy-MM-dd HH:mm:ss}')";
  if (name === "ADD_MONTHS") return "ADD_MONTHS(${1:date}, ${2:months})";
  if (name === "TRUNC") return "TRUNC(${1:date}, '${2:MONTH}')";
  if (name === "NEXT_DAY") return "NEXT_DAY(${1:date}, '${2:Mon}')";
  if (name === "MONTHS_BETWEEN") return "MONTHS_BETWEEN(${1:later}, ${2:earlier})";
  return `${name}(\${1:timestamp}, '\${2:Asia/Singapore}')`;
}
