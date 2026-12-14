import { apiFetch } from "../../../shared/api";

export function isLocalCadStepHost(): boolean {
  return typeof location !== "undefined" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

/** The local worker accepts a capability probe or a STEP file on the loopback origin. */
export async function requestLocalCadStep(
  file?: Blob,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<Response> {
  if (!isLocalCadStepHost()) throw new Error("Local STEP requires a loopback host.");
  return apiFetch("/api/local-cad-step", {
    method: file ? "POST" : "GET",
    body: file,
    headers: file ? { ...options.headers, "Content-Type": "application/step" } : undefined,
    signal: options.signal,
    redirect: "error"
  });
}
