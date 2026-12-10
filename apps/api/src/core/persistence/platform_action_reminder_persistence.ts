import type { PlatformPersistenceService } from "./platform_persistence_service.js";

type ReminderStorage = Pick<PlatformPersistenceService, "getRecord" | "listRecords" | "upsertRecord" | "withAdvisoryLock">;

export interface PlatformActionReminderPersistence {
  getReminder: ReminderStorage["getRecord"];
  listReminders: ReminderStorage["listRecords"];
  upsertReminder: ReminderStorage["upsertRecord"];
  withAdvisoryLock: ReminderStorage["withAdvisoryLock"];
}

/** Keep reminder storage behind a domain boundary shared by PostgreSQL and memory runtimes. */
export function createPlatformActionReminderPersistence(storage: ReminderStorage): PlatformActionReminderPersistence {
  const assertArea = (key: { area: string }) => {
    if (key.area !== "action-reminders") throw new Error("Reminder persistence requires the action-reminders area");
  };
  return {
    getReminder: (key) => { assertArea(key); return storage.getRecord(key); },
    listReminders: (query) => { assertArea(query); return storage.listRecords(query); },
    upsertReminder: (record) => { assertArea(record); return storage.upsertRecord(record); },
    withAdvisoryLock: storage.withAdvisoryLock?.bind(storage)
  };
}
