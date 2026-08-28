const LOCAL_HOSTNAME_SUFFIXES = [".local", ".localhost", ".lan", ".internal", ".home.arpa"];

export function isLocalModelEndpoint(value: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  } catch {
    return false;
  }

  if (!hostname) return false;
  if (!hostname.includes(":")) {
    const ipv4 = parseIpv4Address(hostname);
    if (ipv4) return isPrivateIpv4Address(ipv4);
    if (!hostname.includes(".")) return true;
  }
  if (isPrivateIpv6Address(hostname)) return true;
  return hostname === "localhost" || LOCAL_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

export function ensureDirectConnectionForLocalModelEndpoint(value: string): boolean {
  if (!isLocalModelEndpoint(value)) return false;

  const hostname = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  const entries = [process.env.NO_PROXY, process.env.no_proxy]
    .filter((value): value is string => Boolean(value))
    .join(",")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry, index, all) => Boolean(entry) && all.indexOf(entry) === index);
  if (!entries.some((entry) => noProxyEntryMatchesHostname(entry, hostname))) {
    entries.push(hostname);
  }
  const next = entries.join(",");
  process.env.NO_PROXY = next;
  process.env.no_proxy = next;
  return true;
}

function parseIpv4Address(hostname: string): [number, number, number, number] | undefined {
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part))) return undefined;
  const octets = parts.map(Number);
  if (octets.some((part) => part > 255)) return undefined;
  return octets as [number, number, number, number];
}

function isPrivateIpv4Address([first, second]: [number, number, number, number]): boolean {
  return first === 10
    || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

function isPrivateIpv6Address(hostname: string): boolean {
  if (hostname === "::1") return true;
  const firstSegment = hostname.split(":", 1)[0] ?? "";
  const firstValue = Number.parseInt(firstSegment, 16);
  if (Number.isFinite(firstValue) && ((firstValue & 0xfe00) === 0xfc00 || (firstValue & 0xffc0) === 0xfe80)) {
    return true;
  }
  const mappedIpv4 = hostname.match(/(?:^|:)ffff:(\d+\.\d+\.\d+\.\d+)$/u)?.[1];
  const parsedMappedIpv4 = mappedIpv4 ? parseIpv4Address(mappedIpv4) : undefined;
  return parsedMappedIpv4 ? isPrivateIpv4Address(parsedMappedIpv4) : false;
}

function noProxyEntryMatchesHostname(entry: string, hostname: string): boolean {
  const normalized = entry.trim().toLowerCase();
  if (normalized.startsWith("[")) {
    const closingBracket = normalized.indexOf("]");
    return closingBracket > 0 && normalized.slice(1, closingBracket) === hostname;
  }
  const colonCount = normalized.split(":").length - 1;
  const hostOnly = colonCount === 1 ? normalized.split(":", 1)[0] ?? "" : normalized;
  return hostOnly === hostname;
}
