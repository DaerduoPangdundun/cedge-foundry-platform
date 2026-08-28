import { platformCorsAllowOrigins } from "../core/runtime/runtime_env.js";

function configuredCorsOrigins(): string[] {
  return (platformCorsAllowOrigins() ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function allowedCorsOriginValue(origin: string | undefined): string | null {
  if (!origin) return null;
  const allowed = configuredCorsOrigins();
  // Credentialed CORS must never reflect arbitrary origins. Operators must
  // enumerate every trusted browser origin explicitly.
  if (allowed.includes("*")) return null;
  if (allowed.includes(origin)) return origin;
  return null;
}
