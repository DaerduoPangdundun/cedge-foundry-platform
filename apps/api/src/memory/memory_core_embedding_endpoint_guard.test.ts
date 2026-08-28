import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { resolveLongTurnEmbeddingEndpointConfig } from "./memory_core.js";
import { MemoryError } from "./memory_errors.js";

describe("request-provided embedding endpoint egress guard", () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousOverride = process.env.PLATFORM_LONG_TURN_ALLOW_REQUEST_EMBEDDING_ENDPOINT;

  const setEnv = (nodeEnv: string | undefined, override: string | undefined) => {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
    if (override === undefined) delete process.env.PLATFORM_LONG_TURN_ALLOW_REQUEST_EMBEDDING_ENDPOINT;
    else process.env.PLATFORM_LONG_TURN_ALLOW_REQUEST_EMBEDDING_ENDPOINT = override;
  };

  afterEach(() => {
    setEnv(previousNodeEnv, previousOverride);
  });

  it("keeps development requests unrestricted", async () => {
    setEnv(undefined, undefined);
    const config = await resolveLongTurnEmbeddingEndpointConfig(".", {}, undefined, undefined, {
      embeddingEndpoint: "http://127.0.0.1:8200/v1/embeddings/text"
    });
    assert.equal(config?.endpoint, "http://127.0.0.1:8200/v1/embeddings/text");
    assert.equal(config?.endpointSource, "request");
  });

  it("requires HTTPS in production", async () => {
    setEnv("production", undefined);
    await assert.rejects(
      () => resolveLongTurnEmbeddingEndpointConfig(".", {}, undefined, undefined, {
        embeddingEndpoint: "http://embeddings.example.com/v1/embed"
      }),
      (error) => error instanceof MemoryError && error.status === 400 && /must use HTTPS/.test(error.message)
    );
  });

  it("rejects private and reserved hosts in production before any outbound request", async () => {
    setEnv("production", undefined);
    for (const endpoint of [
      "https://127.0.0.1:8200/v1/embed",
      "https://10.1.2.3/v1/embed",
      "https://192.168.5.5/v1/embed",
      "https://169.254.169.254/latest/meta-data",
      "https://metadata.google.internal/v1/embed",
      "https://[::1]:8200/v1/embed",
      "https://fd00::1/v1/embed"
    ]) {
      await assert.rejects(
        () => resolveLongTurnEmbeddingEndpointConfig(".", {}, undefined, undefined, { embeddingEndpoint: endpoint }),
        (error) => error instanceof MemoryError && error.status === 400
      );
    }
  });

  it("lets operators explicitly re-enable unrestricted endpoints", async () => {
    setEnv("production", "true");
    const config = await resolveLongTurnEmbeddingEndpointConfig(".", {}, undefined, undefined, {
      embeddingEndpoint: "http://embeddings.internal:8200/v1/embed"
    });
    assert.equal(config?.endpoint, "http://embeddings.internal:8200/v1/embed");
  });
});
