import { isCanonicalActionTimestamp } from "#shared/actions";

/** Convert a browser datetime-local choice, rejecting rolled dates and DST gaps. */
export function actionTimestampFromLocal(value: string): string {
  if (isCanonicalActionTimestamp(value)) return value;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) throw new Error("Choose a valid local date and time.");
  const [, year, month, day, hour, minute, second = "0"] = match;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.getFullYear() !== Number(year)
    || parsed.getMonth()+1 !== Number(month) || parsed.getDate() !== Number(day)
    || parsed.getHours() !== Number(hour) || parsed.getMinutes() !== Number(minute)
    || parsed.getSeconds() !== Number(second)) throw new Error("This date and time does not exist in the current time zone.");
  return parsed.toISOString();
}

export function actionTimestampToLocal(value: string): string {
  if (!isCanonicalActionTimestamp(value)) return value;
  const date = new Date(value);
  const pad = (number: number) => String(number).padStart(2,"0");
  return `${String(date.getFullYear()).padStart(4,"0")}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
