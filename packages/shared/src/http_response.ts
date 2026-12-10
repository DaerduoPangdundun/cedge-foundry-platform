export interface HttpResponseReadOptions {
  signal?: AbortSignal;
  validate?: () => void | Promise<void>;
}

/** Closure-free Web API factory: the same implementation runs in API, connectors and self-contained browser shells. */
export function createBoundedHttpResponseReader() {
  return {
    async check(options: HttpResponseReadOptions) {
      options.signal?.throwIfAborted();
      await options.validate?.();
      options.signal?.throwIfAborted();
    },
    async bytes(response: Response, maxBytes: number, label: string, options: HttpResponseReadOptions = {}): Promise<Uint8Array> {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error(label + " response byte limit must be a positive safe integer.");
      const declaredLength = response.headers.get("content-length")?.trim();
      try {
        await this.check(options);
        if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes)
          throw new Error(label + " response exceeded " + maxBytes + " bytes.");
      } catch (error) {
        try {await response.body?.cancel();} catch {/* Preserve the original denial. */}
        throw error;
      }
      if (!response.body) return new Uint8Array();
      const reader = response.body.getReader(), chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const cancellation = {abort() {void reader.cancel().catch(function () {});}};
      options.signal?.addEventListener("abort", cancellation.abort, {once: true});
      try {
        while (true) {
          await this.check(options);
          const chunk = await reader.read();
          await this.check(options);
          if (chunk.done) break;
          if (!chunk.value.byteLength) continue;
          totalBytes += chunk.value.byteLength;
          if (totalBytes > maxBytes) throw new Error(label + " response exceeded " + maxBytes + " bytes.");
          chunks.push(chunk.value);
        }
        await this.check(options);
        const body = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {body.set(chunk, offset); offset += chunk.byteLength;}
        return body;
      } catch (error) {
        try {await reader.cancel();} catch {/* Preserve the original error if the transport cannot cancel. */}
        throw error;
      } finally {
        options.signal?.removeEventListener("abort", cancellation.abort);
        reader.releaseLock();
      }
    },
    async text(response: Response, maxBytes: number, label: string, options: HttpResponseReadOptions = {}): Promise<string> {
      const text = new TextDecoder().decode(await this.bytes(response, maxBytes, label, options));
      await this.check(options);
      return text;
    },
    async json(response: Response, maxBytes: number, label: string, options: HttpResponseReadOptions = {}): Promise<unknown> {
      const text = await this.text(response, maxBytes, label, options);
      let value: unknown = {};
      if (text.trim()) {try {value = JSON.parse(text) as unknown;} catch {throw new Error(label + " returned invalid JSON.");}}
      await this.check(options);
      return value;
    }
  };
}
