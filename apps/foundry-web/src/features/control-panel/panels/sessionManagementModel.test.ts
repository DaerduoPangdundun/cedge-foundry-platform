import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { PlatformAuthSessionRecord } from "../../../shared/types";
import { adminSessionsPath } from "../shared/authDirectories";
import {
  buildSessionRegistryCsv,
  mergeSessionPages,
  orderedSessionRecords,
  sessionManagementSummary
} from "./sessionManagementModel";

describe("sessionManagementModel", () => {
  const sessions = [
    session("older-active", { active: true, lastSeenAt: "2026-07-10T01:00:00.000Z" }),
    session("current", { active: true, current: true, lastSeenAt: "2026-07-10T00:00:00.000Z" }),
    session("revoked", { active: false, lastSeenAt: "2026-07-10T03:00:00.000Z" })
  ];

  it("keeps the current session first and filters inactive sessions by default", () => {
    expect(orderedSessionRecords(sessions, "active").map((item) => item.sessionId))
      .toEqual(["current", "older-active"]);
    expect(orderedSessionRecords(sessions, "all").map((item) => item.sessionId))
      .toEqual(["current", "older-active", "revoked"]);
  });

  it("summarizes active and inactive tenant sessions", () => {
    expect(sessionManagementSummary(sessions)).toEqual({ active: 2, inactive: 1, total: 3 });
  });

  it("builds explicit status and tuple-cursor session pages", () => {
    expect(adminSessionsPath("active")).toBe("/api/auth/admin/sessions?limit=100&status=active");
    expect(adminSessionsPath("all", {
      issuedAt: "2026-07-10T03:00:00.000Z",
      sessionId: "session-cursor"
    })).toBe(
      "/api/auth/admin/sessions?limit=100&status=all&cursorIssuedAt=2026-07-10T03%3A00%3A00.000Z&cursorSessionId=session-cursor"
    );
  });

  it("merges cursor pages without duplicating sessions", () => {
    const updatedCurrent = session("current", { active: false, revokedAt: "2026-07-10T04:00:00.000Z" });
    const merged = mergeSessionPages(sessions, [updatedCurrent, session("older", {})]);

    expect(merged.map((item) => item.sessionId)).toEqual(["older-active", "current", "revoked", "older"]);
    expect(merged.find((item) => item.sessionId === "current")?.active).toBe(false);
  });

  it("exports tenant sessions without identity-source columns", () => {
    const csv = buildSessionRegistryCsv(sessions);
    expect(csv).toContain('"session_id","user_id","username"');
    expect(csv).toContain('"current"');
    expect(csv).not.toContain("identity_source");
  });

  it("renders the remaining-session count without leaking template braces", () => {
    expect(createI18n("zh-CN").t("controlPanel.sessions.showMore", { count: 22 }))
      .toBe("再显示 22 条");
  });
});

function session(
  sessionId: string,
  patch: Partial<PlatformAuthSessionRecord>
): PlatformAuthSessionRecord {
  return {
    sessionId,
    userId: "user-admin",
    credentialSource: "cookie",
    active: true,
    current: false,
    createdAt: "2026-07-10T00:00:00.000Z",
    lastSeenAt: "2026-07-10T00:00:00.000Z",
    expiresAt: "2026-07-11T00:00:00.000Z",
    ...patch
  } as PlatformAuthSessionRecord;
}
