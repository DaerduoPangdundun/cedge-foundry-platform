export interface SourceObjectIdentity { index: number; handle: string; size: number; rawType: number }
export interface SourceObjectObservationPort {
  observe(identity: Readonly<SourceObjectIdentity>): void;
  /** Trusted private proof consumers may request a bounded source body.
   * The early verified metadata identity, never a later business `type`, is used. */
  retainBody?(identity: Readonly<SourceObjectIdentity>): boolean;
  /** Optional trusted proof consumer; called only for bodies already retained by the catalog. */
  observeRetained?(identity: Readonly<SourceObjectIdentity>, raw: unknown): void;
  finish(): unknown;
}
function identity(raw: unknown, headerRawType?: number): Readonly<SourceObjectIdentity> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("invalid source identity object");
  const value = raw as Record<string, unknown>;
  // LibreDWG business bodies can legally repeat `type` (MLEADERSTYLE, LIGHT,
  // MULTILEADER). Only the early outer metadata header carries the raw type.
  const rawType = headerRawType ?? value.type;
  const handle = Array.isArray(value.handle) ? value.handle.at(-1) : value.handle;
  const encoded = typeof handle === "number" && Number.isSafeInteger(handle) && handle > 0
    ? handle.toString(16).toUpperCase() : handle;
  if (!Number.isSafeInteger(value.index) || (value.index as number) < 0 ||
      !Number.isSafeInteger(value.size) || (value.size as number) <= 0 ||
      !Number.isSafeInteger(rawType) || (rawType as number) <= 0 || (rawType as number) > 65535 ||
      typeof encoded !== "string" || !/^[1-9A-F][0-9A-F]{0,15}$/u.test(encoded)) {
    throw new Error("invalid source identity fields");
  }
  return Object.freeze({index: value.index as number, handle: encoded, size: value.size as number, rawType: rawType as number});
}

/** Receives only outer-object pieces from the existing production framer.
 * Retains at most one bounded metadata prefix; never retains ignored bodies.
 */
export function createSourceObjectHeaderObserver(port: SourceObjectObservationPort, maximumPrefixBytes = 64 * 1024) {
  let prefix = "", scanned = 0, depth = 0, quoted = false, escaped = false;
  let current: Readonly<SourceObjectIdentity> | null = null;
  let last: Readonly<SourceObjectIdentity> | null = null;
  let invalid = false;
  let retention: boolean | "pending" = port.retainBody ? "pending" : false;
  let currentRetention: boolean | undefined;
  const reject = (message: string): never => { invalid = true; throw new Error(`DWG source object identity: ${message}`); };
  const candidate = (text: string) => {
    let raw: Record<string, unknown>;
    try { raw = JSON.parse(text) as Record<string, unknown>; }
    catch { reject("invalid metadata prefix"); }
    if (Object.hasOwn(raw!, "index") && Object.hasOwn(raw!, "handle") && Object.hasOwn(raw!, "size") && Object.hasOwn(raw!, "type")) current = identity(raw!);
  };
  return {
    append(part: string, complete: boolean): void {
      if (invalid) reject("observer already invalid");
      try {
        retention = port.retainBody ? "pending" : false;
        if (current === null) {
          const available = maximumPrefixBytes - Buffer.byteLength(prefix, "utf8");
          if (available <= 0) reject("metadata prefix exceeds bound");
          prefix += Buffer.from(part, "utf8").subarray(0, available).toString("utf8");
          for (; scanned < prefix.length; ++scanned) {
            const char = prefix[scanned];
            if (quoted) {
              if (escaped) escaped = false;
              else if (char === "\\") escaped = true;
              else if (char === "\"") quoted = false;
            } else if (char === "\"") quoted = true;
            else if (char === "{" || char === "[") ++depth;
            else if (char === "}" || char === "]") {
              --depth;
              if (depth === 0 && char === "}") candidate(prefix.slice(0, scanned + 1));
            } else if (char === "," && depth === 1) candidate(prefix.slice(0, scanned) + "}");
            if (current !== null) break;
          }
          if (current === null && Buffer.byteLength(prefix, "utf8") >= maximumPrefixBytes) reject("metadata prefix exceeds bound");
        }
        if (current !== null && port.retainBody) {
          const decision = currentRetention ?? port.retainBody(current);
          if (typeof decision !== "boolean") reject("invalid retained-body decision");
          currentRetention = decision;
          retention = decision;
        }
        if (complete) {
          const completed = current ?? reject("object ended without complete identity");
          last = completed; port.observe(completed);
          prefix = ""; scanned = depth = 0; quoted = escaped = false; current = null;
          currentRetention = undefined;
        }
      } catch (error) { invalid = true; throw error; }
    },
    retentionDecision(): boolean | "pending" { return retention; },
    confirmRetained(raw: unknown): void {
      try {
        if (invalid || !last) reject("retained object has no verified header");
        const actual = identity(raw, last!.rawType);
        if (last!.index !== actual.index || last!.handle !== actual.handle || last!.size !== actual.size || last!.rawType !== actual.rawType) reject("retained object changed identity");
        port.observeRetained?.(last!,raw);
      } catch (error) { invalid = true; throw error; }
    },
    finish(): unknown {
      try {
        if (invalid || current !== null || prefix !== "") reject("unfinished identity stream");
        return port.finish();
      } catch (error) { invalid = true; throw error; }
    }
  };
}
