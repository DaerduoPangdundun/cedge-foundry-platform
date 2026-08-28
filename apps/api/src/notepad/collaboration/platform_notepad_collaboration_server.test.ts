import assert from "node:assert/strict";
import test from "node:test";
import { platformNotepadWebSocketOriginAllowed } from "./platform_notepad_collaboration_server.js";

test("Notepad WebSocket upgrades enforce configured same-origin policy", () => {
  assert.equal(platformNotepadWebSocketOriginAllowed(undefined, []), true);
  assert.equal(platformNotepadWebSocketOriginAllowed("http://127.0.0.1:5174", []), true);
  assert.equal(platformNotepadWebSocketOriginAllowed("https://attacker.example", []), false);
  assert.equal(platformNotepadWebSocketOriginAllowed("not-an-origin", []), false);
  assert.equal(
    platformNotepadWebSocketOriginAllowed("https://foundry.example.com", ["https://foundry.example.com"]),
    true
  );
  assert.equal(
    platformNotepadWebSocketOriginAllowed("https://attacker.example", ["https://foundry.example.com"]),
    false
  );
});
