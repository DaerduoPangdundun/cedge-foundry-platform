import { createHmac, timingSafeEqual } from "node:crypto";
import { configurePlatformAuthSessionSecret } from "../identity/sessions/platform_auth_session_model.js";
import { PlatformOperationError } from "./platform_operation_registry.js";

const PURPOSE = "foundry-operation-page-v1";
const fail = () => new PlatformOperationError("invalid_cursor", "Page cursor is invalid, expired or belongs to another operation scope.");

/** Position only; every page still requires current domain authorization. */
export function createPlatformOperationCursor(options: { secret?: () => string; now?: () => number } = {}) {
  const key = options.secret ?? configurePlatformAuthSessionSecret;
  const now = options.now ?? Date.now;
  const sign = (payload: string) => createHmac("sha256", key()).update(`${PURPOSE}\0${payload}`).digest("base64url");
  return {
    encode(binding: string, cursor: string): string {
      if (!/^[a-f0-9]{64}$/.test(binding) || !cursor || cursor.length > 4096) throw fail();
      const payload = Buffer.from(JSON.stringify({ v: 1, binding, cursor, expires: now() + 15 * 60_000 })).toString("base64url");
      const token = `fop1.${payload}.${sign(payload)}`;
      if (token.length > 8192) throw fail();
      return token;
    },
    decode(binding: string, token: string): string {
      if (token.length > 8192 || !/^fop1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw fail();
      const [, payload, signature] = token.split(".");
      const expected = sign(payload!);
      if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw fail();
      try {
        const value = JSON.parse(Buffer.from(payload!, "base64url").toString("utf8"));
        if (!value || Object.keys(value).length !== 4 || value.v !== 1 || value.binding !== binding
          || typeof value.cursor !== "string" || !value.cursor || value.cursor.length > 4096
          || !Number.isSafeInteger(value.expires) || value.expires <= now() || value.expires > now() + 15 * 60_000 + 30_000) throw fail();
        return value.cursor;
      } catch { throw fail(); }
    }
  };
}
