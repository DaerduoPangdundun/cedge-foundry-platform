// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  API_AUTH_REQUIRED_EVENT,
  ApiError,
  apiGet,
  apiPost,
  platformApiPath,
  retryAfterMilliseconds
} from "./api";

describe("shared api auth handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("dispatches auth-required for ordinary 401 responses", async () => {
    const authRequired = vi.fn();
    window.addEventListener(API_AUTH_REQUIRED_EVENT, authRequired);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "expired" }), {
      headers: { "content-type": "application/json" },
      status: 401
    })));

    await expect(apiPost("/api/example", {})).rejects.toBeInstanceOf(ApiError);

    expect(authRequired).toHaveBeenCalledTimes(1);
    window.removeEventListener(API_AUTH_REQUIRED_EVENT, authRequired);
  });

  it("sends business traffic only through the v1 namespace", async () => {
    expect(platformApiPath("/api/projects?limit=25")).toBe("/api/v1/projects?limit=25");
    expect(platformApiPath("/api/v1/projects")).toBe("/api/v1/projects");
    expect(platformApiPath("/api/ready")).toBe("/api/ready");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);
    await apiGet("/api/projects", { retry: false });
    const [requestPath] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(requestPath).toBe("/api/v1/projects");
  });

  it("lets callers handle selected 401 responses locally", async () => {
    const authRequired = vi.fn();
    window.addEventListener(API_AUTH_REQUIRED_EVENT, authRequired);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "deploy save failed" }), {
      headers: { "content-type": "application/json" },
      status: 401
    })));

    await expect(apiPost("/api/pipeline/deploy", {}, { suppressAuthRequired: true })).rejects.toBeInstanceOf(ApiError);

    expect(authRequired).not.toHaveBeenCalled();
    window.removeEventListener(API_AUTH_REQUIRED_EVENT, authRequired);
  });

  it("passes custom headers through GET requests while preserving platform headers", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGet("/api/example", { headers: { "X-Trace-Id": "trace-1" } })).resolves.toEqual({ ok: true });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("X-Trace-Id")).toBe("trace-1");
    expect(headers.get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(init.credentials).toBe("same-origin");
  });

  it("passes abort signals through POST requests", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    await expect(apiPost("/api/example", { value: 1 }, { signal: controller.signal })).resolves.toEqual({ ok: true });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });

  it("preserves Retry-After on API errors for bounded client recovery", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "busy" }), {
      headers: {
        "content-type": "application/json",
        "retry-after": "3"
      },
      status: 429
    })));

    const error = await apiGet("/api/example", { retry: false }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryAfterMs).toBe(3_000);
  });

  it("parses both Retry-After formats", () => {
    expect(retryAfterMilliseconds("2")).toBe(2_000);
    expect(retryAfterMilliseconds("Thu, 01 Jan 2026 00:00:05 GMT", Date.parse("2026-01-01T00:00:00Z")))
      .toBe(5_000);
    expect(retryAfterMilliseconds("invalid")).toBeUndefined();
  });

  it("retries idempotent GET requests after a bounded 429 delay", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "busy" }), {
        headers: { "content-type": "application/json", "retry-after": "0" },
        status: 429
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
        status: 200
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGet<{ ok: boolean }>("/api/projects", { dedupe: false })).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("coalesces concurrent identical GET requests", async () => {
    let release: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal("fetch", fetchMock);

    const first = apiGet<{ projects: unknown[] }>("/api/projects");
    const second = apiGet<{ projects: unknown[] }>("/api/projects");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release?.(new Response(JSON.stringify({ projects: [] }), {
      headers: { "content-type": "application/json" },
      status: 200
    }));
    await expect(Promise.all([first, second])).resolves.toEqual([{ projects: [] }, { projects: [] }]);
  });
});
