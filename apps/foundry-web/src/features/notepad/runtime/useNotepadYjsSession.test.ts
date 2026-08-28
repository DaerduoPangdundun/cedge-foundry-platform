import { describe, expect, it } from "vitest";
import {
  notepadAuthenticationRecoveryDelay,
  notepadSessionRenewalDelay
} from "./useNotepadYjsSession";
import {
  notepadCollaborationWebsocketUrl,
  notepadYjsSessionAllowsEditing
} from "./notepadYjsSession";

describe("Notepad collaboration session renewal", () => {
  it("resolves the collaboration endpoint against the active page origin", () => {
    expect(notepadCollaborationWebsocketUrl(
      "/notepad-collaboration",
      "https://aliyun.example/foundry/?section=notepad"
    )).toBe("wss://aliyun.example/notepad-collaboration");
    expect(notepadCollaborationWebsocketUrl(
      "/notepad-collaboration",
      "http://127.0.0.1:5174/foundry/"
    )).toBe("ws://127.0.0.1:5174/notepad-collaboration");
  });

  it("renews a five-minute capability one minute before expiry", () => {
    const now = Date.parse("2026-07-11T12:00:00.000Z");
    expect(notepadSessionRenewalDelay("2026-07-11T12:05:00.000Z", now)).toBe(4 * 60_000);
  });

  it("uses a short retry window for expired or invalid descriptors", () => {
    const now = Date.parse("2026-07-11T12:00:00.000Z");
    expect(notepadSessionRenewalDelay("2026-07-11T11:59:00.000Z", now)).toBe(5_000);
    expect(notepadSessionRenewalDelay("invalid", now)).toBe(5_000);
  });

  it("keeps a loaded write-capability document editable while the provider reconnects", () => {
    expect(notepadYjsSessionAllowsEditing("write", "connecting")).toBe(true);
    expect(notepadYjsSessionAllowsEditing("write", "connected")).toBe(true);
    expect(notepadYjsSessionAllowsEditing("write", "synced")).toBe(true);
    expect(notepadYjsSessionAllowsEditing("write", "disconnected")).toBe(true);
    expect(notepadYjsSessionAllowsEditing("write", "error")).toBe(false);
    expect(notepadYjsSessionAllowsEditing("read", "synced")).toBe(false);
  });

  it("renews a rejected capability at any session lifecycle stage before surfacing a stable error", () => {
    expect(notepadAuthenticationRecoveryDelay(0)).toBe(500);
    expect(notepadAuthenticationRecoveryDelay(1)).toBe(1_000);
    expect(notepadAuthenticationRecoveryDelay(2)).toBeNull();
    expect(notepadAuthenticationRecoveryDelay(-1)).toBeNull();
  });
});
