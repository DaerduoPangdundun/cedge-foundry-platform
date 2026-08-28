import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import type { ProviderConfig } from "./config.js";
import { OpenAICompatibleChat } from "./llm.js";

test("OpenAI-compatible chat fails closed on malformed tool arguments", async () => {
  const server = createServer((_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({
      choices: [{
        message: {
          content: "",
          tool_calls: [{ id: "call-bad", type: "function", function: { name: "lookup", arguments: "{bad" } }]
        },
        finish_reason: "tool_calls"
      }]
    }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat({
      name: "malformed-tool-test",
      provider: "openai_compatible",
      model: "test-model",
      apiBase: `http://127.0.0.1:${String(address.port)}`,
      apiKey: "test-key",
      temperature: 0,
      maxTokens: 64,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false
    });
    await assert.rejects(
      () => client.completeWithTools([{ role: "user", content: "lookup" }]),
      /invalid tool arguments/u
    );
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("OpenAI-compatible chat sends the configured thinking default and accepts an explicit override", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        choices: [{ message: { content: "{\"text\":\"ready\"}" }, finish_reason: "stop" }]
      }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const config: ProviderConfig = {
      name: "deepseek",
      provider: "openai_compatible",
      model: "deepseek-v4-flash",
      apiBase: `http://127.0.0.1:${String(address.port)}`,
      apiKey: "test-key",
      temperature: 0.7,
      maxTokens: 256,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false,
      thinkingMode: "disabled",
      chatTemplateThinkingControl: true
    };
    const client = new OpenAICompatibleChat(config);

    await client.completeWithTools([{ role: "user", content: "continue" }]);
    await client.completeWithTools(
      [{ role: "user", content: "reason carefully" }],
      { thinkingMode: "enabled" }
    );

    assert.deepEqual(bodies.map((body) => body.thinking), [
      { type: "disabled" },
      { type: "enabled" }
    ]);
    assert.deepEqual(bodies.map((body) => body.chat_template_kwargs), [
      { enable_thinking: false },
      { enable_thinking: true }
    ]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("OpenAI-compatible chat forwards a strict JSON schema response format", async () => {
  let body: Record<string, unknown> | undefined;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { content: '{"answer":"OK"}' }, finish_reason: "stop" }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat({
      name: "local-qwen",
      provider: "openai_compatible",
      model: "local",
      apiBase: `http://127.0.0.1:${String(address.port)}`,
      apiKey: "",
      authMode: "none",
      temperature: 0,
      maxTokens: 128,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false
    });
    const responseFormat = {
      type: "json_schema" as const,
      json_schema: {
        name: "platform_agent_output",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["answer"],
          properties: { answer: { type: "string" } }
        }
      }
    };
    await client.completeWithTools([{ role: "user", content: "Return JSON" }], { responseFormat });
    assert.deepEqual(body?.response_format, responseFormat);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("OpenAI-compatible chat preserves multimodal input parts and parses audio output", async () => {
  let body: Record<string, unknown> | undefined;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        choices: [{
          message: {
            content: "heard",
            audio: { id: "audio-1", data: "UklGRg==", transcript: "heard", expires_at: 42 }
          },
          finish_reason: "stop"
        }]
      }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat({
      name: "omni",
      provider: "openai_compatible",
      model: "MiniCPM-o-4_5",
      apiBase: `http://127.0.0.1:${String(address.port)}/v1`,
      apiKey: "test-key",
      temperature: 0,
      maxTokens: 256,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false
    });

    const result = await client.completeWithTools([{
      role: "user",
      content: "Describe the inputs.",
      contentParts: [
        { type: "text", text: "Describe the inputs." },
        { type: "image_url", image_url: { url: "data:image/png;base64,aW1hZ2U=" } },
        { type: "input_audio", input_audio: { data: "YXVkaW8=", format: "wav" } }
      ]
    }], {
      modalities: ["text", "audio"],
      audio: { voice: "default", format: "wav" }
    });

    assert.deepEqual((body?.messages as Array<Record<string, unknown>>)[0]?.content, [
      { type: "text", text: "Describe the inputs." },
      { type: "image_url", image_url: { url: "data:image/png;base64,aW1hZ2U=" } },
      { type: "input_audio", input_audio: { data: "YXVkaW8=", format: "wav" } }
    ]);
    assert.deepEqual(body?.modalities, ["text", "audio"]);
    assert.deepEqual(body?.audio, { voice: "default", format: "wav" });
    assert.deepEqual(result.audio, {
      id: "audio-1",
      data: "UklGRg==",
      transcript: "heard",
      expiresAt: 42
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("openai_mimo uses its dedicated auth and audio request protocol", async () => {
  let body: Record<string, unknown> | undefined;
  let apiKey: string | undefined;
  let authorization: string | undefined;
  const server = createServer((request, response) => {
    apiKey = request.headers["api-key"] as string | undefined;
    authorization = request.headers.authorization;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { content: "heard" }, finish_reason: "stop" }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat({
      name: "Xiaomi MiMo",
      provider: "openai_mimo",
      model: "mimo-v2.5",
      apiBase: `http://127.0.0.1:${String(address.port)}/v1`,
      apiKey: "mimo-key",
      temperature: 0.2,
      maxTokens: 1024,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false,
      thinkingMode: "disabled"
    });
    await client.completeWithTools([{
      role: "user",
      content: "voice",
      contentParts: [
        { type: "input_audio", input_audio: { data: "UklGRg==", format: "wav" } },
        { type: "input_audio", input_audio: { data: "d2VibQ==", format: "webm" } }
      ]
    }]);

    assert.equal(apiKey, "mimo-key");
    assert.equal(authorization, undefined);
    assert.equal(body?.max_completion_tokens, 1024);
    assert.equal(body?.max_tokens, undefined);
    assert.deepEqual((body?.messages as Array<Record<string, unknown>>)[0]?.content, [{
      type: "input_audio",
      input_audio: { data: "data:audio/wav;base64,UklGRg==" }
    }, {
      type: "input_audio",
      input_audio: { data: "data:audio/webm;base64,d2VibQ==" }
    }]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("OpenAI-compatible chat supports an explicitly keyless provider without sending Authorization", async () => {
  let authorization: string | undefined;
  const server = createServer((request, response) => {
    authorization = request.headers.authorization;
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({
      choices: [{ message: { content: "pong" }, finish_reason: "stop" }]
    }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat({
      name: "keyless-omni",
      provider: "openai_compatible",
      model: "MiniCPM-o-4_5-awq",
      apiBase: `http://127.0.0.1:${String(address.port)}/v1`,
      apiKey: "",
      authMode: "none",
      temperature: 0,
      maxTokens: 32,
      timeoutMs: 5_000,
      maxRetries: 1,
      trustEnv: false
    });

    const result = await client.complete([{ role: "user", content: "ping" }]);

    assert.equal(result, "pong");
    assert.equal(authorization, undefined);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Google chat sends function declarations and returns structured tool calls", async () => {
  let body: Record<string, unknown> | undefined;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        candidates: [{
          content: { parts: [{ functionCall: { id: "call-1", name: "lookup_asset", args: { assetId: "A-7" } } }] },
          finishReason: "STOP"
        }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 5, totalTokenCount: 17 }
      }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat(googleTestConfig(address.port));
    const result = await client.completeWithTools([{ role: "user", content: "Find asset A-7" }], {
      tools: [{
        type: "function",
        function: {
          name: "lookup_asset",
          description: "Find one governed asset",
          parameters: { type: "object", properties: { assetId: { type: "string" } }, required: ["assetId"] }
        }
      }]
    });

    assert.deepEqual(body?.tools, [{ functionDeclarations: [{
      name: "lookup_asset",
      description: "Find one governed asset",
      parameters: { type: "object", properties: { assetId: { type: "string" } }, required: ["assetId"] }
    }] }]);
    assert.deepEqual(body?.toolConfig, { functionCallingConfig: { mode: "AUTO" } });
    assert.deepEqual(result.toolCalls, [{
      id: "call-1",
      name: "lookup_asset",
      arguments: { assetId: "A-7" },
      rawArguments: "{\"assetId\":\"A-7\"}"
    }]);
    assert.equal(result.content, "");
    assert.equal(result.finishReason, "STOP");
    assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5, totalTokens: 17 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Google chat preserves function call ids when returning tool results", async () => {
  let body: Record<string, unknown> | undefined;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Asset A-7 is ready." }] } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const client = new OpenAICompatibleChat(googleTestConfig(address.port));
    const content = await client.completeWithTools([
      { role: "user", content: "Find asset A-7" },
      {
        role: "assistant",
        content: "",
        tool_calls: [{
          id: "call-1",
          type: "function",
          function: { name: "lookup_asset", arguments: "{\"assetId\":\"A-7\"}" }
        }]
      },
      { role: "tool", tool_call_id: "call-1", content: "{\"status\":\"ready\"}" }
    ]);

    assert.deepEqual(body?.contents, [
      { role: "user", parts: [{ text: "Find asset A-7" }] },
      { role: "model", parts: [{ functionCall: { id: "call-1", name: "lookup_asset", args: { assetId: "A-7" } } }] },
      { role: "user", parts: [{ functionResponse: { id: "call-1", name: "lookup_asset", response: { status: "ready" } } }] }
    ]);
    assert.equal(content.content, "Asset A-7 is ready.");
    assert.deepEqual(content.toolCalls, []);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

function googleTestConfig(port: number): ProviderConfig {
  return {
    name: "gemini",
    provider: "google",
    model: "gemini-test",
    apiBase: `http://127.0.0.1:${String(port)}/v1beta`,
    apiKey: "google-test-key",
    temperature: 0,
    maxTokens: 256,
    timeoutMs: 5_000,
    maxRetries: 1,
    trustEnv: false
  };
}
