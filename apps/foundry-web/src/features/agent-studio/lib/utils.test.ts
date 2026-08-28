import { describe, expect, it } from "vitest";
import type {
  FileExplorerRecord,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import {
  agentActorDisplayNames,
  compactActorId,
  displayActor
} from "./utils";

describe("Agent Studio actor display", () => {
  it("uses the current auth session display name before exposing a user id", () => {
    const actorDisplayNames = agentActorDisplayNames(authSession(), null);

    expect(displayActor("user_5bfb39da-8ce6-4b99-a648-1016ac827a37", actorDisplayNames)).toBe("微创演示用户");
  });

  it("uses project member display names for resource creators", () => {
    const actorDisplayNames = agentActorDisplayNames(null, projectContext());

    expect(displayActor("user_member", actorDisplayNames)).toBe("项目成员");
  });

  it("compacts long unknown user ids instead of rendering the full identifier", () => {
    expect(compactActorId("user_5bfb39da-8ce6-4b99-a648-1016ac827a37")).toBe("user_5bfb39da...827a37");
  });
});

function authSession(): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    user: {
      userId: "user_5bfb39da-8ce6-4b99-a648-1016ac827a37",
      username: "weicreate",
      displayName: "微创演示用户",
      status: "active",
      roles: [],
      groups: [],
      permissions: [],
      createdAt: "2026-06-08T00:00:00.000Z",
      updatedAt: "2026-06-08T00:00:00.000Z"
    },
    auth: {
      ok: true,
      kind: "platform_auth_status",
      generatedAt: "2026-06-08T00:00:00.000Z",
      enabled: true,
      requireLogin: true,
      bootstrapRequired: false,
      users: {
        total: 1,
        active: 1,
        disabled: 0
      },
      sessions: {
        active: 1
      },
      persistence: {
        backend: "postgres"
      },
      cookie: {
        name: "foundry_session",
        secure: false,
        sameSite: "Lax",
        httpOnly: true,
        maxAgeSeconds: 86400
      },
      externalProviders: []
    }
  };
}

function projectContext(): FileExplorerRecord {
  return {
    id: "project-1",
    kind: "project",
    name: "Manufacturing Operations Demo",
    portfolio: "Manufacturing",
    role: "owner",
    icon: "folder-close",
    payload: {
      projectId: "project-1",
      name: "Manufacturing Operations Demo",
      description: "",
      portfolio: "Manufacturing",
      role: "owner",
      createdAt: "2026-06-08T00:00:00.000Z",
      createdBy: "user_member",
      updatedAt: "2026-06-08T00:00:00.000Z",
      updatedBy: "user_member",
      tags: [],
      members: [{
        principalId: "user_member",
        displayName: "项目成员",
        role: "owner",
        addedAt: "2026-06-08T00:00:00.000Z",
        addedBy: "user_member"
      }]
    }
  };
}
