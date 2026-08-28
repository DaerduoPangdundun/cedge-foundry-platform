export type PlatformAdminContactReason =
  | "access"
  | "password"
  | "registration"
  | "technical"
  | "other";

export interface PlatformAdminContactRequest {
  contact?: string;
  message?: string;
  name?: string;
  pageUrl?: string;
  reason?: PlatformAdminContactReason;
  source?: string;
  subject?: string;
}

export interface PlatformAdminContactResponse {
  ok: true;
  createdAt: string;
  requestId: string;
  status: "open";
}
