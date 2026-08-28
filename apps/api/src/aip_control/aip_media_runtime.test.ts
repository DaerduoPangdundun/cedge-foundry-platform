import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformBlobStore } from "../core/persistence/platform_blob_store.js";
import { requestAipSpeech, writeAipControlSettings } from "./aip_control.js";
import {
  AipMediaRuntimeError,
  synthesizeAipSpeechArtifact,
  validatedAipChatContentParts
} from "./aip_media_runtime.js";

describe("AIP media runtime", () => {
  it("keeps multimodal content on the chat path and enforces registered model capabilities", () => {
    const parts = validatedAipChatContentParts([
      { type: "text", text: "Inspect this image" },
      { type: "image_url", image_url: { url: "https://example.test/part.png", detail: "high" } }
    ], ["chat", "vision"]);

    assert.equal(parts.length, 2);
    assert.equal(parts[1]?.type, "image_url");
    assert.throws(
      () => validatedAipChatContentParts([
        { type: "input_audio", input_audio: { data: "UklGRg==", format: "wav" } }
      ], ["chat"]),
      (error: unknown) => error instanceof AipMediaRuntimeError && error.status === 409 && /audio_input/.test(error.message)
    );

    const video = validatedAipChatContentParts([{
      type: "video_url",
      video_url: { url: "data:video/mp4;base64,AAAA" }
    }], ["chat", "video"]);
    assert.equal(video[0]?.type, "video_url");
    assert.throws(
      () => validatedAipChatContentParts([{
        type: "video_url",
        video_url: { url: "data:audio/mp4;base64,AAAA" }
      }], ["chat", "video"]),
      (error: unknown) => error instanceof AipMediaRuntimeError && /video data URL is invalid/.test(error.message)
    );
  });

  it("synthesizes through an auth-none Speech provider and stores a durable artifact", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "aip-media-runtime-"));
    const persistence = createMemoryPlatformPersistence();
    let authorization: string | undefined;
    const server = createServer((request, response) => {
      authorization = request.headers.authorization;
      request.resume();
      request.on("end", () => {
        response.writeHead(200, { "Content-Type": "audio/wav" });
        response.end(Buffer.from("RIFF-aip-media"));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const apiBase = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
      await writeAipControlSettings(appRoot, {
        actor: "admin",
        defaultSpeechModelId: "cosyvoice-test",
        providerConnections: [{
          id: "cosyvoice-test-provider",
          kind: "speech",
          provider: "openai_compatible",
          displayName: "CosyVoice test",
          status: "enabled",
          authMode: "none",
          apiBase,
          updatedAt: new Date(0).toISOString()
        }],
        registeredModels: [{
          id: "cosyvoice-test",
          kind: "speech",
          displayName: "CosyVoice test",
          provider: "openai_compatible",
          providerConnectionId: "cosyvoice-test-provider",
          model: "CosyVoice-300M-SFT",
          status: "enabled",
          apiPath: "/audio/speech",
          speech: { defaultVoice: "default", responseFormat: "wav", speed: 1 },
          capabilities: ["speech_synthesis"],
          updatedAt: new Date(0).toISOString()
        }]
      }, {}, persistence, undefined, {
        tenant: {
          organizationId: "org-aip-media-test",
          spaceId: "space-aip-media-test"
        }
      });

      const artifact = await synthesizeAipSpeechArtifact("你好", {}, {
        appRoot,
        persistence,
        tenant: {
          organizationId: "org-aip-media-test",
          spaceId: "space-aip-media-test"
        }
      });
      assert.equal(authorization, undefined);
      assert.equal(artifact.kind, "audio");
      assert.equal(artifact.contentType, "audio/wav");
      assert.equal((await createPlatformBlobStore(appRoot).read(artifact.blobRef)).toString("utf8"), "RIFF-aip-media");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("supports OpenAI chat-completions speech responses used by Xiaomi MiMo TTS", async () => {
    let receivedPath = "";
    let receivedBody: Record<string, unknown> = {};
    let receivedApiKey = "";
    let receivedAccept: string | undefined;
    const server = createServer((request, response) => {
      receivedPath = request.url ?? "";
      receivedApiKey = String(request.headers["api-key"] ?? "");
      receivedAccept = request.headers.accept;
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      request.on("end", () => {
        receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({
          choices: [{ message: { audio: { data: Buffer.from("RIFF-mimo-tts").toString("base64") } } }]
        }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const result = await requestAipSpeech({
        provider: "openai_mimo",
        model: "mimo-v2.5-tts",
        apiBase: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
        apiPath: "/chat/completions",
        apiKey: "test-key",
        authMode: "api_key_header",
        defaultVoice: "mimo_default",
        responseFormat: "wav",
        speed: 1,
        timeoutMs: 5_000
      }, "你好，小米语音。", { responseFormat: "wav" });

      assert.equal(receivedPath, "/v1/chat/completions");
      assert.equal(receivedApiKey, "test-key");
      assert.equal(receivedAccept, "*/*");
      assert.equal(receivedBody.model, "mimo-v2.5-tts");
      assert.deepEqual(receivedBody.audio, { format: "wav", voice: "mimo_default" });
      assert.deepEqual(receivedBody.messages, [{
        role: "user",
        content: "Read the supplied text naturally and clearly."
      }, {
        role: "assistant",
        content: "你好，小米语音。"
      }]);
      assert.equal(Buffer.from(result.audio).toString("utf8"), "RIFF-mimo-tts");
      assert.equal(result.contentType, "audio/wav");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
