/** Transport settings for exact POST routes that authenticate requests in their handlers. */
export interface PlatformSignedHttpCallback {
  pathname: string;
  signatureHeader?: string;
  rawBodyLimit?: number;
}

export function signedHttpCallbackForRequest(
  callbacks: readonly PlatformSignedHttpCallback[] | undefined,
  method: string | undefined,
  pathname: string
): PlatformSignedHttpCallback | undefined {
  return method === "POST" ? callbacks?.find((callback) => callback.pathname === pathname) : undefined;
}
