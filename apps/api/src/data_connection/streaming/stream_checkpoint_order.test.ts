import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareDataConnectionSourceCheckpoints } from "./stream_checkpoint_order.js";

describe("Data Connection durable checkpoint ordering", () => {
  it("orders PostgreSQL LSNs, Redis ids, and numeric source positions without lexical drift", () => {
    assert.equal(compareDataConnectionSourceCheckpoints("postgres_lsn", "0/FFFFFFFF", "1/0"), -1);
    assert.equal(compareDataConnectionSourceCheckpoints("redis_stream_id", "9-99", "10-0"), -1);
    assert.equal(compareDataConnectionSourceCheckpoints("kafka_offset", "99", "100"), -1);
    assert.equal(compareDataConnectionSourceCheckpoints("edge_sequence", "42", "42"), 0);
  });

  it("rejects malformed or opaque positions instead of guessing their order", () => {
    assert.throws(
      () => compareDataConnectionSourceCheckpoints("postgres_lsn", "not-an-lsn", "0/1"),
      /invalid PostgreSQL LSN/u
    );
    assert.throws(
      () => compareDataConnectionSourceCheckpoints("pubsub_ack_id", "ack-a", "ack-b"),
      /opaque/u
    );
  });
});
