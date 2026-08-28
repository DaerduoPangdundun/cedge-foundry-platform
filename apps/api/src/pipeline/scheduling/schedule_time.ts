import type { PipelineBuildScheduleTrigger } from "#shared/pipeline";

type TimeTrigger = Extract<PipelineBuildScheduleTrigger, { kind: "time" }>;

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function nextPipelineScheduleTime(trigger: TimeTrigger, afterIso: string): string {
  const after = new Date(afterIso);
  if (!Number.isFinite(after.getTime())) throw new Error(`Invalid pipeline schedule anchor: ${afterIso}`);
  const local = zonedParts(after, trigger.timezone);
  let candidate: LocalDateTime;
  let step: { hours?: number; days?: number; months?: number };

  if (trigger.cadence === "hourly") {
    candidate = { ...local, minute: trigger.minute, second: 0 };
    step = { hours: trigger.interval };
  } else if (trigger.cadence === "daily") {
    candidate = { ...local, hour: trigger.hour!, minute: trigger.minute, second: 0 };
    step = { days: trigger.interval };
  } else if (trigger.cadence === "weekly") {
    candidate = addLocal(local, { days: ((trigger.dayOfWeek! - local.weekday) + 7) % 7 });
    candidate = { ...candidate, hour: trigger.hour!, minute: trigger.minute, second: 0 };
    step = { days: 7 * trigger.interval };
  } else {
    candidate = {
      ...local,
      day: trigger.dayOfMonth!,
      hour: trigger.hour!,
      minute: trigger.minute,
      second: 0
    };
    step = { months: trigger.interval };
  }

  let candidateIso = localToUtc(candidate, trigger.timezone);
  if (new Date(candidateIso).getTime() <= after.getTime()) {
    candidate = addLocal(candidate, step);
    candidateIso = localToUtc(candidate, trigger.timezone);
  }
  return candidateIso;
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short"
  });
  formatters.set(timeZone, created);
  return created;
}

function zonedParts(value: Date, timeZone: string): LocalDateTime {
  const parts = Object.fromEntries(
    formatter(timeZone).formatToParts(value)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: weekdayNumber(parts.weekday)
  };
}

function localToUtc(local: LocalDateTime, timeZone: string): string {
  const desired = localEpoch(local);
  let guess = desired;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const actual = zonedParts(new Date(guess), timeZone);
    const delta = desired - localEpoch(actual);
    if (delta === 0) return new Date(guess).toISOString();
    guess += delta;
  }
  const actual = zonedParts(new Date(guess), timeZone);
  if (localEpoch(actual) !== desired) {
    throw new Error(`Pipeline schedule local time does not exist in timezone ${timeZone}.`);
  }
  return new Date(guess).toISOString();
}

function addLocal(
  local: LocalDateTime,
  delta: { hours?: number; days?: number; months?: number }
): LocalDateTime {
  const date = new Date(Date.UTC(
    local.year,
    local.month - 1 + (delta.months ?? 0),
    local.day + (delta.days ?? 0),
    local.hour + (delta.hours ?? 0),
    local.minute,
    local.second
  ));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    weekday: date.getUTCDay()
  };
}

function localEpoch(local: LocalDateTime): number {
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
}

function weekdayNumber(value: string | undefined): number {
  const index = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(value ?? "");
  if (index < 0) throw new Error(`Unable to resolve pipeline schedule weekday: ${value ?? "missing"}`);
  return index;
}
