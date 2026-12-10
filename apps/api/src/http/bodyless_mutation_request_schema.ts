import {z} from "zod";

/** These mutations receive all business identifiers through their authenticated route scope, not a JSON payload. */
export const bodylessMutationRequestSchema = z.object({}).strict();
