import { z } from "zod";
import type { WriteProposalListQuery } from "#shared/actions";
import { HttpRouteError } from "../../http/route_helpers.js";

const schema = z.strictObject({
  actionTypeIds: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  parameterEquals: z.record(z.string().min(1).max(160), z.string().max(1000))
    .refine((value) => Object.keys(value).length <= 10).optional(),
  before: z.strictObject({
    createdAt: z.string().datetime(),
    proposalId: z.string().min(1).max(200)
  }).optional()
});

export function governedWriteListQuery(url: URL): WriteProposalListQuery {
  const raw = url.searchParams.get("query");
  if (raw === null) return {};
  if (url.searchParams.getAll("query").length !== 1 || raw.length > 16000)
    throw new HttpRouteError("invalid proposal list query", 400);
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new HttpRouteError("invalid proposal list query", 400); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpRouteError("invalid proposal list query", 400);
  return parsed.data;
}
