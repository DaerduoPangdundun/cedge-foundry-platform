import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platformNotepadCollaborationRedisConfiguration } from "./platform_notepad_collaboration_redis.js";

describe("Notepad collaboration Redis configuration", () => {
  it("maps an authenticated Redis URL without leaking it into identifiers", () => {
    const configuration = platformNotepadCollaborationRedisConfiguration({
      url: "redis://user:secret@redis.internal:6380/2",
      identifier: "notepad-instance-a",
      prefix: "foundry:test:notepad"
    });
    assert.equal(configuration.host, "redis.internal");
    assert.equal(configuration.port, 6380);
    assert.equal(configuration.identifier, "notepad-instance-a");
    assert.equal(configuration.prefix, "foundry:test:notepad");
    assert.deepEqual(configuration.options, {
      username: "user",
      password: "secret",
      db: 2
    });
  });

  it("enables TLS for rediss URLs", () => {
    const configuration = platformNotepadCollaborationRedisConfiguration({
      url: "rediss://secure.redis.internal/0",
      identifier: "notepad-instance-b"
    });
    assert.deepEqual(configuration.options, {
      db: 0,
      tls: { servername: "secure.redis.internal" }
    });
  });

  it("rejects unsupported schemes and invalid database paths", () => {
    assert.throws(
      () => platformNotepadCollaborationRedisConfiguration({ url: "http://localhost:6379" }),
      /must use redis:\/\//
    );
    assert.throws(
      () => platformNotepadCollaborationRedisConfiguration({ url: "redis://localhost/not-a-database" }),
      /database must be a non-negative integer/
    );
  });
});
