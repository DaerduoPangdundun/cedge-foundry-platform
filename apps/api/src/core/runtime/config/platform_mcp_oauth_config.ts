export function platformMcpOAuthConfig(): { publicOrigin: string; allowLoopbackHttp: boolean; dynamicRegistration: boolean } | undefined {
  const flag = (key: string) => {
    const value = process.env[key]?.trim().toLowerCase();
    if (value && !["true", "false", "1", "0"].includes(value)) throw new Error(`${key} must be true or false`);
    return value === "true" || value === "1";
  };
  if (!flag("PLATFORM_MCP_OAUTH_ENABLED")) return undefined;
  const publicOrigin = process.env.PLATFORM_PUBLIC_ORIGIN?.trim();
  if (!publicOrigin) throw new Error("MCP OAuth requires an explicit PLATFORM_PUBLIC_ORIGIN");
  return { publicOrigin, allowLoopbackHttp: flag("PLATFORM_MCP_OAUTH_ALLOW_LOOPBACK_HTTP"), dynamicRegistration: flag("PLATFORM_MCP_OAUTH_DYNAMIC_REGISTRATION") };
}
