/** Stream a mutation so fetch cannot resend it when a server returns HTTP 421. */
export function singleUseConnectorRequestBody(text: string, headers?: HeadersInit): RequestInit & { duplex: "half" } {
  const bytes = new TextEncoder().encode(text);
  const requestHeaders = new Headers(headers);
  if (bytes.byteLength) requestHeaders.set("content-length", String(bytes.byteLength));
  return {
    headers: requestHeaders,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytes.byteLength) controller.enqueue(bytes);
        controller.close();
      }
    }),
    duplex: "half"
  };
}
