import { createHash } from "node:crypto";

import { serializedPostgresJsonbValue } from "./platform_persistence_postgres_jsonb_batches.js";

export type EncodedPostgresJsonbPayload = {
  json: string;
  digest: string;
  logicalBytes: number;
};

export function encodedPostgresJsonbPayload(value: unknown, valueLabel: string): EncodedPostgresJsonbPayload {
  const encoded = serializedPostgresJsonbValue(value, { valueLabel });
  return {
    json: encoded.json,
    digest: createHash("sha256").update(encoded.json, "utf8").digest("hex"),
    logicalBytes: encoded.encodedBytes
  };
}
