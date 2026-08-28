export const PLATFORM_CURSOR_MAX_ENCODED_CHARS = 4096;
export const PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS = 16 * 1024;
export const PLATFORM_EXTERNAL_ID_TOKEN_MAX_ENCODED_CHARS = 64 * 1024;

export function decodeBoundedBase64Url(
  value: string,
  maxEncodedChars: number,
  label: string
): Buffer {
  if (
    !Number.isSafeInteger(maxEncodedChars)
    || maxEncodedChars <= 0
    || !value
    || value.length > maxEncodedChars
    || value.length % 4 === 1
    || !/^[A-Za-z0-9_-]+$/u.test(value)
  ) {
    throw new Error(`${label} is not valid bounded base64url`);
  }
  const decoded = Buffer.from(value, "base64url");
  const maxDecodedBytes = Math.floor(maxEncodedChars * 3 / 4);
  if (decoded.byteLength > maxDecodedBytes) {
    throw new Error(`${label} exceeds its decoded byte limit`);
  }
  return decoded;
}

export function decodeBoundedBase64UrlJson(
  value: string,
  maxEncodedChars: number,
  label: string
): unknown {
  return JSON.parse(decodeBoundedBase64Url(value, maxEncodedChars, label).toString("utf8")) as unknown;
}
